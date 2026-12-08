import { describe, expect, it } from 'vitest';
import type { GameEvent, ItemId } from './types';
import {
  deriveRound, drawThreshold, drawIsRock, dealInto, santaDecide, interpretReveal, applyOutcome, replyPlan,
  newState, startGame, resolve, playerAction, toView, type Rng, type State,
} from './rules';

const G = 1, C = 2, CA = 3, D = 4, MB = 5, MI = 6;

describe('deriveRound (seed derivation, must match contract bit-for-bit)', () => {
  // Vectors computed independently with `cast keccak $(cast abi-encode "f(uint64,uint8)" seed round)` + python.
  // Cross-checked with K2: h(42,1) = 0xd9ae7388d2083c2e208c0dfdf9b10bc72bbfb00d63d88b3c7fd7c315bfc1cf40, N=2 R=1 [2,4] [2,2].
  it.each([
    [42n, 1, 2, 1, [2, 4], [2, 2]],
    [42n, 2, 2, 1, [3, 4], [3, 6]],
    [7n, 3, 7, 4, [4, 6], [6, 1]],
    [123456789n, 1, 4, 2, [5, 6], [2, 2]],
    [18446744073709551615n, 5, 2, 1, [6, 5], [6, 1]],
  ])('seed %s round %s -> N=%s R=%s', (seed, round, n, r, p, s) => {
    expect(deriveRound(seed, round)).toEqual({ n, r, playerDeal: p, santaDeal: s });
  });

  it('keeps N in [2,8] and R in [1,N-1] for many seeds', () => {
    for (let i = 0n; i < 300n; i++) {
      const { n, r } = deriveRound(i * 2654435761n, Number(i % 9n) + 1);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(8);
      expect(r).toBeGreaterThanOrEqual(1);
      expect(r).toBeLessThanOrEqual(n - 1);
    }
  });
});

describe('draw', () => {
  it('threshold is ceil(r*256/n)', () => {
    expect(drawThreshold(1, 2)).toBe(128);
    expect(drawThreshold(1, 3)).toBe(86);
    expect(drawThreshold(2, 3)).toBe(171);
    expect(drawThreshold(7, 8)).toBe(224);
  });
  it('r==n always rock, r==0 never', () => {
    for (let b = 0; b < 256; b++) {
      expect(drawIsRock(3, 3, b)).toBe(true);
      expect(drawIsRock(0, 3, b)).toBe(false);
    }
  });
  it('rock iff byte < threshold', () => {
    expect(drawIsRock(1, 2, 127)).toBe(true);
    expect(drawIsRock(1, 2, 128)).toBe(false);
  });
});

describe('dealInto', () => {
  it('fills first empty slots and discards overflow', () => {
    expect(dealInto([0, 3, 0, 0], [5, 6])).toEqual([5, 3, 6, 0]);
    expect(dealInto([1, 2, 3, 0], [5, 6])).toEqual([1, 2, 3, 5]);
    expect(dealInto([1, 2, 3, 4], [5, 6])).toEqual([1, 2, 3, 4]);
  });
});

