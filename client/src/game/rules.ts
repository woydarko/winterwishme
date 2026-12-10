// TS port of WinterWishMe.sol game rules (plan Global Constraints, GDD §5-§7, §9).
// Used by MockBackend as the "contract", and by ChainBackend to interpret reveals.
import { encodeAbiParameters, keccak256 } from 'viem';
import type { GameEvent, GameView, ItemId, Side } from './types';

export const MAX_BUMPS = 4;
export const NONE = 0, GOGGLES = 1, COMPRESS = 2, CARROT = 3, HAIR_DRYER = 4, MUSIC_BOX = 5, MITTEN = 6;
const INSTANT: number[] = [COMPRESS, CARROT, MUSIC_BOX, MITTEN];

export type SantaMode = 'NONE' | 'BLIND' | 'COIN' | 'PEEK' | 'PEEK_CARROT';
/**
 * Clear values of a reveal batch. isRock = first bool; extra = coin (COIN) or flip (PEEK_CARROT).
 * EXCHANGE (v2) [playerShell, santaShell, aux?, seed?]: isRock = the player's shot, santa = Santa's reply shot as
 * fired, extra = aux. plan = Santa's reply for the revealed branch when the chain told us (planReply view).
 */
export interface Clear { isRock: boolean; extra?: boolean; seed?: bigint; santa?: boolean; plan?: ReplyPlan }
/** Santa's public reply to the player's exchange shot (contract ReplyPlan / _plan, DEVIATIONS 13-17). */
export interface ReplyPlan {
  acts: boolean; heals: number; lullaby: boolean; mode: SantaMode; aimPublic: boolean; atSanta: boolean;
  mitten: boolean; mittenConditional: boolean;
}
export interface Pending {
  kind: 'setup' | 'fire' | 'eject' | 'exchange'; // exchange: the player's fire + Santa's reply in one reveal
  actor: Side;
  target: Side | null; // null = secret aim (PEEK/COIN) or eject
  mode: SantaMode;
  mittenArmed: boolean;
  mittenConditional: boolean;
  flipped: boolean; // public carrot flips applied to the chambered snowball
  carrotSlot: number;
  mittenSlot: number;
  withSeed: boolean;
  instant: boolean; // certain outcome and not the last snowball: resolves in the same tx (Revision 1 §4)
  secret?: Clear; // mock only: stands in for the ciphertexts
}
export interface State extends Omit<GameView, 'pendingKind'> {
  next: boolean | null; // chambered snowball (the "ciphertext" in the mock)
  pending: Pending | null;
}
export interface Rng { byte(): number; bool(): boolean; seed(): bigint }
type Reveal = Extract<GameEvent, { type: 'reveal' }>;

function fail(name: string): never {
  const e = new Error(name);
  e.name = name;
  throw e;
}
const opp = (s: Side): Side => (s === 'player' ? 'santa' : 'player');

export function deriveRound(seed: bigint, round: number) {
  const h = BigInt(keccak256(encodeAbiParameters([{ type: 'uint64' }, { type: 'uint8' }], [seed, round])));
  const n = 2 + Number(h % 5n); // 2..6, as the contract
  const r = 1 + Number((h >> 8n) % BigInt(n - 1));
  const deal = (bit: bigint) => [0n, 1n].map((i) => Number((h >> (bit + 8n * i)) % 6n) + 1) as ItemId[];
  return { n, r, playerDeal: deal(16n), santaDeal: deal(32n) };
}

export const drawThreshold = (r: number, n: number) => Math.ceil((r * 256) / n);
export const drawIsRock = (r: number, n: number, byte: number) =>
  r === n ? true : r === 0 ? false : byte < drawThreshold(r, n);

export function dealInto(items: ItemId[], deal: ItemId[]): ItemId[] {
  const out = [...items];
  for (const it of deal) {
    const i = out.indexOf(0);
    if (i >= 0) out[i] = it;
  }
  return out;
}

