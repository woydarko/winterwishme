import { describe, expect, it, vi } from 'vitest';
import { createStore } from './store';
import { view } from './testkit';

describe('store', () => {
  it('peek is set by goggles and cleared by the next reveal', () => {
    const s = createStore();
    s.apply({ type: 'peek', isRock: true });
    expect(s.get().peek).toBe(true);
    s.apply({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 });
    expect(s.get().peek).toBe(null);
  });
  it('ledger gets one row per reveal, tagged with round and tx links', () => {
    const s = createStore();
    s.apply({ type: 'state', view: view({ round: 2 }) });
    s.apply({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0, actionTx: '0xa', resolveTx: '0xb' });
    s.apply({ type: 'roundLoaded', round: 3, n: 4, r: 2, playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0], txHash: '0xc' });
    expect(s.get().ledger).toEqual([
      { round: 2, kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0, actionTx: '0xa', resolveTx: '0xb' },
      { round: 3, kind: 'load', n: 4, r: 2, resolveTx: '0xc' },
    ]);
  });
  it('gameOver is recorded; queued slots are hidden from the displayed tray', () => {
    const s = createStore();
    s.apply({ type: 'state', view: view({ playerItems: [2, 3, 0, 0] }) });
    s.set({ queue: [1] });
    expect(s.tray()).toEqual([2, 0, 0, 0]);
    s.apply({ type: 'gameOver', playerWon: true });
    expect(s.get().over).toEqual({ playerWon: true });
  });
});

describe('store: waiting hint (L-SPEED)', () => {
  it('shows the in-world hint only after 15 s of waiting, and drops it when the wait ends', () => {
    vi.useFakeTimers();
    try {
      const s = createStore();
      s.apply({ type: 'waiting', kind: 'fire', secretAim: false });
      s.apply({ type: 'state', view: view({ phase: 'PENDING_REVEAL' }) }); // still waiting
      vi.advanceTimersByTime(14_000);
      expect(s.get().status).toBe('Lighting the fuse…');
      vi.advanceTimersByTime(1_000);
      expect(s.get().status).toBe('The elves are checking the snow…');
      s.apply({ type: 'waiting', kind: 'santa', secretAim: false });
      s.apply({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'santa', isRock: false, damage: 0 });
      vi.advanceTimersByTime(20_000);
      expect(s.get().status).not.toMatch(/elves/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('store: one wait, one hint (Sepolia)', () => {
  it('a repeated waiting does not restart the hint; a gentle slow-chain note after 45 s', () => {
    vi.useFakeTimers();
    try {
      const s = createStore();
      s.apply({ type: 'waiting', kind: 'santa', secretAim: false });
      vi.advanceTimersByTime(10_000);
      s.apply({ type: 'waiting', kind: 'santa', secretAim: true }); // same wait, aim now known to be secret
      vi.advanceTimersByTime(5_000);
      expect(s.get().status).toBe('The elves are checking the snow…');
      vi.advanceTimersByTime(30_000);
      expect(s.get().status).toBe('Sepolia is slow right now. Nothing is lost; the snow is still on its way.');
      s.apply({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'santa', isRock: false, damage: 0 });
      expect(s.get().status).not.toMatch(/Sepolia/);
    } finally {
      vi.useRealTimers();
    }
  });
});
