import type { ItemId, Side } from '../game/types';
import { createScene, getSceneStats } from './index';
import type { ClipId, LoopId, TableState } from './types';

const CLIP_IDS: ClipId[] = [
  'A09_santaIntro',
  'A03_santaUseItem',
  'A04_santaHitRock',
  'A05_santaHitPlain',
  'A07_santaKO',
  'A08_santaVictory',
  'B01_aim',
  'B03_fire',
  'B04_flight',
  'B05_reload',
  'B06_eject',
  'C_playerUseItem',
  'C09_gogglesReveal',
  'D01_playerHitRock',
  'D02_playerHitPlain',
  'D04_playerKO',
];

const LOOP_IDS: LoopId[] = [
  'A01_santaIdle',
  'A02_santaThinking',
  'A06_santaAsleep',
  'B01b_wildSpin',
  'B02_fuse',
  'C07_gogglesFog',
  'C08_hairDryer',
  'D03_playerAsleep',
];

const PRESETS: Array<{ label: string; state: TableState }> = [
  {
    label: 'Fresh Round 6/3',
    state: {
      playerItems: [1, 3, 0, 0],
      santaItems: [2, 6, 0, 0],
      remaining: 6,
      remainingRocks: 3,
      playerBumps: 0,
      santaBumps: 0,
    },
  },
  {
    label: 'All 6 Items',
    state: {
      playerItems: [1, 2, 3, 4],
      santaItems: [5, 6, 1, 3],
      remaining: 8,
      remainingRocks: 4,
      playerBumps: 1,
      santaBumps: 2,
    },
  },
  {
    label: 'High Tension 2/1 + 3 Bumps',
    state: {
      playerItems: [6, 0, 3, 0],
      santaItems: [5, 0, 4, 0],
      remaining: 2,
      remainingRocks: 1,
      playerBumps: 3,
      santaBumps: 3,
    },
  },
  {
    label: 'Santa KO 4 Bumps',
    state: {
      playerItems: [0, 0, 0, 0],
      santaItems: [0, 0, 0, 0],
      remaining: 1,
      remainingRocks: 0,
      playerBumps: 1,
      santaBumps: 4,
    },
  },
  {
    label: 'Clean Reset',
    state: {
      playerItems: [0, 0, 0, 0],
      santaItems: [0, 0, 0, 0],
      remaining: 0,
      remainingRocks: 0,
      playerBumps: 0,
      santaBumps: 0,
    },
  },
];

const canvas = document.getElementById('sandbox-canvas') as HTMLCanvasElement;
const clipsBox = document.getElementById('clips-grid')!;
const loopsBox = document.getElementById('loops-grid')!;
const presetsBox = document.getElementById('presets-grid')!;
const itemsQuickBox = document.getElementById('items-quick-grid');
const logBox = document.getElementById('event-log')!;
const perfBox = document.getElementById('perf-hud')!;

const optTarget = document.getElementById('opt-target') as HTMLSelectElement;
const optItem = document.getElementById('opt-item') as HTMLSelectElement;
const optRock = document.getElementById('opt-rock') as HTMLInputElement;
const optSlot = document.getElementById('opt-slot') as HTMLSelectElement;
const optSide = document.getElementById('opt-side') as HTMLSelectElement;
const optN = document.getElementById('opt-n') as HTMLInputElement;
const optR = document.getElementById('opt-r') as HTMLInputElement;
const optReduced = document.getElementById('opt-reduced') as HTMLInputElement;
const togglePanelBtn = document.getElementById('toggle-panel')!;
const drawer = document.getElementById('controls-drawer')!;

function log(msg: string): void {
  const row = document.createElement('div');
  row.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
  logBox.prepend(row);
  while (logBox.children.length > 30) {
    logBox.lastChild?.remove();
  }
}

const scene = createScene();
await scene.mount(canvas);
scene.setTable(PRESETS[0].state);

