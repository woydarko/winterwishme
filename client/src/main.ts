import './ui/styles.css';
import { createScene } from './scene';
import type { GameBackend } from './game/types';
import { createMockBackend } from './game/mockBackend';
import { createStore } from './store';
import { createDirector } from './director';
import { connect, createController } from './controller';
import { mountHud, mountSceneTip } from './ui/hud';
import { showGameOver, showHowTo, showMenu, showTitle } from './ui/screens';
import { createLedger } from './ui/ledger';
import { createToasts, toastForError } from './ui/toast';
import { createBanner } from './ui/banner';
import { formatEther } from 'viem';
import { cashOut, leftover, showWallet } from './ui/wallet';
import { chainReady, CONTRACT, createSepoliaBackend, EXPLORER } from './chain/sepolia';
import { winterWishMeAbi } from './chain/abi';
import { createAudio } from './audio';
import { withLatencyLog } from './latency';
import { createRecorder, exportLog, traceScene } from './debugLog';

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
const recorder = createRecorder();
const rec = recorder.rec;
const shown = traceScene(scene, rec); // the scene as the director and controller drive it, recorded
const banner = createBanner(root);
const director = createDirector(shown, {
  overlay: store.optimistic, land: store.land, onShow: store.show,
  announce: (text, ms) => { rec('banner', text); banner(text, ms); },
});
let unsubscribe: (() => void) | undefined;
let mode: 'chain' | 'practice' = 'practice';
const deps = {
  backend: null as unknown as GameBackend,
  scene: shown, store, director,
  toggleLedger: () => ledger.toggle(),
  menu: () => openMenu(),
};
const ctl = createController(deps);
let unlocked = false;
store.subscribe(() => { if (ctl.canAct() !== unlocked) { unlocked = !unlocked; rec('input', unlocked ? 'unlocked' : 'locked'); } });
mountHud(root, store, ctl, { onLedger: () => ledger.toggle(), onMenu: () => openMenu() });
const ledger = createLedger(root, store, () => (mode === 'chain' ? EXPLORER : null));
const toasts = createToasts(root);
// Pre-warm the burner, viem clients and Zama SDK on the title screen (GDD §10.2.7).
const sled = chainReady ? createSepoliaBackend(localStorage, rec).catch((e) => { console.warn('sepolia init', e); return null; }) : null;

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
    const chain = mode === 'chain';
    if (chain) void returnLeftover(); // owner: the sled's leftover always goes back, nobody has to remember
    showGameOver(root, {
      playerWon: s.over!.playerWon, rounds: s.view?.round ?? 0,
      shots: store.get().ledger.filter((r) => r.kind !== 'load').length,
      onLedger: () => ledger.toggle(), onAgain: () => void (chain ? playChain() : runMatch(deps.backend, true)),
    });
  });
});

const LATENCY = import.meta.env.DEV && new URLSearchParams(location.search).has('latency');

function attach(backend: GameBackend) {
  unsubscribe?.();
  if (LATENCY) backend = withLatencyLog(backend);
  deps.backend = backend;
  overShown = false;
  director.reset();
  audio.stopLoops();
  store.reset();
  toasts.clear();
  unsubscribe = connect(backend, { store, director, audio, rec }, (e) => {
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
    onDebugLog: () => void exportLog(recorder),
    onQuit: () => {
      unsubscribe?.(); director.reset(); audio.stopLoops(); store.reset(); store.set({ view: null });
      if (mode === 'chain') void returnLeftover();
      title();
    },
  });
}

/** Sends the sled's leftover test ETH back to the wallet that funded it. Burner-signed, no popup. */
async function returnLeftover() {
  const s = await sled;
  if (!s) return;
  try {
    await s.backend.settled(); // a resolve still confirming pays its gas from this balance
    const h = await cashOut(s);
    if (h) toasts.show('Leftover test ETH sent back to your wallet.', [], { label: 'View tx', href: `${EXPLORER}/tx/${h}` }, 8000);
  } catch (e) {
    console.warn('cash out', e);
    toasts.show('Could not send the leftover test ETH back yet.', [{ label: 'Return leftover ETH', run: () => void returnLeftover() }]);
  }
}

/** Page load: leftover from an earlier session goes back automatically, unless a match on chain still needs it. */
async function leftoverOnLoad() {
  const s = await sled;
  const value = s ? await leftover(s).catch(() => 0n) : 0n;
  if (!s || !value) return;
  const g = await s.publicClient.readContract({ address: CONTRACT, abi: winterWishMeAbi, functionName: 'getGame', args: [s.account.address] }).catch(() => null);
  if (g && g.phase !== 1 && g.phase !== 2) return void returnLeftover(); // IDLE or OVER
  toasts.show(`Your sled still holds ${Number(formatEther(value)).toFixed(4)} test ETH from an earlier game.`,
    [{ label: 'Return leftover ETH', run: () => void returnLeftover() }]);
}
if (chainReady) void leftoverOnLoad();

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
