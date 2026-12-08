// Replays real Sepolia event tapes (scripts/tape.ts) through the real store + director + controller with a timed
// fake scene, then checks that every on-chain step yields exactly one visual sequence.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameBackend, GameEvent } from './game/types';
import type { ClipId, LoopId, SceneAPI } from './scene/types';
import { createStore } from './store';
import { createDirector } from './director';
import { connect, createController } from './controller';
import { fakeScene } from './testkit';

type Entry = { t: number; kind: 'event'; e: GameEvent } | { t: number; kind: 'action'; label: string; phase: 'start' | 'end'; error?: string };
const tapes = import.meta.glob<{ entries: Entry[] }>('./__tapes__/*.json', { eager: true, import: 'default' });

// Real clip lengths (scene/animation.ts CLIP_DURATIONS), in s.
const DUR: Partial<Record<ClipId, number>> = {
  A03_santaUseItem: 3.2, A04_santaHitRock: 1.8, A05_santaHitPlain: 1.5, A07_santaKO: 2.8, A08_santaVictory: 2.6, A09_santaIntro: 2.4,
  B01_aim: 0.75, B03_fire: 0.7, B04_flight: 0.9, B05_reload: 2.0, B06_eject: 1.8, C_playerUseItem: 3.2, C09_gogglesReveal: 1.4,
  D01_playerHitRock: 1.4, D02_playerHitPlain: 1.2, D04_playerKO: 2.4,
};
export const SUSPENSE: LoopId[] = ['A02_santaThinking', 'B01b_wildSpin', 'B02_fuse', 'C07_gogglesFog', 'C08_hairDryer'];

export async function replay(entries: Entry[]) {
  const t0 = Date.now();
  const now = () => Date.now() - t0;
  const { scene, log: plain } = fakeScene();
  const log: { t: number; s: string }[] = [];
  const at = (s: string) => log.push({ t: now(), s });
  const timed: SceneAPI = {
    ...scene,
    setTable: () => at('setTable'),
    play: async (clip, o) => { at(`play:${clip}${o?.target ? ':' + o.target : ''}`); await new Promise((r) => setTimeout(r, (DUR[clip] ?? 1) * 1000)); },
    loop: (id, o) => { at(`loop:${id}`); const stop = scene.loop(id, o); return () => { at(`stop:${id}`); stop(); }; },
  };
  void plain;
  const store = createStore();
  const director = createDirector(timed, { overlay: store.optimistic, announce: (text) => at(`banner:${text}`) });
  const listeners = new Set<(e: GameEvent) => void>();
  const pending: ((err?: string) => void)[] = [];
  const call = () => new Promise<void>((res, rej) => pending.push((err) => (err ? rej(new Error(err)) : res())));
  const backend: GameBackend = {
    start: call, resume: call, fire: call, useGoggles: call, useHairDryer: call,
    onEvent: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
  };
  connect(backend, { store, director });
  const ctl = createController({ backend, scene: timed, store, director, toggleLedger() {}, menu() {} });

  let shift = 0; // a real player cannot click before the director unlocks input: later tape entries move with the click
  for (const x of entries) {
    const due = x.t + shift - now();
    if (due > 0) await vi.advanceTimersByTimeAsync(due);
    if (x.kind === 'event') { at(`event:${x.e.type}`); listeners.forEach((cb) => cb(x.e)); continue; }
    if (x.phase === 'end') { pending.shift()?.(x.error); continue; }
    const m = /^(fire (santa|self) queued \[(\d*)\]|goggles slot (\d)|hairDryer slot (\d))/.exec(x.label);
    if (!m) { if (x.label !== 'settled') void backend.resume().catch(() => {}); continue; }
    for (let waited = 0; !ctl.canAct() && waited < 30_000; waited += 50) { await vi.advanceTimersByTimeAsync(50); shift += 50; }
    at(`click:${x.label}`);
    if (m[4] ?? m[5]) void ctl.useItem(Number(m[4] ?? m[5]));
    else {
      if (m[3]) void ctl.useItem(Number(m[3]));
      void ctl.fire(m[2] === 'santa');
    }
  }
  await vi.advanceTimersByTimeAsync(30_000);
  return { log, store };
}