scene.onItemClick((side, slot) => log(`onItemClick(${side}, ${slot})`));
scene.onTargetClick((target) => log(`onTargetClick(${target})`));

togglePanelBtn.addEventListener('click', () => {
  drawer.classList.toggle('collapsed');
});

optReduced.addEventListener('change', () => {
  scene.setReducedMotion(optReduced.checked);
  log(`setReducedMotion(${optReduced.checked})`);
});

function readOpts() {
  return {
    target: optTarget.value as Side,
    item: Number(optItem.value) as ItemId,
    isRock: optRock.checked,
    slot: Number(optSlot.value),
    side: optSide.value as Side,
    n: Math.max(2, Math.min(8, Number(optN.value) || 6)),
    r: Math.max(1, Math.min(7, Number(optR.value) || 3)),
  };
}

for (const id of CLIP_IDS) {
  const btn = document.createElement('button');
  btn.textContent = id;
  btn.addEventListener('click', async () => {
    const opts = readOpts();
    const t0 = performance.now();
    log(`play(${id}, ${JSON.stringify(opts)})`);
    await scene.play(id, opts);
    log(`resolved ${id} in ${(performance.now() - t0).toFixed(0)} ms`);
  });
  clipsBox.appendChild(btn);
}

const activeLoops = new Map<LoopId, () => void>();
for (const id of LOOP_IDS) {
  const btn = document.createElement('button');
  btn.textContent = id;
  btn.addEventListener('click', () => {
    const stop = activeLoops.get(id);
    if (stop) {
      stop();
      activeLoops.delete(id);
      btn.classList.remove('active');
      log(`stop(${id})`);
    } else {
      const nextStop = scene.loop(id, readOpts());
      activeLoops.set(id, nextStop);
      btn.classList.add('active');
      log(`loop(${id})`);
    }
  });
  loopsBox.appendChild(btn);
}

for (const preset of PRESETS) {
  const btn = document.createElement('button');
  btn.textContent = preset.label;
  btn.addEventListener('click', () => {
    scene.setTable(preset.state);
    log(`setTable("${preset.label}")`);
  });
  presetsBox.appendChild(btn);
}

const ITEM_NAMES: Record<Exclude<ItemId, 0>, string> = {
  1: 'Goggles',
  2: 'Compress',
  3: 'Carrot',
  4: 'Hair Dryer',
  5: 'Music Box',
  6: 'Mitten',
};
if (itemsQuickBox) {
  for (const side of ['player', 'santa'] as const) {
    for (const item of [1, 2, 3, 4, 5, 6] as const) {
      const btn = document.createElement('button');
      btn.textContent = `${side === 'player' ? 'P' : 'S'}: ${ITEM_NAMES[item]}`;
      btn.dataset.testItem = `${side}-${item}`;
      btn.addEventListener('click', async () => {
        const slot = (item - 1) % 4;
        const clip = side === 'player' ? 'C_playerUseItem' : 'A03_santaUseItem';
        const t0 = performance.now();
        log(`play(${clip}, item=${item}, side=${side}, slot=${slot})`);
        await scene.play(clip, { side, item, slot });
        log(`resolved ${clip}(${item}) in ${(performance.now() - t0).toFixed(0)} ms`);
      });
      itemsQuickBox.appendChild(btn);
    }
  }
}

// Live FPS & WebGL budget HUD
let frames = 0;
let lastSample = performance.now();
let fps = 0;

function updatePerf() {
  frames++;
  const now = performance.now();
  if (now - lastSample >= 500) {
    fps = Math.round((frames * 1000) / (now - lastSample));
    frames = 0;
    lastSample = now;
    const stats = getSceneStats(scene);
    const trisK = (stats.triangles / 1000).toFixed(1);
    perfBox.textContent =
      `FPS: ${fps} | Calls: ${stats.calls}/120 | Tris: ${trisK}k/200k | Geo: ${stats.geometries} | Tex: ${stats.textures}`;
  }
  requestAnimationFrame(updatePerf);
}
requestAnimationFrame(updatePerf);
