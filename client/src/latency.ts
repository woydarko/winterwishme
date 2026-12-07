// Dev-only `?latency`: logs click -> outcome shown and click -> input unlocked for each player action.
import type { GameBackend } from './game/types';

export function withLatencyLog(inner: GameBackend, log = console.info, now = () => performance.now()): GameBackend {
  let t0 = 0;
  let outcome: number | null = null;
  inner.onEvent((e) => {
    if (t0 && outcome === null && (e.type === 'reveal' || e.type === 'peek' || e.type === 'roundLoaded')) outcome = now() - t0;
  });
  const timed = (label: string, act: () => Promise<void>) => async () => {
    t0 = now();
    outcome = null;
    try {
      await act();
    } finally {
      const unlocked = now() - t0;
      log(`[latency] ${label}: outcome ${((outcome ?? unlocked) / 1000).toFixed(1)} s, unlocked ${(unlocked / 1000).toFixed(1)} s`);
      t0 = 0;
    }
  };
  return {
    ...inner,
    start: () => timed('start', () => inner.start())(),
    fire: (q, atSanta) => timed('fire', () => inner.fire(q, atSanta))(),
    useGoggles: (q, slot) => timed('goggles', () => inner.useGoggles(q, slot))(),
    useHairDryer: (q, slot) => timed('hair dryer', () => inner.useHairDryer(q, slot))(),
  };
}