export interface SantaInput { r: number; n: number; santaBumps: number; santaItems: ItemId[]; playerAsleep: boolean }
export interface SantaPlan {
  uses: { item: ItemId; slot: number }[]; // public consumes, in order
  action: 'fire' | 'eject';
  mode: SantaMode;
  target: Side | null;
  mitten: 'none' | 'armed' | 'conditional';
  mittenSlot: number;
  carrotSlot: number;
}

/** GDD §7.2. p = r/n compared with integer math. */
export function santaDecide({ r, n, santaBumps, santaItems, playerAsleep }: SantaInput): SantaPlan {
  const items = [...santaItems];
  const uses: SantaPlan['uses'] = [];
  const take = (item: ItemId) => {
    const i = items.indexOf(item);
    if (i >= 0) items[i] = 0;
    return i;
  };
  const use = (item: ItemId) => {
    const i = take(item);
    if (i >= 0) uses.push({ item, slot: i });
    return i;
  };
  for (let b = santaBumps; b > 0 && use(COMPRESS) >= 0; b--);
  if (!playerAsleep) use(MUSIC_BOX);
  const base = { uses, action: 'fire' as const, carrotSlot: -1 };
  const none = { mitten: 'none' as const, mittenSlot: -1 };
  const armed = () => {
    const i = use(MITTEN);
    return i >= 0 ? { mitten: 'armed' as const, mittenSlot: i } : none;
  };
  if (r === n) return { ...base, mode: 'BLIND', target: 'player', ...armed() };
  if (r === 0) return { ...base, mode: 'BLIND', target: 'santa', ...none };
  if (use(GOGGLES) >= 0) {
    const c = take(CARROT);
    if (c >= 0) return { ...base, mode: 'PEEK_CARROT', target: 'player', carrotSlot: c, ...armed() };
    const m = take(MITTEN);
    return { ...base, mode: 'PEEK', target: null, mitten: m >= 0 ? 'conditional' : 'none', mittenSlot: m };
  }
  if (5 * r >= 2 * n && 5 * r <= 3 * n && use(HAIR_DRYER) >= 0)
    return { ...base, action: 'eject', mode: 'BLIND', target: null, ...none };
  if (2 * r > n) return { ...base, mode: 'BLIND', target: 'player', ...armed() };
  if (2 * r < n) return { ...base, mode: 'BLIND', target: 'santa', ...none };
  return { ...base, mode: 'COIN', target: null, ...none };
}

/** Turns a fire/eject reveal into the public outcome. `original` is the pool value (before any Carrot). */
export function interpretReveal(p: Pending, clear: Clear): { event: Reveal; original: boolean } {
  const { isRock } = clear;
  if (p.kind === 'eject')
    return { event: { type: 'reveal', kind: 'eject', shooter: p.actor, target: null, isRock, damage: 0 }, original: isRock !== p.flipped };
  const target: Side = p.mode === 'PEEK' ? (isRock ? 'player' : 'santa')
    : p.mode === 'COIN' ? (clear.extra ? 'player' : 'santa') : p.target!;
  const damage = isRock ? (p.mittenArmed || p.mittenConditional ? 2 : 1) : 0;
  const original = p.mode === 'PEEK_CARROT' ? !clear.extra : isRock !== p.flipped;
  return { event: { type: 'reveal', kind: 'fire', shooter: p.actor, target, isRock, damage }, original };
}

export function newState(): State {
  return {
    playerBumps: 0, santaBumps: 0, remaining: 0, remainingRocks: 0, round: 0,
    playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0], playerAsleep: false, santaAsleep: false,
    turn: 'player', phase: 'IDLE', nonce: 0, next: null, flipped: false, mittenArmed: false, pending: null,
  };
}

export function toView(s: State): GameView {
  const { next: _n, pending: p, ...view } = s;
  const pendingKind = !p ? 'NONE' : p.kind === 'exchange' ? 'FIRE' : (p.kind.toUpperCase() as GameView['pendingKind']);
  return { ...view, pendingKind, playerItems: [...s.playerItems], santaItems: [...s.santaItems] };
}

