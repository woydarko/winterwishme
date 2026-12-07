import { describe, expect, it, vi } from 'vitest';
import type { GameBackend, GameEvent, GameView } from './game/types';
import { createStore } from './store';
import { createDirector } from './director';
import { createController } from './controller';
import { fakeScene, view as baseView } from './testkit';

const view = (o: Partial<GameView> = {}): GameView => baseView({ playerBumps: 1, playerItems: [2, 3, 1, 5], ...o });

function setup(v = view()) {
  const calls: unknown[][] = [];
  const backend: GameBackend = {
    start: async () => {},
    useGoggles: async (...a) => { calls.push(['goggles', ...a]); },
    useHairDryer: async (...a) => { calls.push(['dryer', ...a]); },
    fire: async (...a) => { calls.push(['fire', ...a]); },
    resume: async () => {},
    onEvent: () => () => {},
  };
  const { scene, log } = fakeScene();
  const store = createStore();
  store.apply({ type: 'state', view: v });
  const ui = { toggleLedger: vi.fn(), menu: vi.fn() };
  const c = createController({ backend, scene, store, director: createDirector(scene), ...ui });
  return { c, calls, log, store, ui, backend };
}

describe('controller', () => {
  it('queued item clicks play clips immediately and are passed to the next action as slots', async () => {
    const { c, calls, log, store } = setup();
    c.useItem(1);
    expect(log).toContain('play:C_playerUseItem');
    c.useItem(0);
    expect(store.get().queue).toEqual([1, 0]);
    await c.fire(true);
    expect(calls).toEqual([['fire', [1, 0], true]]);
    expect(store.get().queue).toEqual([]);
  });

  it('goggles flush the queue in their own action', async () => {
    const { c, calls } = setup();
    c.useItem(1);
    await c.useItem(2);
    expect(calls).toEqual([['goggles', [1], 2]]);
  });

  it('ignores a queued slot clicked twice and music box while santa sleeps', () => {
    const { c, store } = setup(view({ santaAsleep: true }));
    c.useItem(0);
    c.useItem(0);
    c.useItem(3);
    expect(store.get().queue).toEqual([0]);
  });

  it("does nothing when it is not the player's turn", async () => {
    const { c, calls } = setup(view({ turn: 'santa' }));
    await c.fire(true);
    c.useItem(0);
    expect(calls).toEqual([]);
  });

  it('carrot after a known peek flips the private knowledge', () => {
    const { c, store } = setup();
    store.apply({ type: 'peek', isRock: true } as GameEvent);
    c.useItem(1);
    expect(store.get().peek).toBe(false);
  });

  it('restores the queue when the action fails', async () => {
    const { c, store, backend } = setup();
    backend.fire = async () => { throw new Error('WrongPhase'); };
    c.useItem(0);
    await c.fire(true);
    expect(store.get().queue).toEqual([0]);
    expect(store.get().busy).toBe(false);
  });

  it('goggles are refused when the slate already tells the outcome', async () => {
    const { c, calls } = setup(view({ remaining: 2, remainingRocks: 2 }));
    await c.useItem(2);
    expect(calls).toEqual([]);
  });

  it('keyboard: 1-4 items, S/M fire, L ledger, Esc menu', async () => {
    const { c, calls, store, ui } = setup();
    c.onKey('2');
    expect(store.get().queue).toEqual([1]);
    c.onKey('l');
    c.onKey('Escape');
    expect(ui.toggleLedger).toHaveBeenCalled();
    expect(ui.menu).toHaveBeenCalled();
    await c.onKey('m');
    expect(calls).toEqual([['fire', [1], false]]);
    store.apply({ type: 'state', view: view() });
    await c.onKey('S');
    expect(calls.at(-1)).toEqual(['fire', [], true]);
  });
});

describe('controller: scene target clicks', () => {
  it('fires once for a burst of clicks and ignores clicks while an action is in flight', async () => {
    const { c, calls } = setup();
    const p = c.targetClick('santa');
    c.targetClick('santa');
    c.targetClick('player');
    await p;
    expect(calls).toEqual([['fire', [], true]]);
  });
});

describe('controller: contract parity', () => {
  it('refuses the weight while one is armed or already packed', () => {
    const armed = setup(view({ playerItems: [6, 6, 0, 0], mittenArmed: true }));
    armed.c.useItem(0);
    expect(armed.store.get().queue).toEqual([]);
    const packed = setup(view({ playerItems: [6, 6, 0, 0] }));
    packed.c.useItem(0);
    packed.c.useItem(1);
    expect(packed.store.get().queue).toEqual([0]);
  });
});
