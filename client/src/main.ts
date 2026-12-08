import './ui/styles.css';
import { createScene } from './scene';
import type { GameBackend } from './game/types';
import { createMockBackend } from './game/mockBackend';
import { createStore } from './store';
import { createDirector } from './director';
import { createController } from './controller';
import { mountHud, mountSceneTip } from './ui/hud';
import { showGameOver, showHowTo, showMenu, showTitle } from './ui/screens';
import { createLedger } from './ui/ledger';
import { createToasts, toastForError } from './ui/toast';
import { createBanner } from './ui/banner';
import { cashOut, showWallet } from './ui/wallet';
import { chainReady, createSepoliaBackend, EXPLORER } from './chain/sepolia';
import { createAudio } from './audio';
import { withLatencyLog } from './latency';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const root = document.getElementById('ui')!;
const scene = createScene();
await scene.mount(canvas);
scene.loop('A01_santaIdle');

const settings = {
  get reducedMotion() { return (localStorage.getItem('wwm.reducedMotion') ?? String(matchMedia('(prefers-reduced-motion: reduce)').matches)) === 'true'; },
  set reducedMotion(on: boolean) { localStorage.setItem('wwm.reducedMotion', String(on)); applyMotion(on); },
  get muted() { return localStorage.getItem('wwm.muted') === 'true'; },
  set muted(on: boolean) { localStorage.setItem('wwm.muted', String(on)); audio.setMuted(on); },
};
const applyMotion = (on: boolean) => { scene.setReducedMotion(on); document.documentElement.classList.toggle('reduced-motion', on); };
applyMotion(settings.reducedMotion);
const audio = createAudio();
audio.setMuted(settings.muted);
addEventListener('pointerdown', () => audio.unlock(), { once: true });
addEventListener('keydown', () => audio.unlock(), { once: true });
// UI sounds: button clicks/hovers and panels opening/closing, all delegated from the UI root.
root.addEventListener('click', (e) => { if ((e.target as Element).closest('button')) audio.play('ui_click'); });
root.addEventListener('pointerover', (e) => {
  const b = (e.target as Element).closest('button');
  if (b && !b.contains(e.relatedTarget as Node | null)) audio.play('ui_hover');
});
new MutationObserver((ms) => ms.forEach((m) => {
  if ([...m.addedNodes].some((n) => (n as Element).classList?.contains('panel'))) audio.play('panel_open');
  if ([...m.removedNodes].some((n) => (n as Element).classList?.contains('panel'))) audio.play('panel_close');
})).observe(root, { childList: true });

// Game SFX follow the animation: the scene emits a cue on the frame a sound belongs to (scene/cues.ts).
const CUELOG = import.meta.env.DEV && new URLSearchParams(location.search).has('cuelog');
if (CUELOG) {
  const t = () => performance.now().toFixed(0);
  const { play, loop } = scene;
  scene.play = (clip, o) => { console.log('[clip]', t(), clip); return play(clip, o); };
  scene.loop = (id, o) => { console.log('[loop]', t(), id); return loop(id, o); };
}
scene.onCue?.((cue) => {
  if (CUELOG) console.log('[cue]', performance.now().toFixed(0), cue);
  audio.cue(cue);
});

const store = createStore();
const director = createDirector(scene, { overlay: store.optimistic, announce: createBanner(root) });
let unsubscribe: (() => void) | undefined;
let mode: 'chain' | 'practice' = 'practice';
const deps = {
  backend: null as unknown as GameBackend,
  scene, store, director,
  toggleLedger: () => ledger.toggle(),
  menu: () => openMenu(),
};
const ctl = createController(deps);
mountHud(root, store, ctl, { onLedger: () => ledger.toggle(), onMenu: () => openMenu() });
const ledger = createLedger(root, store, () => (mode === 'chain' ? EXPLORER : null));
const toasts = createToasts(root);
// Pre-warm the burner, viem clients and Zama SDK on the title screen (GDD §10.2.7).
const sled = chainReady ? createSepoliaBackend().catch((e) => { console.warn('sepolia init', e); return null; }) : null;