describe('santaDecide (GDD §7.2 branch table, mirrors K5)', () => {
  const base = { r: 1, n: 3, santaBumps: 0, playerAsleep: false };
  const items = (...xs: number[]) => [...xs, 0, 0, 0, 0].slice(0, 4) as ItemId[];

  it('heals when bumped, repeating while useful', () => {
    const p = santaDecide({ ...base, santaBumps: 1, santaItems: items(C, C) });
    expect(p.uses).toEqual([{ item: C, slot: 0 }]);
  });
  it('does not heal at 0 bumps', () => {
    expect(santaDecide({ ...base, santaItems: items(C) }).uses).toEqual([]);
  });
  it('uses music box when player awake, not when asleep', () => {
    expect(santaDecide({ ...base, santaItems: items(MB) }).uses).toEqual([{ item: MB, slot: 0 }]);
    expect(santaDecide({ ...base, playerAsleep: true, santaItems: items(MB) }).uses).toEqual([]);
  });
  it('p==1 aims player with mitten', () => {
    const p = santaDecide({ ...base, r: 2, n: 2, santaItems: items(G, MI) });
    expect(p).toMatchObject({ action: 'fire', mode: 'BLIND', target: 'player', mitten: 'armed' });
    expect(p.uses).toEqual([{ item: MI, slot: 1 }]);
  });
  it('p==0 aims self', () => {
    expect(santaDecide({ ...base, r: 0, n: 2, santaItems: items(G, MI) }))
      .toMatchObject({ action: 'fire', mode: 'BLIND', target: 'santa', mitten: 'none', uses: [] });
  });
  it('PEEK: goggles, secret aim, conditional mitten', () => {
    const p = santaDecide({ ...base, santaItems: items(MI, G) });
    expect(p).toMatchObject({ action: 'fire', mode: 'PEEK', target: null, mitten: 'conditional', mittenSlot: 0 });
    expect(p.uses).toEqual([{ item: G, slot: 1 }]);
  });
  it('PEEK_CARROT: goggles + carrot, target player, public mitten', () => {
    const p = santaDecide({ ...base, santaItems: items(CA, G, MI) });
    expect(p).toMatchObject({ action: 'fire', mode: 'PEEK_CARROT', target: 'player', mitten: 'armed', carrotSlot: 0 });
    expect(p.uses).toEqual([{ item: G, slot: 1 }, { item: MI, slot: 2 }]);
  });
  it('hair dryer when 0.4<=p<=0.6 and no goggles', () => {
    expect(santaDecide({ ...base, r: 1, n: 2, santaItems: items(D) })).toMatchObject({ action: 'eject', uses: [{ item: D, slot: 0 }] });
    expect(santaDecide({ ...base, r: 2, n: 5, santaItems: items(D) }).action).toBe('eject');
    expect(santaDecide({ ...base, r: 1, n: 3, santaItems: items(D) }).action).toBe('fire');
  });
  it('blind p>0.5 aims player with mitten, p<0.5 aims self', () => {
    expect(santaDecide({ ...base, r: 2, n: 3, santaItems: items(MI) }))
      .toMatchObject({ mode: 'BLIND', target: 'player', mitten: 'armed' });
    expect(santaDecide({ ...base, r: 1, n: 3, santaItems: items(MI) }))
      .toMatchObject({ mode: 'BLIND', target: 'santa', mitten: 'none', uses: [] });
  });
  it('COIN at p==0.5 without goggles or dryer', () => {
    expect(santaDecide({ ...base, r: 2, n: 4, santaItems: items() }))
      .toMatchObject({ action: 'fire', mode: 'COIN', target: null });
  });
});

describe('interpretReveal', () => {
  const pend = (o: object) => ({ kind: 'fire', actor: 'santa', target: null, mode: 'NONE', mittenArmed: false,
    mittenConditional: false, flipped: false, carrotSlot: -1, mittenSlot: -1, withSeed: false, ...o }) as any;
  it('PEEK: rock -> aim player; plain -> aim self', () => {
    expect(interpretReveal(pend({ mode: 'PEEK' }), { isRock: true }).event).toMatchObject({ target: 'player', damage: 1 });
    expect(interpretReveal(pend({ mode: 'PEEK' }), { isRock: false }).event).toMatchObject({ target: 'santa', damage: 0 });
  });
  it('PEEK conditional mitten doubles only a rock', () => {
    expect(interpretReveal(pend({ mode: 'PEEK', mittenConditional: true }), { isRock: true }).event.damage).toBe(2);
  });
  it('PEEK_CARROT: original = !flip', () => {
    expect(interpretReveal(pend({ mode: 'PEEK_CARROT', target: 'player' }), { isRock: true, extra: true }).original).toBe(false);
    expect(interpretReveal(pend({ mode: 'PEEK_CARROT', target: 'player' }), { isRock: true, extra: false }).original).toBe(true);
  });
  it('COIN: coin true -> player', () => {
    expect(interpretReveal(pend({ mode: 'COIN' }), { isRock: false, extra: true }).event.target).toBe('player');
  });
  it('pool accounting uses original after player carrot', () => {
    const r = interpretReveal(pend({ actor: 'player', target: 'santa', flipped: true }), { isRock: true });
    expect(r.original).toBe(false);
  });
  it('eject: no target, no damage', () => {
    expect(interpretReveal(pend({ kind: 'eject', actor: 'player', mittenArmed: true }), { isRock: true }).event)
      .toMatchObject({ kind: 'eject', target: null, damage: 0 });
  });
});

