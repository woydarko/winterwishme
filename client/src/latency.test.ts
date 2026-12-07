import { describe, expect, it, vi } from 'vitest';
import type { GameBackend, GameEvent } from './game/types';
import { withLatencyLog } from './latency';

describe('?latency dev log', () => {
  it('logs click -> outcome shown and click -> unlocked for each action', async () => {
    let emit!: (e: GameEvent) => void;
    let now = 1000;
    const inner: GameBackend = {
      start: async () => {}, useGoggles: async () => {}, useHairDryer: async () => {}, resume: async () => {},
      fire: async () => { now += 4000; emit({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 }); now += 2000; },
      onEvent: (cb) => { emit = cb; return () => {}; },
    };
    const log = vi.fn();
    await withLatencyLog(inner, log, () => now).fire([], true);
    expect(log).toHaveBeenCalledWith('[latency] fire: outcome 4.0 s, unlocked 6.0 s');
  });
});
