import { describe, expect, it } from 'vitest';
import type { Hex } from 'viem';
import type { GameEvent } from '../game/types';
import { createChainBackend, toView, type RawGame } from './chainBackend';
import { fakeChain as fake, H, memStorage, PLAYER } from '../testkit';
import { createTxQueue } from './txQueue';

function backend(f: ReturnType<typeof fake>, storage = memStorage()) {
  const b = createChainBackend({ chain: f.chain, fhe: f.fhe, player: PLAYER, storage });
  const events: GameEvent[] = [];
  b.onEvent((e) => events.push(e));
  return { b, events, storage };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('ChainBackend', () => {
  it('emits the reveal at decrypt time, before the resolve receipt', async () => {
    const f = fake();
    const { b, events } = backend(f);
    await b.resume(); // load view
    f.onWait['0xfire'] = () => { f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: true }, [H(0)], [true]); return []; };
    let release!: () => void;
    f.onWait['0xresolve'] = () => new Promise((r) => { release = () => { Object.assign(f.raw, { phase: 1, nonce: 6n }); r([]); }; });
    const done = b.fire([], true);
    for (let i = 0; i < 10; i++) await tick();
    expect(events).toContainEqual({ type: 'waiting', kind: 'fire', secretAim: false });
    expect(events.find((e) => e.type === 'reveal')).toEqual({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1, actionTx: '0xfire', resolveTx: '0xresolve', id: 'r5:reveal:0' });
    expect(f.sent.at(-1)).toEqual(['resolve', [PLAYER, 5n, '0xabi', '0xproof']]);
    release();
    await done;
    expect(events.at(-1)).toMatchObject({ type: 'state', view: { phase: 'AWAIT_PLAYER', nonce: 6 } });
  });

  it('ignores a StaleNonce revert: someone else resolved, just refresh', async () => {
    const f = fake();
    f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: false }, [H(0)], [false]);
    f.onSend.resolve = () => { Object.assign(f.raw, { phase: 1, nonce: 6n }); throw new Error('The contract function "resolve" reverted. Error: StaleNonce()'); };
    const { b, events } = backend(f);
    await b.resume();
    expect(events.some((e) => e.type === 'error')).toBe(false);
    expect(events.find((e) => e.type === 'reveal')).toMatchObject({ target: 'player', isRock: false });
    expect(events.at(-1)).toMatchObject({ type: 'state', view: { phase: 'AWAIT_PLAYER' } });
  });

  it('resumes pending reveal after reload (SETUP)', async () => {
    const f = fake({ round: 0, remaining: 0 });
    f.pending({ pendingKind: 1 }, [H(5)], [42n]);
    f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, round: 1, nonce: 6n }); return [
      { eventName: 'RoundLoaded', args: { round: 1, n: 2, r: 1, playerItems: [2, 4, 0, 0], santaItems: [2, 2, 0, 0] } }]; };
    const { b, events } = backend(f);
    await b.resume();
    expect(f.sent).toEqual([['resolve', [PLAYER, 5n, '0xabi', '0xproof']]]);
    expect(events.map((e) => e.type).slice(0, 4)).toEqual(['state', 'waiting', 'roundLoaded', 'state']); // then the receipt's refresh
    expect(events[2]).toMatchObject({ round: 1, n: 2, r: 1, txHash: '0xresolve' });
  });

  it('start finishes a SETUP that is still pending instead of restarting (contract blocks the re-roll)', async () => {
    const f = fake({ round: 0, remaining: 0 });
    f.pending({ pendingKind: 1 }, [H(5)], [42n]);
    f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, round: 1, nonce: 6n }); return []; };
    const { b, events } = backend(f);
    await b.start();
    expect(f.sent.map(([fn]) => fn)).toEqual(['resolve']);
    expect(events.at(-1)).toMatchObject({ type: 'state', view: { phase: 'AWAIT_PLAYER', round: 1 } });
  });

  it('starting over a match in play does not show the old match forfeit as a loss', async () => {
    const f = fake();
    f.onWait['0xstartGame'] = () => { f.pending({ pendingKind: 1, round: 0, remaining: 0 }, [H(5)], [42n]); return [
      { eventName: 'GameOver', args: { playerWon: false } }, { eventName: 'GameStarted', args: {} }, { eventName: 'RevealPending', args: {} }]; };
    f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, round: 1, nonce: 7n }); return []; };
    const { b, events } = backend(f);
    await b.start();
    expect(events.some((e) => e.type === 'gameOver')).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: 'state', view: { phase: 'AWAIT_PLAYER' } });
  });

  it("santa's turn: item use from logs, public aim, then his reveal", async () => {
    const f = fake();
    f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: true }, [H(0)], [false]);
    f.onWait['0xresolve'] = () => {
      f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, turn: 0, nonce: 7n }); return []; };
      f.pending({ turn: 1, pendingKind: 2, pendingActor: 1, santaMode: 1, pendingAtSanta: false, mittenArmed: true, nonce: 6n }, [H(0, 2)], [true]);
      return [{ eventName: 'Resolved', args: { nonce: 6n, kind: 2, actor: 0, targetIsSanta: true, isRock: false, damage: 0 } },
        { eventName: 'ItemUsed', args: { actor: 1, item: 6, slot: 2 } }];
    };
    const { b, events } = backend(f);
    await b.resume();
    const kinds = events.map((e) => e.type);
    expect(events).toContainEqual({ type: 'itemUsed', side: 'santa', item: 6, slot: 2, id: 'r5:itemUsed:0' });
    expect(events).toContainEqual({ type: 'aim', side: 'santa', target: 'player' });
    expect(events).toContainEqual({ type: 'waiting', kind: 'santa', secretAim: false });
    expect(events.filter((e) => e.type === 'reveal')).toHaveLength(2); // the resolve's own Resolved log is not repeated
    const santaReveal = events.filter((e) => e.type === 'reveal')[1];
    expect(santaReveal).toMatchObject({ shooter: 'santa', target: 'player', isRock: true, damage: 2, actionTx: '0xresolve' });
    expect(kinds.indexOf('itemUsed')).toBeLessThan(kinds.lastIndexOf('reveal'));
  });

  it('PEEK: secret aim shown as wild spin, target from the reveal', async () => {
    const f = fake({ santaItems: [6, 0, 0, 0] });
    f.pending({ turn: 1, pendingKind: 2, pendingActor: 1, santaMode: 3 }, [H(0)], [false]);
    f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, turn: 0 }); return []; };
    const { b, events } = backend(f);
    await b.resume();
    expect(events).toContainEqual({ type: 'waiting', kind: 'santa', secretAim: true });
    expect(events.find((e) => e.type === 'reveal')).toMatchObject({ target: 'santa', isRock: false, damage: 0 });
  });

  it('certain shot resolved inside the action tx: reveal comes from the Resolved log', async () => {
    const f = fake({ remaining: 3, remainingRocks: 3 });
    const { b, events } = backend(f);
    await b.resume();
    f.onWait['0xfire'] = () => { Object.assign(f.raw, { remainingRocks: 2, remaining: 2, santaBumps: 1, turn: 0, nonce: 6n }); return [
      { eventName: 'Resolved', args: { nonce: 5n, kind: 2, actor: 0, targetIsSanta: true, isRock: true, damage: 1 } }]; };
    await b.fire([], true);
    expect(events.some((e) => e.type === 'waiting')).toBe(false);
    expect(events.find((e) => e.type === 'reveal')).toEqual({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1, actionTx: '0xfire', id: 'a5:reveal:0' });
  });

  it("santa's whole certain turn inside the player's action tx is emitted in log order", async () => {
    const f = fake({ remaining: 3, remainingRocks: 0 });
    const { b, events } = backend(f);
    await b.resume();
    events.length = 0;
    f.onWait['0xfire'] = () => { Object.assign(f.raw, { remaining: 1, nonce: 7n }); return [
      { eventName: 'Resolved', args: { nonce: 6n, kind: 2, actor: 0, targetIsSanta: true, isRock: false, damage: 0 } },
      { eventName: 'ItemUsed', args: { actor: 1, item: 2, slot: 0 } },
      { eventName: 'Resolved', args: { nonce: 7n, kind: 2, actor: 1, targetIsSanta: true, isRock: false, damage: 0 } }]; };
    await b.fire([], true);
    expect(events.map((e) => e.type === 'reveal' ? `reveal:${e.shooter}` : e.type)).toEqual(['reveal:player', 'itemUsed', 'reveal:santa', 'state']);
  });

  it('goggles peek is persisted by (player, nonce) and restored after reload', async () => {
    const f = fake();
    const first = backend(f);
    await first.b.resume();
    await first.b.useGoggles([], 0);
    expect(first.events).toContainEqual({ type: 'peek', isRock: true, id: 'a5:peek:0' });
    const again = backend(f, first.storage);
    await again.b.resume();
    expect(again.events).toContainEqual({ type: 'peek', isRock: true, id: 'a5:peek:0' });
    f.raw.nonce = 6n;
    const later = backend(f, first.storage);
    await later.b.resume();
    expect(later.events.some((e) => e.type === 'peek')).toBe(false);
  });

  it('a goggles decrypt that failed is retried by Resume (owner: goggles wasted)', async () => {
    const f = fake();
    const { b, events } = backend(f);
    await b.resume();
    f.fhe.decryptUser = async () => { throw Object.assign(new Error('relayer down'), { code: 'RELAYER_REQUEST_FAILED' }); };
    await expect(b.useGoggles([], 0)).rejects.toThrow('relayer down');
    expect(events.some((e) => e.type === 'peek')).toBe(false);
    f.fhe.decryptUser = async () => false;
    await b.resume();
    expect(events).toContainEqual({ type: 'peek', isRock: false, id: 'a5:peek:0' });
  });

  it('re-reads the nonce right before resolving and re-decrypts if it moved', async () => {
    const f = fake();
    f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: true }, [H(0)], [false]);
    let reads = 0;
    const getGame = f.chain.getGame;
    f.chain.getGame = async () => { if (++reads === 2) f.raw.nonce = 7n; return getGame(); };
    f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1 }); return []; };
    const { b } = backend(f);
    await b.resume();
    expect(f.sent).toEqual([['resolve', [PLAYER, 7n, '0xabi', '0xproof']]]);
  });

  it('insufficient funds emits an error event and rejects', async () => {
    const f = fake();
    f.onSend.fire = () => { throw new Error('insufficient funds for gas * price + value'); };
    const { b, events } = backend(f);
    await b.resume();
    await expect(b.fire([], true)).rejects.toThrow();
    expect(events.at(-1)).toMatchObject({ type: 'error', code: 'insufficientFunds' });
  });
});