/** Rng whose bytes come from a script (then 255 = plain), seeds fixed. */
function scripted(bytes: number[] = [], bools: boolean[] = [], seed = 42n): Rng {
  return { byte: () => bytes.shift() ?? 255, bool: () => bools.shift() ?? false, seed: () => seed };
}
function ready(over: Partial<State> = {}): State {
  const s = newState();
  startGame(s, scripted());
  resolve(s, s.pending!.secret!, scripted());
  return Object.assign(s, over);
}

describe('engine turn rules', () => {
  it('setup loads round 1 from seed, player turn', () => {
    const s = ready();
    expect(s).toMatchObject({ round: 1, remaining: 2, remainingRocks: 1, playerItems: [2, 4, 0, 0], santaItems: [2, 2, 0, 0], turn: 'player', phase: 'AWAIT_PLAYER' });
  });
  it('self plain grants extra turn', () => {
    const s = ready({ remaining: 3, remainingRocks: 1, santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([255]), { type: 'fire', atSanta: false }, []);
    resolve(s, s.pending!.secret!, scripted());
    expect(s).toMatchObject({ turn: 'player', phase: 'AWAIT_PLAYER', remaining: 2, remainingRocks: 1, playerBumps: 0 });
  });
  it('rock at santa adds a bump and santa acts', () => {
    const s = ready({ remaining: 3, remainingRocks: 2, santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([0]), { type: 'fire', atSanta: true }, []);
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(s.santaBumps).toBe(1);
    expect(s.turn).toBe('santa');
    expect(s.phase).toBe('PENDING_REVEAL');
    expect(ev.map((e) => e.type)).toContain('waiting');
  });
  it('mitten survives eject and is consumed by next fire', () => {
    const s = ready({ remaining: 4, remainingRocks: 2, playerItems: [6, 4, 0, 0], santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([255]), { type: 'dryer', slot: 1 }, [0]);
    resolve(s, s.pending!.secret!, scripted());
    expect(s.mittenArmed).toBe(true);
    playerAction(s, scripted([255]), { type: 'fire', atSanta: true }, []);
    expect(s.mittenArmed).toBe(false);
    const r = interpretReveal(s.pending!, s.pending!.secret!);
    expect(r.event.damage).toBe(0);
  });
  it('self rock with mitten at 3 bumps clamps to 4, game over, no santa turn', () => {
    const s = ready({ playerBumps: 3, remaining: 4, remainingRocks: 2, playerItems: [6, 0, 0, 0] });
    playerAction(s, scripted([0]), { type: 'fire', atSanta: false }, [0]);
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(s).toMatchObject({ playerBumps: 4, phase: 'OVER', pending: null });
    expect(ev).toContainEqual({ type: 'gameOver', playerWon: false });
    expect(ev.some((e) => e.type === 'waiting')).toBe(false);
  });
  it('music box makes santa skip; cannot use while santa asleep', () => {
    const s = ready({ remaining: 4, remainingRocks: 2, playerItems: [5, 5, 0, 0], santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([255]), { type: 'fire', atSanta: true }, [0]);
    expect(s.santaAsleep).toBe(true);
    resolve(s, s.pending!.secret!, scripted());
    expect(s).toMatchObject({ turn: 'player', santaAsleep: false, phase: 'AWAIT_PLAYER' });
    s.santaAsleep = true;
    expect(() => playerAction(s, scripted(), { type: 'fire', atSanta: true }, [1])).toThrow('ItemNotUsable');
  });
  it('empty slot reverts BadSlot; wrong turn reverts NotYourTurn', () => {
    const s = ready({ playerItems: [0, 0, 0, 0] });
    expect(() => playerAction(s, scripted(), { type: 'fire', atSanta: true }, [0])).toThrow('BadSlot');
    s.turn = 'santa';
    expect(() => playerAction(s, scripted(), { type: 'fire', atSanta: true }, [])).toThrow('NotYourTurn');
  });
  it('compress at 0 is consumed with no effect', () => {
    const s = ready({ remaining: 4, remainingRocks: 2, playerItems: [2, 0, 0, 0], santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([255]), { type: 'fire', atSanta: false }, [0]);
    expect(s.playerItems[0]).toBe(0);
    expect(s.playerBumps).toBe(0);
  });
  it('carrot after goggles: peek flips with the chambered snowball', () => {
    const s = ready({ remaining: 4, remainingRocks: 2, playerItems: [1, 3, 0, 0], santaItems: [0, 0, 0, 0] });
    const ev = playerAction(s, scripted([0]), { type: 'goggles', slot: 0 }, []);
    expect(ev).toContainEqual({ type: 'peek', isRock: true });
    playerAction(s, scripted(), { type: 'fire', atSanta: true }, [1]);
    const r = interpretReveal(s.pending!, s.pending!.secret!);
    expect(r).toMatchObject({ event: { isRock: false }, original: true });
  });
  it('last snowball reveal carries the seed and reloads', () => {
    const s = ready({ remaining: 1, remainingRocks: 1, santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([0], [], 7n), { type: 'fire', atSanta: true }, []);
    expect(s.pending!.withSeed).toBe(true);
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(s).toMatchObject({ round: 2, turn: 'player', phase: 'AWAIT_PLAYER', santaBumps: 1 });
    expect(ev.find((e) => e.type === 'roundLoaded')).toMatchObject({ round: 2, ...{ n: deriveRound(7n, 2).n } });
  });
  it('asleep santa skips and clears sleep; asleep player skipped by santa', () => {
    const s = ready({ remaining: 5, remainingRocks: 1, santaItems: [5, 0, 0, 0] });
    // player fires plain at santa -> santa (r=1,n=4, p<0.5) plays music box then self
    playerAction(s, scripted([255]), { type: 'fire', atSanta: true }, []);
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(s.playerAsleep).toBe(true);
    expect(ev).toContainEqual({ type: 'asleep', side: 'player' });
    expect(s.pending).toMatchObject({ actor: 'santa', target: 'santa' });
    // santa self rock -> turn passes to sleeping player -> skipped, santa acts again
    s.pending!.secret = { isRock: true };
    resolve(s, s.pending!.secret, scripted());
    expect(s).toMatchObject({ playerAsleep: false, turn: 'santa', phase: 'PENDING_REVEAL', santaBumps: 1 });
  });
});

describe('revision 1: view fields and certain outcomes', () => {
  it('view exposes pendingKind, mittenArmed, flipped and hides the chambered snowball', () => {
    const s = ready({ remaining: 4, remainingRocks: 2, playerItems: [6, 3, 0, 0] });
    playerAction(s, scripted([0]), { type: 'fire', atSanta: true }, [0, 1]);
    const v = toView(s);
    expect(v).toMatchObject({ pendingKind: 'FIRE', flipped: true, mittenArmed: false, phase: 'PENDING_REVEAL' });
    expect(Object.keys(v)).not.toContain('next');
    expect(Object.keys(v)).not.toContain('pending');
  });
  it('certain outcome (r==n, not last) resolves instantly: no waiting event', () => {
    const s = ready({ remaining: 3, remainingRocks: 3, santaItems: [0, 0, 0, 0] });
    const ev = playerAction(s, scripted(), { type: 'fire', atSanta: true }, []);
    expect(s.pending!.instant).toBe(true);
    expect(ev.some((e) => e.type === 'waiting')).toBe(false);
  });
  it('certain last snowball still waits for the seed reveal', () => {
    const s = ready({ remaining: 1, remainingRocks: 1 });
    const ev = playerAction(s, scripted(), { type: 'fire', atSanta: true }, []);
    expect(s.pending!.instant).toBe(false);
    expect(ev).toContainEqual({ type: 'waiting', kind: 'fire', secretAim: false });
  });
  it('santa certain shot is instant too', () => {
    const s = ready({ remaining: 4, remainingRocks: 0, santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted(), { type: 'fire', atSanta: true }, []);
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(s.pending).toMatchObject({ actor: 'santa', instant: true });
    expect(ev.some((e) => e.type === 'waiting')).toBe(false);
  });
});

describe('contract DEVIATIONS.md parity', () => {
  it('startGame bumps the nonce (monotonic across resets)', () => {
    const s = ready();
    const n = s.nonce;
    startGame(s, scripted());
    expect(s.nonce).toBe(n + 1);
  });
  it('a second mitten while one is armed reverts ItemNotUsable', () => {
    const s = ready({ remaining: 4, remainingRocks: 2, playerItems: [6, 6, 4, 0] });
    expect(() => playerAction(s, scripted(), { type: 'fire', atSanta: true }, [0, 1])).toThrow('ItemNotUsable');
    playerAction(s, scripted([255]), { type: 'dryer', slot: 2 }, [0]);
    resolve(s, s.pending!.secret!, scripted());
    expect(() => playerAction(s, scripted(), { type: 'fire', atSanta: true }, [1])).toThrow('ItemNotUsable');
  });
  it('goggles on a known snowball revert ItemNotUsable', () => {
    const s = ready({ remaining: 3, remainingRocks: 3, playerItems: [1, 0, 0, 0] });
    expect(() => playerAction(s, scripted(), { type: 'goggles', slot: 0 }, [])).toThrow('ItemNotUsable');
  });
  it("santa's conditional mitten is used just before his shot, only when it is consumed (v2 reply order)", () => {
    const s = ready({ remaining: 4, remainingRocks: 2, santaItems: [1, 6, 0, 0] });
    playerAction(s, scripted([255, 0]), { type: 'fire', atSanta: true }, []); // player plain, santa's K = rock
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(ev.filter((e) => e.type === 'itemUsed')).toEqual([
      { type: 'itemUsed', side: 'santa', item: 1, slot: 0 }, { type: 'itemUsed', side: 'santa', item: 6, slot: 1 }]);
    expect(ev.find((e) => e.type === 'reveal')).toMatchObject({ shooter: 'santa', target: 'player', isRock: true, damage: 2 });
  });
});

describe('v2 exchange: Santa replies inside the player reveal (DEVIATIONS 13-18)', () => {
  const types = (ev: GameEvent[]) => ev.map((e) => (e.type === 'reveal' ? `reveal:${e.shooter}` : e.type === 'itemUsed' ? `item:${e.item}` : e.type));

  it('opens one EXCHANGE reveal; resolve plays the shot, then the reply in contract order, then the player moves', () => {
    const s = ready({ remaining: 6, remainingRocks: 3, santaBumps: 1, santaItems: [2, 5, 1, 6], playerItems: [0, 0, 0, 0] });
    const n0 = s.nonce;
    playerAction(s, scripted([255, 255]), { type: 'fire', atSanta: true }, []);
    expect(s.pending).toMatchObject({ kind: 'exchange', actor: 'player', withSeed: false });
    expect(toView(s).pendingKind).toBe('FIRE');
    const p = s.pending!;
    const ev = [interpretReveal(p, p.secret!).event, ...resolve(s, p.secret!, scripted())];
    // compress, music box (+ asleep), goggles, PEEK = secret aim (no mitten: K plain), shot; the asleep player is skipped
    expect(types(ev).slice(0, 7)).toEqual(['reveal:player', 'item:2', 'item:5', 'asleep', 'item:1', 'waiting', 'reveal:santa']);
    expect(s.nonce).toBe(n0 + 2); // one applied outcome per shot
  });

  it('Santa never uses the Hair Dryer in a reply', () => {
    const s = ready({ remaining: 6, remainingRocks: 3, santaItems: [4, 0, 0, 0] });
    playerAction(s, scripted([255]), { type: 'fire', atSanta: true }, []); // plain: branch n=5 r=3, p = 0.6
    const ev = applyOutcome(s, s.pending!.secret!);
    expect(ev.some((e) => e.type === 'itemUsed')).toBe(false);
    expect(ev.find((e) => e.type === 'reveal')).toMatchObject({ shooter: 'santa' });
  });

  it('asleep Santa cannot reply: plain FIRE reveal', () => {
    const s = ready({ remaining: 6, remainingRocks: 3, santaAsleep: true });
    playerAction(s, scripted([255]), { type: 'fire', atSanta: true }, []);
    expect(s.pending!.kind).toBe('fire');
  });

  it('a plain self-shot keeps the turn: no reply even inside an exchange', () => {
    const s = ready({ remaining: 6, remainingRocks: 3, santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([255]), { type: 'fire', atSanta: false }, []);
    expect(s.pending!.kind).toBe('exchange'); // the rock branch replies
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(ev).toEqual([]);
    expect(s).toMatchObject({ turn: 'player', phase: 'AWAIT_PLAYER', remaining: 5 });
  });

  it('the seed rides along when Santa fires the last snowball, and the round reloads after his shot', () => {
    const s = ready({ remaining: 2, remainingRocks: 1, santaItems: [0, 0, 0, 0] });
    playerAction(s, scripted([255], [], 9n), { type: 'fire', atSanta: true }, []);
    expect(s.pending).toMatchObject({ kind: 'exchange', withSeed: true });
    const ev = resolve(s, s.pending!.secret!, scripted());
    expect(types(ev)).toEqual(['aim', 'reveal:santa', 'roundLoaded']);
    expect(s).toMatchObject({ round: 2, turn: 'player', phase: 'AWAIT_PLAYER' });
  });

  it('replyPlan matches the contract _plan cases', () => {
    const t = { santaBumps: 0, playerAsleep: false };
    expect(replyPlan({ ...t, r: 3, n: 3, santaItems: [6, 0, 0, 0] })).toMatchObject({ mode: 'BLIND', atSanta: false, mitten: true });
    expect(replyPlan({ ...t, r: 0, n: 3, santaItems: [6, 0, 0, 0] })).toMatchObject({ mode: 'BLIND', atSanta: true, mitten: false });
    expect(replyPlan({ ...t, r: 1, n: 3, santaItems: [1, 3, 6, 0] })).toMatchObject({ mode: 'PEEK_CARROT', aimPublic: true, mitten: true });
    expect(replyPlan({ ...t, r: 1, n: 3, santaItems: [1, 6, 0, 0] })).toMatchObject({ mode: 'PEEK', aimPublic: false, mittenConditional: true });
    expect(replyPlan({ ...t, r: 2, n: 4, santaItems: [4, 0, 0, 0] })).toMatchObject({ mode: 'COIN', aimPublic: false });
    expect(replyPlan({ santaBumps: 2, playerAsleep: true, r: 1, n: 3, santaItems: [2, 2, 2, 5] })).toMatchObject({ heals: 2, lullaby: false, atSanta: true });
  });
});