scene.onItemClick((side, slot) => { if (side === 'player') void ctl.useItem(slot); });
scene.onTargetClick((target) => void ctl.targetClick(target));
mountSceneTip(root, store, scene);
addEventListener('keydown', (e) => {
  if (root.querySelector('.panel') || (e.target as Element).matches?.('input, textarea')) return;
  void ctl.onKey(e.key);
});

let overShown = false;
store.subscribe((s) => {
  if (!s.over || overShown) return;
  overShown = true;
  void director.idle().then(async () => {
    audio.stopLoops();
    const chain = mode === 'chain' ? await sled : null;
    showGameOver(root, {
      playerWon: s.over!.playerWon, rounds: s.view?.round ?? 0,
      shots: store.get().ledger.filter((r) => r.kind !== 'load').length,
      onLedger: () => ledger.toggle(), onAgain: () => void runMatch(deps.backend, true),
      cashOut: chain ? () => void cashOut(chain).then((h) => toasts.show(h ? 'Sled emptied back to your wallet.' : 'Nothing to cash out.', [], undefined, 6000))
        .catch(() => toasts.show('Cash out failed. Try again in a moment.')) : undefined,
    });
  });
});

const LATENCY = import.meta.env.DEV && new URLSearchParams(location.search).has('latency');

function attach(backend: GameBackend) {
  unsubscribe?.();
  if (LATENCY) backend = withLatencyLog(backend);
  deps.backend = backend;
  overShown = false;
  audio.stopLoops();
  store.reset();
  toasts.clear();
  unsubscribe = backend.onEvent((e) => {
    store.apply(e);
    director.handle(e);
    // Gate player input until the director has caught up with this event (and any queued after it).
    const tail = director.idle();
    if (!store.get().animating) store.set({ animating: true });
    void tail.then(() => { if (director.idle() === tail) store.set({ animating: false }); });
    audio.handle(e);
    if (e.type === 'error') toastForError(toasts, e, {
      topUp: () => void sled?.then((s) => s && showWallet(root, s, resumeNow, 'Top up your sled')),
      resume: resumeNow,
    });
  });
}

async function busy(f: () => Promise<void>) {
  store.set({ busy: true });
  try { await f(); } catch (e) { console.warn(e); } finally { store.set({ busy: false }); }
}
const resumeNow = () => void busy(() => deps.backend.resume());

/** A match in progress resumes (refresh mid-reveal included; on-chain or saved practice); otherwise start one. */
function runMatch(backend: GameBackend, fresh = false) {
  attach(backend);
  return busy(async () => {
    if (!fresh) {
      await backend.resume();
      const v = store.get().view;
      if (v && (v.phase === 'AWAIT_PLAYER' || v.phase === 'PENDING_REVEAL')) return;
    }
    await backend.start();
  });
}

function withHowTo(go: () => void) {
  if (localStorage.getItem('wwm.seenHowTo')) return go();
  showHowTo(root, () => { localStorage.setItem('wwm.seenHowTo', '1'); go(); });
}

function openMenu() {
  showMenu(root, {
    reducedMotion: settings.reducedMotion, muted: settings.muted,
    onMotion: (on) => { settings.reducedMotion = on; },
    onMute: (on) => { settings.muted = on; },
    onHowTo: () => showHowTo(root, () => {}),
    onQuit: () => { unsubscribe?.(); audio.stopLoops(); store.reset(); store.set({ view: null }); title(); },
  });
}

async function playChain() {
  const s = await sled;
  if (!s) { toasts.show('Could not reach Sepolia right now. Practice works offline.'); return title(); }
  mode = 'chain';
  showWallet(root, s, () => { audio.play('funded_chime'); withHowTo(() => void runMatch(s.backend)); });
}

function title() {
  audio.music('menu_theme');
  showTitle(root, {
    chainReady,
    onChain: () => void playChain(),
    onPractice: () => { mode = 'practice'; withHowTo(() => void runMatch(createMockBackend({ delayMs: 2000, storage: localStorage }))); },
    onHowTo: () => showHowTo(root, () => {}),
  });
}
title();