function pending(o: Partial<Pending> & Pick<Pending, 'kind' | 'actor'>): Pending {
  return { target: null, mode: 'NONE', mittenArmed: false, mittenConditional: false, flipped: false,
    carrotSlot: -1, mittenSlot: -1, withSeed: false, instant: false, ...o };
}

function draw(s: State, rng: Rng) {
  if (s.next === null) s.next = drawIsRock(s.remainingRocks, s.remaining, rng.byte());
  return s.next;
}
const seedIfLast = (s: State, rng: Rng) => (s.remaining === 1 ? rng.seed() : undefined);
const certain = (s: State) => s.remainingRocks === 0 || s.remainingRocks === s.remaining;
/** Shot fields shared by player and Santa: the seed rides with the last snowball; certain shots skip the reveal. */
function shot(s: State, rng: Rng) {
  const seed = seedIfLast(s, rng);
  return { seed, withSeed: seed !== undefined, instant: certain(s) && seed === undefined };
}

export function startGame(s: State, rng: Rng): GameEvent[] {
  Object.assign(s, newState(), {
    nonce: s.nonce + 1, phase: 'PENDING_REVEAL', // monotonic across resets (contract DEVIATIONS 2)
    pending: pending({ kind: 'setup', actor: 'player', withSeed: true, secret: { isRock: false, seed: rng.seed() } }),
  });
  return [{ type: 'waiting', kind: 'setup', secretAim: false }];
}

function loadRound(s: State, seed: bigint, round: number): GameEvent {
  const d = deriveRound(seed, round);
  Object.assign(s, {
    round, remaining: d.n, remainingRocks: d.r, playerAsleep: false, santaAsleep: false, turn: 'player',
    playerItems: dealInto(s.playerItems, d.playerDeal), santaItems: dealInto(s.santaItems, d.santaDeal),
  });
  return { type: 'roundLoaded', round, n: d.n, r: d.r, playerItems: [...s.playerItems], santaItems: [...s.santaItems] };
}

/** Sleep override: an asleep opponent skips this turn (sleep clears) and the shooter acts again. */
function passTurn(s: State, from: Side) {
  const other = opp(from);
  const key = other === 'player' ? 'playerAsleep' : 'santaAsleep';
  if (s[key]) { s[key] = false; s.turn = from; } else s.turn = other;
}

export type PlayerAction = { type: 'fire'; atSanta: boolean } | { type: 'goggles'; slot: number } | { type: 'dryer'; slot: number };

