import { describe, expect, it, vi } from 'vitest';
import { createStore } from './store';
import { view } from './testkit';

describe('store', () => {
  it('peek is set by goggles and cleared by the next reveal', () => {
    const s = createStore();
    s.land({ type: 'peek', isRock: true });
    expect(s.get().peek).toBe(true);
    s.land({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 });
    expect(s.get().peek).toBe(null);
  });
  it('ledger gets one row per reveal, tagged with round and tx links', () => {
    const s = createStore();
    s.apply({ type: 'state', view: view({ round: 2 }) });
    s.land({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0, actionTx: '0xa', resolveTx: '0xb' });
    s.land({ type: 'roundLoaded', round: 3, n: 4, r: 2, playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0], txHash: '0xc' });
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
  it("a new round's items stay hidden until the scene shows the reload (owner bug)", () => {
    const s = createStore();
    s.show(view({ playerItems: [0, 0, 0, 0] })); // the table as the director shows it: round 1 used up
    s.apply({ type: 'state', view: view({ playerItems: [4, 5, 0, 0] }) }); // round 2 state, reload not played yet
    expect(s.tray()).toEqual([0, 0, 0, 0]);
    s.show(view({ playerItems: [4, 5, 0, 0] })); // reload landed
    expect(s.tray()).toEqual([4, 5, 0, 0]);
  });
});

describe('store: waits show only the in-world status line (owner: no elves hint, no slow-chain note)', () => {
  it('a long wait keeps "The fuse is burning." with no timed text', () => {
    vi.useFakeTimers();
    try {
      const s = createStore();
      s.land({ type: 'waiting', kind: 'fire', secretAim: false });
      s.apply({ type: 'state', view: view({ phase: 'PENDING_REVEAL' }) });
      vi.advanceTimersByTime(120_000);
      expect(s.get().status).toBe('The fuse is burning.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('backend events change logic state at once; status, ledger and peek wait for the animation (land)', () => {
    const s = createStore();
    s.apply({ type: 'state', view: view({ playerBumps: 1 }) });
    s.apply({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: true, damage: 1 });
    expect(s.get()).toMatchObject({ view: { playerBumps: 1 }, ledger: [], status: '', display: null });
    s.show(view({ playerBumps: 2 }));
    s.land({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: true, damage: 1 });
    expect(s.get()).toMatchObject({ display: { playerBumps: 2 }, status: 'Rock! You lose a gingerbread.' });
    expect(s.get().ledger).toHaveLength(1);
  });
});