describe('ChainBackend pipelining (L-SPEED)', () => {
  /** Player fired at themself; the reveal will be plain, so the rules predict another player turn. */
  function selfShot(f: ReturnType<typeof fake>) {
    f.onWait['0xfire'] = () => { f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: false }, [H(0)], [false]); return []; };
    let release!: (after: Partial<RawGame>) => void;
    f.onWait['0xresolve'] = () => new Promise((r) => { release = (after) => { Object.assign(f.raw, after); r([]); }; });
    return (after: Partial<RawGame>) => release(after);
  }

  it('input unlocks at decrypt when next turn is predicted for the player', async () => {
    const f = fake();
    const { b, events } = backend(f);
    await b.resume();
    const release = selfShot(f);
    await b.fire([], false); // resolves although the resolve receipt has not arrived
    expect(f.sent.map(([fn]) => fn)).toEqual(['fire', 'resolve']);
    expect(events.at(-1)).toMatchObject({ type: 'state', view: { phase: 'AWAIT_PLAYER', turn: 'player', remaining: 2, remainingRocks: 1, nonce: 6 } });
    release({ phase: 1, remaining: 2, nonce: 6n });
    await b.settled();
    expect(events.some((e) => e.type === 'error')).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: 'state', view: { phase: 'AWAIT_PLAYER', remaining: 2, nonce: 6 } });
  });

  it('next action is queued behind resolve with nonce+1', async () => {
    const f = fake();
    const q = createTxQueue({ getTransactionCount: async () => 7, waitForTransactionReceipt: () => new Promise(() => {}) });
    const log: [string, number, bigint | undefined][] = [];
    f.chain.send = (fn) => q.enqueue(async (nonce, gas) => { log.push([fn, nonce, gas]); return `0x${fn}` as Hex; }, 1_000_000n);
    const { b } = backend(f);
    await b.resume();
    selfShot(f);
    await b.fire([], false);
    void b.fire([], true).catch(() => {});
    for (let i = 0; i < 10; i++) await tick();
    expect(log.slice(0, 3)).toEqual([['fire', 7, undefined], ['resolve', 8, 1_000_000n], ['fire', 9, 1_000_000n]]);
  });

  it('a queued action that reverts refreshes state and reports the error', async () => {
    const f = fake();
    const { b, events } = backend(f);
    await b.resume();
    f.chain.wait = async (hash) => { if (hash === '0xfire') { f.raw.nonce = 9n; return { status: 'reverted', events: [] }; } return { status: 'success', events: [] }; };
    await expect(b.fire([], true)).rejects.toThrow('reverted');
    expect(events.at(-2)).toMatchObject({ type: 'state', view: { nonce: 9 } });
    expect(events.at(-1)).toMatchObject({ type: 'error', code: 'tx' });
  });

  it('prediction mismatch refreshes without corrupting state', async () => {
    const f = fake();
    const { b, events } = backend(f);
    await b.resume();
    const release = selfShot(f);
    await b.fire([], false);
    // The chain disagrees: Santa has a shot pending (say the rules port missed something).
    f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, turn: 0, remaining: 1, nonce: 7n }); return []; };
    f.pending({ turn: 1, pendingKind: 2, pendingActor: 1, santaMode: 1, pendingAtSanta: false, remaining: 2, nonce: 6n }, [H(0, 2)], [false]);
    release({});
    await b.settled();
    expect(events.filter((e) => e.type === 'reveal').at(-1)).toMatchObject({ shooter: 'santa', target: 'player', isRock: false });
    expect(events.at(-1)).toEqual({ type: 'state', view: toView(f.raw) });
  });
});