/** fire / useGoggles / useHairDryer. Atomic like a tx: throws (reverts) without mutating `s`. */
export function playerAction(s: State, rng: Rng, action: PlayerAction, queued: number[]): GameEvent[] {
  if (s.phase !== 'AWAIT_PLAYER') fail('WrongPhase');
  if (s.turn !== 'player') fail('NotYourTurn');
  const d: State = structuredClone(s);
  const ev: GameEvent[] = [];
  const consume = (slot: number, allowed: number[]) => {
    const item = d.playerItems[slot];
    if (!(slot >= 0 && slot < 4) || !item) fail('BadSlot');
    if (!allowed.includes(item)) fail('ItemNotUsable');
    d.playerItems[slot] = 0;
    ev.push({ type: 'itemUsed', side: 'player', item, slot });
    return item;
  };
  for (const slot of queued) {
    const item = consume(slot, INSTANT);
    if (item === COMPRESS) d.playerBumps = Math.max(0, d.playerBumps - 1);
    else if (item === CARROT) { d.next = !draw(d, rng); d.flipped = !d.flipped; }
    else if (item === MITTEN) {
      if (d.mittenArmed) fail('ItemNotUsable'); // no stacking (DEVIATIONS 5)
      d.mittenArmed = true;
    } else if (item === MUSIC_BOX) {
      if (d.santaAsleep) fail('ItemNotUsable');
      d.santaAsleep = true;
      ev.push({ type: 'asleep', side: 'santa' });
    }
  }
  if (action.type === 'goggles') {
    if (certain(d)) fail('ItemNotUsable'); // nothing secret to see (DEVIATIONS 6)
    consume(action.slot, [GOGGLES]);
    ev.push({ type: 'peek', isRock: draw(d, rng) });
  } else if (action.type === 'dryer') {
    consume(action.slot, [HAIR_DRYER]);
    const isRock = draw(d, rng), { seed, withSeed, instant } = shot(d, rng);
    d.pending = pending({ kind: 'eject', actor: 'player', flipped: d.flipped, withSeed, instant, secret: { isRock, seed } });
    if (!instant) ev.push({ type: 'waiting', kind: 'eject', secretAim: false });
  } else {
    const isRock = draw(d, rng), { seed, withSeed, instant } = shot(d, rng);
    const target: Side = action.atSanta ? 'santa' : 'player';
    const fire = pending({ kind: 'fire', actor: 'player', target, mittenArmed: d.mittenArmed, flipped: d.flipped, withSeed, instant, secret: { isRock, seed } });
    d.pending = (!certain(d) && openExchange(d, fire, rng)) || fire;
    d.mittenArmed = false;
    if (!instant) ev.push({ type: 'waiting', kind: 'fire', secretAim: false });
  }
  if (d.pending) d.phase = 'PENDING_REVEAL';
  Object.assign(s, d);
  return ev;
}

function santaAct(s: State, rng: Rng): GameEvent[] {
  const plan = santaDecide({ r: s.remainingRocks, n: s.remaining, santaBumps: s.santaBumps, santaItems: s.santaItems, playerAsleep: s.playerAsleep });
  const ev: GameEvent[] = [];
  for (const { item, slot } of plan.uses) {
    s.santaItems[slot] = 0;
    ev.push({ type: 'itemUsed', side: 'santa', item, slot });
    if (item === COMPRESS) s.santaBumps = Math.max(0, s.santaBumps - 1);
    else if (item === MITTEN) s.mittenArmed = true;
    else if (item === MUSIC_BOX) { s.playerAsleep = true; ev.push({ type: 'asleep', side: 'player' }); }
  }
  const k = draw(s, rng), { seed, withSeed, instant } = shot(s, rng);
  if (plan.action === 'eject') {
    s.pending = pending({ kind: 'eject', actor: 'santa', mode: 'BLIND', withSeed, instant, secret: { isRock: k, seed } });
    if (!instant) ev.push({ type: 'waiting', kind: 'eject', secretAim: false });
    return ev;
  }
  const secret: Clear = plan.mode === 'COIN' ? { isRock: k, extra: rng.bool(), seed }
    : plan.mode === 'PEEK_CARROT' ? { isRock: true, extra: !k, seed } : { isRock: k, seed };
  if (plan.mode === 'PEEK_CARROT') s.next = true;
  s.pending = pending({ kind: 'fire', actor: 'santa', target: plan.target, mode: plan.mode, mittenArmed: s.mittenArmed,
    mittenConditional: plan.mitten === 'conditional', carrotSlot: plan.carrotSlot, mittenSlot: plan.mittenSlot, withSeed, instant, secret });
  s.mittenArmed = false;
  if (plan.target) ev.push({ type: 'aim', side: 'santa', target: plan.target });
  if (!instant) ev.push({ type: 'waiting', kind: 'santa', secretAim: plan.target === null });
  return ev;
}

/** Pool, damage, KO and turn for one revealed shot/ejection (contract _applyShot). True when the match ended. */
function applyShot(s: State, r: Reveal, original: boolean, ev: GameEvent[]): boolean {
  s.remaining--;
  if (original) s.remainingRocks--;
  s.next = null;
  s.flipped = false;
  if (r.target && r.damage) {
    const key = r.target === 'player' ? 'playerBumps' : 'santaBumps';
    s[key] = Math.min(MAX_BUMPS, s[key] + r.damage);
    if (s[key] >= MAX_BUMPS) {
      s.phase = 'OVER';
      ev.push({ type: 'gameOver', playerWon: r.target === 'santa' });
      return true;
    }
  }
  if (r.kind === 'fire') {
    if (r.target === r.shooter && !r.isRock) s.turn = r.shooter;
    else passTurn(s, r.shooter);
  }
  return false;
}

