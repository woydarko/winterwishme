import { describe, expect, it } from 'vitest';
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