/** Problems a player would see (empty = seamless): restarted or flashing suspense loops, repeated turn banners. */
export function findDuplicates(log: { t: number; s: string }[], minHoldMs = 1000) {
  const issues: string[] = [];
  const active = new Map<string, number>();
  let outcomeSinceStop = new Map<string, boolean>();
  for (const { t, s } of log) {
    const [kind, id] = s.split(':');
    if (kind === 'loop' && SUSPENSE.includes(id as LoopId)) {
      if (active.has(id)) issues.push(`${t}ms ${id} started again while already running`);
      if (outcomeSinceStop.get(id) === false) issues.push(`${t}ms ${id} restarted with no outcome since it stopped`);
      active.set(id, t);
    }
    if (kind === 'stop' && active.has(id)) {
      if (t - active.get(id)! < minHoldMs) issues.push(`${t}ms ${id} flashed for ${t - active.get(id)!}ms`);
      active.delete(id);
      outcomeSinceStop.set(id, false);
    }
    if (kind === 'play' && /B03_fire|B06_eject|C09_gogglesReveal|B05_reload|A07|D04/.test(id)) outcomeSinceStop = new Map();
  }
  // One turn banner per turn: the same banner twice needs the other side's turn (or a new round) in between.
  const banners = log.filter((l) => l.s.startsWith('banner:'));
  let prev = '';
  for (const { t, s } of banners) {
    if (s.startsWith('banner:Round')) { prev = ''; continue; }
    if (s === prev) issues.push(`${t}ms "${s}" shown again in the same turn`);
    prev = s;
  }
  return issues;
}

/** Facts each tape contains once (reveal by tx, reload by round): the scene must show each exactly once. */
export function countFacts(entries: Entry[]) {
  const ev = entries.flatMap((x) => (x.kind === 'event' ? [x.e] : []));
  const reveals = new Set(ev.flatMap((e) => (e.type === 'reveal' ? [`${e.resolveTx ?? e.actionTx}:${e.shooter}:${e.kind}`] : [])));
  const loads = new Set(ev.flatMap((e) => (e.type === 'roundLoaded' ? [`${e.txHash}:${e.round}`] : [])));
  return { reveals: reveals.size, loads: loads.size };
}

/** v2 exchanges in a tape (player reveal + Santa's reply in the same resolve) and how many waits each one took. */
export function exchanges(entries: Entry[]) {
  const out: { waits: number }[] = [];
  let waits = 0, player: string | undefined;
  for (const x of entries) {
    if (x.kind === 'action' && x.phase === 'start') { waits = 0; player = undefined; }
    if (x.kind !== 'event') continue;
    const e = x.e;
    if (e.type === 'waiting') waits++;
    if (e.type === 'reveal' && e.shooter === 'player') player = e.resolveTx;
    if (e.type === 'reveal' && e.shooter === 'santa' && player && e.resolveTx === player) { out.push({ waits }); player = undefined; }
  }
  return out;
}

describe('Sepolia tape replays', () => {
  afterEach(() => vi.useRealTimers());
  for (const [name, tape] of Object.entries(tapes)) {
    it(`${name}: one visual sequence per on-chain step`, async () => {
      vi.useFakeTimers();
      const { log } = await replay(tape.entries);
      if (import.meta.env.TAPE_LOG) console.log(log.map((l) => `${String(l.t).padStart(7)} ${l.s}`).join('\n'));
      const facts = countFacts(tape.entries);
      const count = (re: RegExp) => log.filter((l) => re.test(l.s)).length;
      expect(count(/^play:(B03_fire|B06_eject)/)).toBe(facts.reveals);
      expect(count(/^play:B05_reload/)).toBe(facts.loads);
      expect(findDuplicates(log)).toEqual([]);
      for (const x of exchanges(tape.entries)) expect(x.waits).toBe(1); // v2: the exchange is one wait
    }, 60_000);
  }
});
