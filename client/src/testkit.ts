// Test helpers (imported by *.test.ts only).
import { vi } from 'vitest';
import type { LoopId, SceneAPI } from './scene/types';
import type { GameView } from './game/types';
import type { Hex } from 'viem';
import type { ChainEvent, ChainPort, FhePort, RawGame } from './chain/chainBackend';

/** Scene double: logs calls and emits the loop cues a real scene emits (loopStart/loopStop) to onCue listeners. */
export function fakeScene() {
  const log: string[] = [];
  const cueCbs: ((cue: string) => void)[] = [];
  const emit = (cue: string) => cueCbs.forEach((cb) => cb(cue));
  const scene: SceneAPI = {
    async mount() {},
    setTable() { log.push('setTable'); },
    async play(clip, opts) { log.push(`play:${clip}${opts?.target ? ':' + opts.target : ''}`); },
    loop(id) {
      log.push(`loop:${id}`);
      emit(`loopStart:${id}`);
      return () => { log.push(`stop:${id}`); emit(`loopStop:${id}`); };
    },
    onCue(cb) { cueCbs.push(cb); },
    onItemClick() {}, onTargetClick() {}, setReducedMotion() {}, dispose() {},
  };
  return { scene, log, emit };
}

/** Stubs AudioContext + fetch; `sources` records every buffer playback by file name (e.g. 'santa_snore_loop'). */
export function fakeAudio() {
  const sources: { name: string; loop: boolean; started: boolean; stopped: boolean }[] = [];
  const param = () => ({
    value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    setTargetAtTime() {}, cancelScheduledValues() {},
  });
  const node = () => ({ gain: param(), frequency: param(), connect: (n: unknown) => n, start() {}, stop() {} });
  class FakeContext {
    currentTime = 0;
    destination = {};
    createGain() { return node(); }
    createOscillator() { return node(); }
    createBufferSource() {
      const rec = { name: '', loop: false, started: false, stopped: false };
      return {
        set buffer(b: { name: string }) { rec.name = b.name; },
        set loop(on: boolean) { rec.loop = on; },
        loopStart: 0, loopEnd: 0, connect() {},
        start() { rec.started = true; sources.push(rec); },
        stop() { rec.stopped = true; },
      };
    }
    decodeAudioData(b: { url: string }) { return Promise.resolve({ name: b.url.replace(/^.*\/|\.\w+$/g, '') }); }
    resume() { return Promise.resolve(); }
  }
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, arrayBuffer: async () => ({ url }) }));
  const playing = (name: string) => sources.some((s) => s.name === name && s.started && !s.stopped);
  return { sources, playing, flush: () => new Promise((r) => setTimeout(r, 0)) };
}

export const view = (o: Partial<GameView> = {}): GameView => ({
  playerBumps: 0, santaBumps: 0, remaining: 3, remainingRocks: 1, round: 1,
  playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0], playerAsleep: false, santaAsleep: false,
  turn: 'player', phase: 'AWAIT_PLAYER', nonce: 1, mittenArmed: false, flipped: false, pendingKind: 'NONE', ...o,
});

export const PLAYER = '0x00000000000000000000000000000000000000aa' as Hex;
/** bytes32 handle whose byte 30 is the FHE type (0 = ebool, 5 = euint64). */
export const H = (type: number, tag = 1) => `0x${tag.toString(16).padStart(2, '0').repeat(30)}${type.toString(16).padStart(2, '0')}00` as Hex;

export function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

/** ChainPort + FhePort doubles over one mutable RawGame (see chain/chainBackend.test.ts for usage). */
export function fakeChain(over: Partial<RawGame> = {}) {
  const raw: RawGame = {
    playerBumps: 0, santaBumps: 0, remaining: 3, remainingRocks: 1, round: 1,
    playerItems: [1, 0, 0, 0], santaItems: [0, 0, 0, 0], playerAsleep: false, santaAsleep: false,
    mittenArmed: false, flippedPublic: false, nextKnown: false, nextKnownIsRock: false,
    turn: 0, phase: 1, pendingKind: 0, pendingActor: 0, santaMode: 0, pendingAtSanta: false, nonce: 5n, ...over,
  };
  const sent: [string, readonly unknown[]][] = [];
  const onSend: Record<string, (args: readonly unknown[]) => Hex> = {};
  const onWait: Record<string, () => ChainEvent[] | Promise<ChainEvent[]>> = {};
  let handles: Hex[] = [];
  let clear: unknown[] = [];
  const chain: ChainPort = {
    getGame: async () => ({ ...raw }),
    getPendingHandles: async () => handles,
    getNextHandle: async () => H(0, 9),
    send: async (fn, args) => { sent.push([fn, args]); return onSend[fn] ? onSend[fn](args) : (`0x${fn}` as Hex); },
    wait: async (hash) => ({ status: 'success', events: (await onWait[hash]?.()) ?? [] }),
  };
  const fhe: FhePort = {
    decryptPublic: async () => ({ clear, abi: '0xabi', proof: '0xproof' }),
    decryptUser: async () => true,
  };
  return {
    raw, sent, onSend, onWait, chain, fhe,
    pending(o: Partial<RawGame>, h: Hex[], c: unknown[]) { Object.assign(raw, { phase: 2, ...o }); handles = h; clear = c; },
  };
}


export const SUSPENSE: LoopId[] = ['A02_santaThinking', 'B01b_wildSpin', 'B02_fuse', 'C07_gogglesFog', 'C08_hairDryer'];

/** Problems a player would see (empty = seamless): restarted or flashing suspense loops, repeated turn banners. */
export function findDuplicates(log: { t: number; s: string }[], minHoldMs = 1000) {
  const issues: string[] = [];
  const active = new Map<string, { t: number; outcome: boolean }>(); // outcome: the wait it presents has ended
  let outcomeSinceStop = new Map<string, boolean>();
  for (const { t, s } of log) {
    const [kind, id] = s.split(':');
    if (kind === 'loop' && SUSPENSE.includes(id as LoopId)) {
      if (active.has(id)) issues.push(`${t}ms ${id} started again while already running`);
      if (outcomeSinceStop.get(id) === false) issues.push(`${t}ms ${id} restarted with no outcome since it stopped`);
      active.set(id, { t, outcome: false });
    }
    if (kind === 'stop' && active.has(id)) {
      const a = active.get(id)!;
      if (t - a.t < minHoldMs) issues.push(`${t}ms ${id} flashed for ${t - a.t}ms`);
      active.delete(id);
      outcomeSinceStop.set(id, a.outcome);
    }
    if (kind === 'play' && /B03_fire|B06_eject|C09_gogglesReveal|B05_reload|A07|D04/.test(id)) {
      outcomeSinceStop = new Map();
      active.forEach((a) => { a.outcome = true; });
    }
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

