// Test helpers (imported by *.test.ts only).
import { vi } from 'vitest';
import type { SceneAPI } from './scene/types';
import type { GameView } from './game/types';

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