describe('ChainBackend: one emission per on-chain fact (seamless Sepolia)', () => {
  const facts = (events: GameEvent[], type: GameEvent['type']) => events.filter((e) => e.type === type);

  it('a reveal already shown is not shown again when the receipt wait fails and the player resumes', async () => {
    const f = fake();
    f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: true }, [H(0)], [false]); // plain at Santa: his turn next
    let fails = true;
    f.chain.wait = async () => {
      if (fails) { fails = false; throw new Error('fetch failed'); } // RPC hiccup while the resolve is in the mempool
      Object.assign(f.raw, { phase: 1, nonce: 6n });
      return { status: 'success', events: [{ eventName: 'Resolved', args: { nonce: 6n, kind: 2, actor: 0, targetIsSanta: true, isRock: false, damage: 0 } }] };
    };
    const { b, events } = backend(f);
    await expect(b.resume()).rejects.toThrow();
    await b.resume(); // the error toast's Resume: still pending at the same nonce
    expect(facts(events, 'reveal')).toHaveLength(1);
  });

  it('a prediction mismatch corrects with state only: the predicted reload is not replayed from the receipt', async () => {
    const f = fake({ remaining: 1, remainingRocks: 0 });
    const { b, events } = backend(f);
    await b.resume();
    f.onWait['0xfire'] = () => { f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: false }, [H(0), H(5)], [false, 42n]); return []; };
    let release!: () => void;
    f.onWait['0xresolve'] = () => new Promise((r) => { release = () => {
      Object.assign(f.raw, { phase: 1, round: 2, remaining: 9, remainingRocks: 9, nonce: 6n }); // differs from the guess
      r([{ eventName: 'Resolved', args: { nonce: 6n, kind: 2, actor: 0, targetIsSanta: false, isRock: false, damage: 0 } },
        { eventName: 'RoundLoaded', args: { round: 2, n: 9, r: 9, playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0] } }]);
    }; });
    await b.fire([], false);
    expect(facts(events, 'roundLoaded')).toHaveLength(1); // predicted at decrypt time
    release();
    await b.settled();
    expect(facts(events, 'roundLoaded')).toHaveLength(1);
    expect(facts(events, 'reveal')).toHaveLength(1);
    expect(events.at(-1)).toEqual({ type: 'state', view: toView(f.raw) });
  });

  it('resuming in the same session does not replay the goggles peek', async () => {
    const f = fake();
    const { b, events } = backend(f);
    await b.resume();
    await b.useGoggles([], 0);
    await b.resume();
    expect(facts(events, 'peek')).toHaveLength(1);
  });

  it('every fact carries a stable id: nonce step + per-type index', async () => {
    const f = fake();
    f.pending({ pendingKind: 2, pendingActor: 0, pendingAtSanta: true }, [H(0)], [true]);
    f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, nonce: 6n }); return []; };
    const { b, events } = backend(f);
    await b.resume();
    expect(events.find((e) => e.type === 'reveal')).toMatchObject({ id: 'r5:reveal:0' });
  });
});

