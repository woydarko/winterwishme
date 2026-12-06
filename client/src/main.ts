import './ui/styles.css';
import { createScene } from './scene';
import type { GameBackend } from './game/types';
import { createMockBackend } from './game/mockBackend';
import { createStore } from './store';
import { createDirector } from './director';
import { createController } from './controller';
import { mountHud, mountSceneTip } from './ui/hud';
import { showGameOver, showHowTo, showMenu, showTitle } from './ui/screens';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const root = document.getElementById('ui')!;
const scene = createScene();
await scene.mount(canvas);
scene.loop('A01_santaIdle');

const settings = {
  get reducedMotion() { return (localStorage.getItem('wwm.reducedMotion') ?? String(matchMedia('(prefers-reduced-motion: reduce)').matches)) === 'true'; },
  set reducedMotion(on: boolean) { localStorage.setItem('wwm.reducedMotion', String(on)); scene.setReducedMotion(on); },
  get muted() { return localStorage.getItem('wwm.muted') === 'true'; },
  set muted(on: boolean) { localStorage.setItem('wwm.muted', String(on)); },
};
scene.setReducedMotion(settings.reducedMotion);

const store = createStore();
const director = createDirector(scene);
let unsubscribe: (() => void) | undefined;
const deps = {
  backend: null as unknown as GameBackend,
  scene, store, director,
  toggleLedger: () => {}, // wired in C4
  menu: () => openMenu(),
};
const ctl = createController(deps);
mountHud(root, store, ctl, { onLedger: () => deps.toggleLedger() });

scene.onItemClick((side, slot) => { if (side === 'player') void ctl.useItem(slot); });
scene.onTargetClick((target) => void ctl.targetClick(target));
mountSceneTip(root, store, scene);
addEventListener('keydown', (e) => {
  if (root.querySelector('.panel') || (e.target as HTMLElement).matches('input, textarea')) return;
  void ctl.onKey(e.key);
});

let overShown = false;
store.subscribe((s) => {
  if (!s.over || overShown) return;
  overShown = true;
  void director.idle().then(() => showGameOver(root, {
    playerWon: s.over!.playerWon, rounds: s.view?.round ?? 0,
    shots: store.get().ledger.filter((r) => r.kind !== 'load').length,
    onLedger: () => deps.toggleLedger(), onAgain: () => void startMatch(deps.backend),
  }));
});

async function startMatch(backend: GameBackend) {
  unsubscribe?.();
  deps.backend = backend;
  overShown = false;
  store.reset();
  unsubscribe = backend.onEvent((e) => { store.apply(e); director.handle(e); });
  store.set({ busy: true });
  try { await backend.start(); } finally { store.set({ busy: false }); }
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
    onQuit: () => { unsubscribe?.(); store.reset(); store.set({ view: null }); title(); },
  });
}

function title() {
  showTitle(root, {
    chainReady: false, // C4 wires the Sepolia flow
    onChain: () => {},
    onPractice: () => withHowTo(() => void startMatch(createMockBackend({ delayMs: 2000 }))),
    onHowTo: () => showHowTo(root, () => {}),
  });
}
title();
