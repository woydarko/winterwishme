// Test helpers (imported by *.test.ts only).
import type { SceneAPI } from './scene/types';
import type { GameView } from './game/types';

export function fakeScene() {
  const log: string[] = [];
  const scene: SceneAPI = {
    async mount() {},
    setTable() { log.push('setTable'); },
    async play(clip, opts) { log.push(`play:${clip}${opts?.target ? ':' + opts.target : ''}`); },
    loop(id) { log.push(`loop:${id}`); return () => log.push(`stop:${id}`); },
    onItemClick() {}, onTargetClick() {}, setReducedMotion() {}, dispose() {},
  };
  return { scene, log };
}

export const view = (o: Partial<GameView> = {}): GameView => ({
  playerBumps: 0, santaBumps: 0, remaining: 3, remainingRocks: 1, round: 1,
  playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0], playerAsleep: false, santaAsleep: false,
  turn: 'player', phase: 'AWAIT_PLAYER', nonce: 1, mittenArmed: false, flipped: false, pendingKind: 'NONE', ...o,
});