describe('ChainBackend v2: one wait per exchange', () => {
  it('shows the player shot and Santa\'s whole reply at decrypt time; the receipt only confirms', async () => {
    const f = fake({ remaining: 4, remainingRocks: 3, santaBumps: 1, playerItems: [0, 0, 0, 0], santaItems: [2, 0, 0, 0] });
    const asked: boolean[] = [];
    f.chain.planReply = async (rock) => { asked.push(rock); return { acts: true, heals: 1, lullaby: false, mode: 1, aimPublic: true, atSanta: false, mitten: false, mittenConditional: false }; };
    const { b, events } = backend(f);
    await b.resume();
    events.length = 0;
    f.onWait['0xfire'] = () => { f.pending({ pendingKind: 4, pendingActor: 0, pendingAtSanta: true }, [H(0, 1), H(0, 2)], [true, false]); return []; };
    let release!: () => void;
    f.onWait['0xresolve'] = () => new Promise((r) => { release = () => {
      Object.assign(f.raw, { phase: 1, turn: 0, pendingKind: 0, nonce: 7n, remaining: 2, remainingRocks: 2, santaBumps: 1, santaItems: [0, 0, 0, 0] });
      r([{ eventName: 'Resolved', args: { nonce: 6n, kind: 2, actor: 0, targetIsSanta: true, isRock: true, damage: 1 } },
        { eventName: 'ItemUsed', args: { actor: 1, item: 2, slot: 0 } },
        { eventName: 'Resolved', args: { nonce: 7n, kind: 2, actor: 1, targetIsSanta: false, isRock: false, damage: 0 } }]);
    }; });
    await b.fire([], true); // unlocks before the resolve receipt
    const seq = () => events.map((e) => (e.type === 'reveal' ? `reveal:${e.shooter}` : e.type === 'state' ? `state:${e.view.phase}` : e.type));
    expect(seq()).toEqual(['waiting', 'state:PENDING_REVEAL', 'reveal:player', 'itemUsed', 'aim', 'reveal:santa', 'state:AWAIT_PLAYER']);
    expect(events.filter((e) => e.type === 'waiting')).toHaveLength(1);
    expect(asked.sort()).toEqual([false, true]);
    expect(events.find((e) => e.type === 'reveal' && e.shooter === 'santa')).toMatchObject({ target: 'player', isRock: false, id: 'r5:reveal:1', resolveTx: '0xresolve' });
    expect(events.at(-1)).toMatchObject({ view: { nonce: 7, turn: 'player', santaBumps: 1, remaining: 2, remainingRocks: 2 } });
    release();
    await b.settled();
    expect(seq().filter((t) => t.startsWith('reveal') || t === 'itemUsed')).toEqual(['reveal:player', 'itemUsed', 'reveal:santa']);
  });

  it('a further v1 Santa turn after the reply comes from the receipt, without replaying the reply', async () => {
    const f = fake({ remaining: 5, remainingRocks: 3, playerItems: [0, 0, 0, 0], santaItems: [5, 0, 0, 0] });
    const { b, events } = backend(f);
    await b.resume();
    events.length = 0;
    // Santa lulls the player inside the reply, so he moves again after it: v1 FIRE cycle (DEVIATIONS 15)
    f.onWait['0xfire'] = () => { f.pending({ pendingKind: 4, pendingActor: 0, pendingAtSanta: true }, [H(0, 1), H(0, 2)], [false, true]); return []; };
    f.onWait['0xresolve'] = () => {
      f.onWait['0xresolve'] = () => { Object.assign(f.raw, { phase: 1, turn: 0, nonce: 9n, playerAsleep: false }); return []; };
      f.pending({ turn: 1, pendingKind: 2, pendingActor: 1, santaMode: 1, pendingAtSanta: true, nonce: 7n, remaining: 3, playerAsleep: false }, [H(0, 3)], [false]);
      return [{ eventName: 'Resolved', args: { nonce: 6n, kind: 2, actor: 0, targetIsSanta: true, isRock: false, damage: 0 } },
        { eventName: 'ItemUsed', args: { actor: 1, item: 5, slot: 0 } }, { eventName: 'Asleep', args: { actor: 0 } },
        { eventName: 'Resolved', args: { nonce: 7n, kind: 2, actor: 1, targetIsSanta: false, isRock: true, damage: 1 } }];
    };
    await b.fire([], true);
    const facts = events.filter((e) => e.type === 'reveal' || e.type === 'itemUsed' || e.type === 'asleep').map((e) => e.type === 'reveal' ? `reveal:${e.shooter}` : e.type);
    expect(facts).toEqual(['reveal:player', 'itemUsed', 'asleep', 'reveal:santa', 'reveal:santa']);
    expect(events.filter((e) => e.type === 'waiting').map((e) => e.type === 'waiting' && e.kind)).toEqual(['fire', 'santa']);
  });
});