/** Public table after the player's pending exchange shot in one branch; acts = the turn reaches an awake Santa (contract _branch). */
function branch(s: State, p: Pending, rock: boolean) {
  const damage = rock ? (p.mittenArmed ? 2 : 1) : 0;
  const atSanta = p.target === 'santa';
  const t = {
    n: s.remaining - 1, r: s.remainingRocks - (rock !== p.flipped ? 1 : 0),
    playerBumps: s.playerBumps + (atSanta ? 0 : damage), santaBumps: s.santaBumps + (atSanta ? damage : 0),
    playerAsleep: s.playerAsleep, santaItems: s.santaItems,
  };
  return { t, acts: t.playerBumps < MAX_BUMPS && t.santaBumps < MAX_BUMPS && !s.santaAsleep && (atSanta || rock) };
}

/** Santa's reply decisions, GDD §7.2 without the Hair Dryer (contract _plan, DEVIATIONS 15). */
export function replyPlan(t: { santaBumps: number; r: number; n: number; playerAsleep: boolean; santaItems: ItemId[] }): ReplyPlan {
  const has = (item: number) => t.santaItems.includes(item as ItemId);
  const compresses = t.santaItems.filter((i) => i === COMPRESS).length;
  const p: ReplyPlan = { acts: true, heals: Math.min(compresses, t.santaBumps), lullaby: !t.playerAsleep && has(MUSIC_BOX),
    mode: 'BLIND', aimPublic: true, atSanta: false, mitten: false, mittenConditional: false };
  if (t.r === 0 || t.r === t.n) { p.atSanta = t.r === 0; p.mitten = has(MITTEN) && t.r !== 0; }
  else if (has(GOGGLES)) {
    if (has(CARROT)) { p.mode = 'PEEK_CARROT'; p.mitten = has(MITTEN); }
    else { p.mode = 'PEEK'; p.aimPublic = false; p.mittenConditional = has(MITTEN); }
  } else if (2 * t.r > t.n) p.mitten = has(MITTEN);
  else if (2 * t.r < t.n) p.atSanta = true;
  else { p.mode = 'COIN'; p.aimPublic = false; }
  return p;
}

/**
 * fire with a hidden snowball: if Santa would reply in either branch, one EXCHANGE reveal carries the player's shot and
 * Santa's reply (DEVIATIONS 13-14). Mock secrets: Santa's snowball K is drawn from the revealed branch's pool.
 */
function openExchange(d: State, fire: Pending, rng: Rng): Pending | null {
  const rock = branch(d, fire, true), snow = branch(d, fire, false);
  if (!rock.acts && !snow.acts) return null; // DEVIATIONS 18: plain FIRE
  const isRock = fire.secret!.isRock;
  const b = isRock ? rock : snow;
  const secret: Clear = { isRock, seed: d.remaining === 2 ? rng.seed() : undefined };
  if (b.acts) {
    const plan = replyPlan(b.t), k = drawIsRock(b.t.r, b.t.n, rng.byte());
    secret.santa = plan.mode === 'PEEK_CARROT' ? true : k;
    secret.extra = plan.mode === 'COIN' ? rng.bool() : plan.mode === 'PEEK_CARROT' ? !k : undefined;
  }
  return { ...fire, kind: 'exchange', withSeed: secret.seed !== undefined, secret };
}

