import { describe, expect, it, vi } from 'vitest';
import type { GameBackend, GameEvent, GameView } from './game/types';
import { createStore } from './store';
import { createDirector } from './director';
import { connect, createController } from './controller';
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
  const ui = { toggleLedger: vi.fn(), menu: vi.fn() };
  const director = createDirector(scene, { overlay: store.optimistic });
  const c = createController({ backend, scene, store, director, ...ui });
  // Backend events reach the store and the director like in main.ts.
  const emit = (e: GameEvent) => { store.apply(e); director.handle(e); };
  emit({ type: 'state', view: v });
  return { c, calls, log, store, ui, backend, director, emit, scene };
}

describe('controller', () => {
  it('queued item clicks play clips immediately and are passed to the next action as slots', async () => {
    const { c, calls, log, store, director } = setup();
    c.useItem(1);
    await director.idle();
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
    store.land({ type: 'peek', isRock: true } as GameEvent);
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

describe('controller: instant items show their effect at once (owner playtest)', () => {
  const sleepLoops = (log: string[]) => log.filter((l) => l.includes('A06'));

  it('music box puts Santa to sleep right after its clip, before any fire', async () => {
    const { c, log, store, director } = setup();
    c.useItem(3); // music box
    expect(store.shown()!.santaAsleep).toBe(true); // HUD badge at click
    await director.idle();
    expect(log.indexOf('loop:A06_santaAsleep')).toBeGreaterThan(log.indexOf('play:C_playerUseItem'));
    expect(store.get().status).toMatch(/fell asleep/);
    expect(store.get().view!.santaAsleep).toBe(false); // nothing confirmed yet
  });

  it('compress lowers the bump before fire', async () => {
    const { c, calls, store, director, scene } = setup();
    const bumps: number[] = [];
    scene.setTable = (t) => { bumps.push(t.playerBumps); };
    c.useItem(0); // compress, player has 1 bump
    expect(store.shown()!.playerBumps).toBe(0);
    await director.idle();
    expect(bumps).toEqual([1, 0]); // initial state, then the compress
    expect(calls).toEqual([]);
  });

  it('no second sleep loop and no flicker when the confirmed state arrives (stale state first)', async () => {
    const { c, log, store, director, emit, backend } = setup();
    backend.fire = async (q) => {
      emit({ type: 'state', view: view() }); // stale refresh while the tx is in flight
      emit({ type: 'itemUsed', side: 'player', item: 5, slot: q[0] });
      emit({ type: 'asleep', side: 'santa' });
      emit({ type: 'state', view: view({ santaAsleep: true, playerItems: [2, 3, 1, 0], phase: 'PENDING_REVEAL' }) });
    };
    c.useItem(3);
    await director.idle();
    await c.fire(true);
    await director.idle();
    expect(sleepLoops(log)).toEqual(['loop:A06_santaAsleep']);
    expect(store.get().sent).toEqual([]);
  });

  it('rolls the optimistic effect back when a failed action cancels the queued item', async () => {
    const { c, log, store, director, emit, backend } = setup();
    backend.fire = async () => {
      emit({ type: 'state', view: view({ turn: 'santa' }) }); // reverted: the chain moved on
      throw new Error('reverted');
    };
    c.useItem(3);
    await director.idle();
    await c.fire(true);
    await director.idle();
    expect(store.get().queue).toEqual([]);
    expect(store.shown()!.santaAsleep).toBe(false);
    expect(sleepLoops(log)).toEqual(['loop:A06_santaAsleep', 'stop:A06_santaAsleep']);
  });

  it('a failure while still our turn keeps the item queued and Santa asleep', async () => {
    const { c, log, store, director, backend } = setup();
    backend.fire = async () => { throw new Error('rpc'); };
    c.useItem(3);
    await c.fire(true);
    await director.idle();
    expect(store.get().queue).toEqual([3]);
    expect(sleepLoops(log)).toEqual(['loop:A06_santaAsleep']);
  });
});

describe('connect: store, director and audio apply each on-chain fact once', () => {
  it('drops an event whose fact id was already applied', async () => {
    let cb!: (e: GameEvent) => void;
    const backend = { onEvent: (f: (e: GameEvent) => void) => { cb = f; return () => {}; } } as unknown as GameBackend;
    const { scene, log } = fakeScene();
    const store = createStore();
    const director = createDirector(scene, { land: store.land });
    const audio = { handle: vi.fn() };
    connect(backend, { store, director, audio });
    const reveal = { type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1, id: 'r5:reveal:0' } as GameEvent;
    cb(reveal);
    cb({ ...reveal });
    await director.idle();
    expect(store.get().ledger).toHaveLength(1);
    expect(log.filter((l) => l.startsWith('play:B03_fire'))).toHaveLength(1);
    expect(audio.handle).toHaveBeenCalledTimes(1);
  });
});