/** Santa's reply inside the exchange resolve: items, aim, shot (contract _santaReply). True when the match ended. */
function santaReply(s: State, clear: Clear, ev: GameEvent[]): boolean {
  const plan = clear.plan ?? replyPlan({ ...s, r: s.remainingRocks, n: s.remaining });
  if (!plan.acts) return false;
  const use = (item: ItemId) => {
    const slot = s.santaItems.indexOf(item);
    if (slot < 0) return false;
    s.santaItems[slot] = 0;
    ev.push({ type: 'itemUsed', side: 'santa', item, slot });
    return true;
  };
  const mitten = () => { if (!s.mittenArmed && use(MITTEN)) s.mittenArmed = true; };
  for (let i = 0; i < plan.heals; i++) if (use(COMPRESS)) s.santaBumps = Math.max(0, s.santaBumps - 1);
  if (plan.lullaby && use(MUSIC_BOX)) { s.playerAsleep = true; ev.push({ type: 'asleep', side: 'player' }); }
  if (plan.mode === 'PEEK' || plan.mode === 'PEEK_CARROT') use(GOGGLES);
  if (plan.mitten) mitten();
  const fired = !!clear.santa;
  let atSanta = plan.atSanta, flipped = false;
  if (plan.mode === 'PEEK') { atSanta = !fired; if (plan.mittenConditional && fired) mitten(); }
  else if (plan.mode === 'COIN') atSanta = !clear.extra;
  else if (plan.mode === 'PEEK_CARROT') { flipped = !!clear.extra; if (flipped) use(CARROT); }
  const target: Side = atSanta ? 'santa' : 'player';
  // The aim is known once the batch is revealed (PEEK / COIN were secret only while it was encrypted): the cannon
  // turns straight to it, so the exchange plays with no suspense loop between the two shots.
  ev.push({ type: 'aim', side: 'santa', target });
  s.nonce++;
  const r: Reveal = { type: 'reveal', kind: 'fire', shooter: 'santa', target, isRock: fired, damage: fired ? (s.mittenArmed ? 2 : 1) : 0 };
  s.mittenArmed = false;
  ev.push(r);
  return applyShot(s, r, fired !== flipped, ev);
}

/**
 * Applies the pending reveal up to (not including) a further Santa turn: pool, damage, KO, turn, Santa's exchange
 * reply, reload. Returns the events after the (first) reveal, which interpretReveal gives. Leaves `s.phase` OVER on KO.
 */
export function applyOutcome(s: State, clear: Clear): GameEvent[] {
  const p = s.pending;
  if (!p) fail('NoPendingReveal');
  s.pending = null;
  s.nonce++;
  const ev: GameEvent[] = [];
  if (p.kind === 'setup') ev.push(loadRound(s, clear.seed!, 1));
  else {
    const { event: r, original } = interpretReveal(p, clear);
    // Santa's conditional items are consumed (and announced) only now (DEVIATIONS 9).
    if (p.mode === 'PEEK_CARROT' && clear.extra) {
      s.santaItems[p.carrotSlot] = 0;
      ev.push({ type: 'itemUsed', side: 'santa', item: CARROT, slot: p.carrotSlot });
    }
    if (p.mittenConditional && r.isRock) {
      s.santaItems[p.mittenSlot] = 0;
      ev.push({ type: 'itemUsed', side: 'santa', item: MITTEN, slot: p.mittenSlot });
    }
    if (applyShot(s, r, original, ev)) return ev;
    if (p.kind === 'exchange' && s.turn === 'santa' && santaReply(s, clear, ev)) return ev;
    if (s.remaining === 0) ev.push(loadRound(s, clear.seed!, s.round + 1));
  }
  return ev;
}

/** resolve(): applies the pending reveal, advances turn/round/KO, runs Santa's action-set. Returns events after the reveal. */
export function resolve(s: State, clear: Clear, rng: Rng): GameEvent[] {
  const ev = applyOutcome(s, clear);
  if (s.phase === 'OVER') return ev;
  if (s.turn === 'santa') ev.push(...santaAct(s, rng));
  s.phase = s.pending ? 'PENDING_REVEAL' : 'AWAIT_PLAYER';
  return ev;
}
