// GameBackend on Sepolia. Flow per action: send tx -> receipt -> read pending handles -> public decrypt
// -> show the reveal -> send resolve (anyone may; we do it with the burner) -> receipt -> refresh -> repeat
// while a reveal is pending (Santa's turn rides the resolve tx). Talks to the chain through small ports
// so it is testable without a node; see sepolia.ts for the viem/@zama-fhe/sdk wiring.
import type { Hex } from 'viem';
import type { GameBackend, GameEvent, GameView, ItemId, Side } from '../game/types';
import { applyOutcome, CARROT, interpretReveal, MITTEN, toView as stateView, type Clear, type Pending, type ReplyPlan, type SantaMode, type State } from '../game/rules';

export interface RawGame {
  playerBumps: number; santaBumps: number; remaining: number; remainingRocks: number; round: number;
  playerItems: readonly number[]; santaItems: readonly number[];
  playerAsleep: boolean; santaAsleep: boolean; mittenArmed: boolean; flippedPublic: boolean;
  nextKnown: boolean; nextKnownIsRock: boolean;
  turn: number; phase: number; pendingKind: number; pendingActor: number; santaMode: number; pendingAtSanta: boolean;
  nonce: bigint;
}
export interface ChainEvent { eventName: string; args: Record<string, any> }
/** Contract ReplyPlan as read (mode = SantaMode enum index). */
export type RawPlan = Omit<ReplyPlan, 'mode' | 'heals'> & { mode: number; heals: number };
export type WriteFn = 'startGame' | 'useGoggles' | 'useHairDryer' | 'fire' | 'resolve';
export interface ChainPort {
  getGame(): Promise<RawGame>;
  getPendingHandles(): Promise<readonly Hex[]>;
  getNextHandle(): Promise<Hex>;
  send(fn: WriteFn, args: readonly unknown[]): Promise<Hex>;
  wait(hash: Hex): Promise<{ status: 'success' | 'reverted'; events: ChainEvent[] }>;
  /** v2: Santa's public reply to the pending EXCHANGE shot, per revealed outcome (planReply view). */
  planReply?(playerShotRock: boolean): Promise<RawPlan>;
}
export interface FhePort {
  /** Clear values in handle order, plus what resolve() needs. */
  decryptPublic(handles: readonly Hex[]): Promise<{ clear: unknown[]; abi: Hex; proof: Hex }>;
  decryptUser(handle: Hex): Promise<boolean>;
}
type KV = Pick<Storage, 'getItem' | 'setItem'>;

const SIDE: Side[] = ['player', 'santa'];
const PHASE = ['IDLE', 'AWAIT_PLAYER', 'PENDING_REVEAL', 'OVER'] as const;
const KIND = ['NONE', 'SETUP', 'FIRE', 'EJECT', 'FIRE'] as const; // EXCHANGE (v2) is the player's fire
const MODE: SantaMode[] = ['NONE', 'BLIND', 'COIN', 'PEEK', 'PEEK_CARROT'];
const PENDING = 2, SETUP = 1, EJECT = 3, EXCHANGE = 4;
const ZERO = /^0x0*$/;

export function toView(r: RawGame): GameView {
  return {
    playerBumps: r.playerBumps, santaBumps: r.santaBumps, remaining: r.remaining, remainingRocks: r.remainingRocks, round: r.round,
    playerItems: r.playerItems.map(Number) as ItemId[], santaItems: r.santaItems.map(Number) as ItemId[],
    playerAsleep: r.playerAsleep, santaAsleep: r.santaAsleep, turn: SIDE[r.turn], phase: PHASE[r.phase], nonce: Number(r.nonce),
    mittenArmed: r.mittenArmed, flipped: r.flippedPublic, pendingKind: KIND[r.pendingKind],
  };
}

export function classify(e: unknown): Extract<GameEvent, { type: 'error' }> {
  const message = String((e as Error)?.message ?? e).slice(0, 300);
  const code = /insufficient funds/i.test(message) ? 'insufficientFunds'
    : /relayer|kms|decrypt|failed to fetch|network/i.test(message) ? 'relayer'
    : /revert|execution|nonce|gas/i.test(message) ? 'tx' : 'unknown';
  return { type: 'error', code, message };
}
const isStale = (e: unknown) => /StaleNonce|NoPendingReveal/.test(String((e as Error)?.message ?? e));
const asBool = (v: unknown) => v === true || v === 1n || v === 1 || v === 'true';

/** A GameEvent that states an on-chain fact, with its stable id (dropped when already applied). */
export type Fact = GameEvent & { id?: string };
/**
 * Fact ids: the on-chain step (`a<nonce>` = action tx sent at that nonce, `r<nonce>` = resolve of the reveal pending at
 * that nonce) + the event type + its index among that type in the step. The decrypt-time prediction and the receipt of
 * the same step yield the same ids, whatever the log layout.
 */
export function keyed(step: string, events: GameEvent[]): Fact[] {
  const n: Record<string, number> = {};
  return events.map((e) => ({ ...e, id: `${step}:${e.type}:${(n[e.type] = (n[e.type] ?? -1) + 1)}` }));
}

const SAME: (keyof GameView)[] = ['phase', 'turn', 'nonce', 'round', 'remaining', 'remainingRocks', 'playerBumps', 'santaBumps', 'playerAsleep', 'santaAsleep'];

export function createChainBackend({ chain, fhe, player, storage }: { chain: ChainPort; fhe: FhePort; player: Hex; storage: KV }): GameBackend & { settled(): Promise<void> } {
  const listeners = new Set<(e: GameEvent) => void>();
  const shown = new Set<string>(); // fact ids already emitted: a prediction emits, its receipt only confirms
  const emit = (e: Fact) => {
    if (e.id) { if (shown.has(e.id)) return; shown.add(e.id); }
    listeners.forEach((cb) => cb(e));
  };
  let view: GameView | null = null;
  let announced = -1; // nonce whose pending reveal already got its waiting event
  let background: Promise<void> = Promise.resolve(); // resolve receipt still being reconciled after an early unlock
  let inFlight = 0; // player actions sent (possibly queued behind that resolve)
  let actions = 0; // player actions started so far
  const peekKey = (nonce: number) => `wwm.peek.${player}.${nonce}`;

  /** Goggles result for the turn at `nonce`. Stored 'pending' first, so Resume retries a decrypt that failed. */
  async function peek(nonce: number) {
    storage.setItem(peekKey(nonce), 'pending');
    const handle = await chain.getNextHandle();
    const isRock = ZERO.test(handle) ? (await chain.getGame()).nextKnownIsRock : await fhe.decryptUser(handle);
    storage.setItem(peekKey(nonce), String(isRock)); // survives reload (plan Revision 1 §6)
    emit({ type: 'peek', isRock, id: `a${nonce}:peek:0` });
  }

  async function refresh() {
    const raw = await chain.getGame();
    view = toView(raw);
    emit({ type: 'state', view });
    return raw;
  }

  /** Receipt logs -> fact events keyed by `step` (see keyed), so the ones already shown at decrypt time drop out. */
  function fromLogs(events: ChainEvent[], txHash: Hex, step: string): Fact[] {
    const out: GameEvent[] = [];
    for (const { eventName, args: a } of events) {
      // startGame over a match in play logs its forfeit (GameOver) first: that belongs to the old match, not this one.
      if (eventName === 'GameStarted') out.length = 0;
      else if (eventName === 'RoundLoaded')
        out.push({ type: 'roundLoaded', round: Number(a.round), n: Number(a.n), r: Number(a.r), playerItems: a.playerItems.map(Number), santaItems: a.santaItems.map(Number), txHash });
      else if (eventName === 'ItemUsed') out.push({ type: 'itemUsed', side: SIDE[a.actor], item: Number(a.item) as ItemId, slot: Number(a.slot) });
      else if (eventName === 'Asleep') out.push({ type: 'asleep', side: SIDE[a.actor] });
      else if (eventName === 'Resolved' && Number(a.kind) !== SETUP) {
        const eject = Number(a.kind) === EJECT;
        out.push({ type: 'reveal', kind: eject ? 'eject' : 'fire', shooter: SIDE[a.actor], target: eject ? null : a.targetIsSanta ? 'santa' : 'player',
          isRock: a.isRock, damage: Number(a.damage), actionTx: txHash });
      } else if (eventName === 'GameOver') out.push({ type: 'gameOver', playerWon: a.playerWon });
    }
    return keyed(step, out);
  }

  function pendingOf(raw: RawGame): Pending {
    const actor = SIDE[raw.pendingActor];
    const mode: SantaMode = actor === 'player' ? 'NONE' : MODE[raw.santaMode];
    const aimPublic = actor === 'player' || mode === 'BLIND' || mode === 'PEEK_CARROT';
    return {
      kind: raw.pendingKind === SETUP ? 'setup' : raw.pendingKind === EJECT ? 'eject' : raw.pendingKind === EXCHANGE ? 'exchange' : 'fire', actor, mode,
      target: raw.pendingKind === EJECT || !aimPublic ? null : raw.pendingAtSanta ? 'santa' : 'player',
      mittenArmed: raw.mittenArmed, // one contract flag; stays armed until the shot is applied
      mittenConditional: mode === 'PEEK' && raw.santaItems.map(Number).includes(MITTEN),
      flipped: raw.flippedPublic, carrotSlot: -1, mittenSlot: -1, withSeed: false, instant: false,
    };
  }

  function announce(p: Pending) {
    if (p.kind === 'setup') return emit({ type: 'waiting', kind: 'setup', secretAim: false });
    if (p.kind === 'eject') return emit({ type: 'waiting', kind: 'eject', secretAim: false });
    if (p.actor === 'player') return emit({ type: 'waiting', kind: 'fire', secretAim: false });
    if (p.target) emit({ type: 'aim', side: 'santa', target: p.target });
    emit({ type: 'waiting', kind: 'santa', secretAim: p.target === null });
  }

  /** Clear values -> {isRock, extra, seed} (+ santa for an EXCHANGE). FHE type is byte 30 of the handle: 0 ebool, 5 euint64. */
  function decode(p: Pending, handles: readonly Hex[], clear: unknown[]): Partial<Clear> {
    const bools: boolean[] = [];
    let seed: bigint | undefined;
    handles.forEach((h, i) => (parseInt(h.slice(62, 64), 16) === 0 ? bools.push(asBool(clear[i])) : (seed = BigInt(clear[i] as bigint))));
    // EXCHANGE: [playerShell, santaShell, aux?, seed?] (DEVIATIONS 14)
    if (p.kind === 'exchange') return { isRock: bools[0], santa: bools[1], extra: bools[2], seed };
    // PEEK_CARROT: GDD layout [next', flip]; also accept the review's M-3 layout [K] (always rock, flip = !K).
    if (p.mode === 'PEEK_CARROT' && bools.length === 1) return { isRock: true, extra: !bools[0], seed };
    return { isRock: bools[0] as boolean | undefined, extra: bools[1], seed };
  }

  async function settle(actionTx?: Hex) {
    for (;;) {
      const raw = await refresh();
      if (raw.phase !== PENDING) return;
      const p = pendingOf(raw);
      const step = `r${raw.nonce}`;
      if (announced !== Number(raw.nonce)) { announce(p); announced = Number(raw.nonce); }
      const handles = await chain.getPendingHandles();
      // Santa's reply plan for both outcomes is public: read it while the batch decrypts (no extra wait).
      const plans = p.kind === 'exchange' && chain.planReply ? Promise.all([chain.planReply(true), chain.planReply(false)]).catch(() => null) : null;
      const { clear, abi, proof } = await fhe.decryptPublic(handles);
      const c = decode(p, handles, clear);
      const plan = plans && (await plans)?.[c.isRock ? 0 : 1];
      if (plan) c.plan = { ...plan, heals: Number(plan.heals), mode: MODE[plan.mode] };
      if (c.isRock === undefined && raw.nextKnown && p.kind !== 'setup') c.isRock = raw.nextKnownIsRock; // batch was [seed] only
      // The nonce moves on every applied outcome (DEVIATIONS 2): re-read it right before resolving.
      if ((await chain.getGame()).nonce !== raw.nonce) continue;
      let resolveTx: Hex | undefined;
      try {
        resolveTx = await chain.send('resolve', [player, raw.nonce, abi, proof]);
      } catch (e) {
        if (!isStale(e)) throw e; // someone else resolved first: fine, refresh below
      }
      // Everything this resolve applies is known now: the shot, Santa's exchange reply, KO, reload. Show it all at
      // decrypt time; the receipt only confirms (same ids) or adds what follows (a further v1 Santa turn).
      const revealed = p.kind !== 'setup' && c.isRock !== undefined;
      const out = (revealed || p.kind === 'setup') ? predict(raw, p, c) : null;
      const facts = [...(revealed ? [interpretReveal(p, c as Clear).event] : []), ...(out?.events ?? [])];
      keyed(step, facts).forEach((e) => emit(e.type === 'reveal' ? { ...e, actionTx, resolveTx } : e.type === 'roundLoaded' ? { ...e, txHash: resolveTx } : e));
      actionTx = undefined;
      if (!resolveTx) continue;
      // Pipelining: the player moves next (or the match is over), so unlock now; the receipt is reconciled in the
      // background and the next action queues behind resolve with the next nonce.
      if (out && (out.state.phase === 'OVER' || out.state.turn === 'player')) {
        if (out.state.phase !== 'OVER') out.state.phase = 'AWAIT_PLAYER';
        view = stateView(out.state);
        emit({ type: 'state', view });
        background = reconcile(resolveTx, view, step);
        return;
      }
      const r = await chain.wait(resolveTx);
      if (r.status === 'reverted') continue; // raced; the refresh decides
      fromLogs(r.events, resolveTx, step).forEach(emit);
      actionTx = resolveTx; // Santa's next shot (if any) was set in this tx
    }
  }

  /** What this resolve applies, from the rules port: events after the first reveal, and the state before any further v1 Santa turn. */
  function predict(raw: RawGame, p: Pending, c: Partial<Clear>) {
    const { pendingKind: _k, ...v } = toView(raw);
    const state: State = { ...v, next: null, flipped: raw.flippedPublic,
      mittenArmed: p.kind === 'fire' || p.kind === 'exchange' ? false : raw.mittenArmed, // consumed by a fired shot
      pending: { ...p, carrotSlot: v.santaItems.indexOf(CARROT), mittenSlot: v.santaItems.indexOf(MITTEN) } };
    try {
      return { events: applyOutcome(state, { ...c, isRock: c.isRock ?? false }), state };
    } catch {
      return null;
    }
  }

  async function reconcile(resolveTx: Hex, guess: GameView, step: string) {
    try {
      const seq = actions;
      const r = await chain.wait(resolveTx);
      // A newer player action is queued behind this resolve and refreshes after it (not the action that sent it).
      if (inFlight && actions !== seq) return;
      const raw = await refresh();
      if (r.status === 'success' && SAME.every((k) => view![k] === guess[k])) return;
      // Prediction mismatch: trust the chain. The refreshed state corrects the table; facts already shown are
      // dropped by id, so only what the guess missed (e.g. Santa's shot) plays.
      if (r.status === 'success') fromLogs(r.events, resolveTx, step).forEach(emit);
      if (raw.phase === PENDING) await settle(resolveTx);
    } catch (e) {
      emit(classify(e));
    }
  }

  async function guard<T>(f: () => Promise<T>): Promise<T> {
    inFlight++;
    actions++;
    try { return await f(); } catch (e) { emit(classify(e)); throw e; } finally { inFlight--; }
  }

  async function send(fn: WriteFn, args: readonly unknown[], waiting?: 'setup' | 'fire' | 'eject' | 'goggles') {
    const v = view ?? toView(await chain.getGame());
    // The wait starts at the click: one waiting per pending reveal (startGame opens the setup reveal at nonce + 1).
    if (waiting) { emit({ type: 'waiting', kind: waiting, secretAim: false }); if (waiting !== 'goggles') announced = v.nonce + (waiting === 'setup' ? 1 : 0); }
    const hash = await chain.send(fn, args);
    const r = await chain.wait(hash);
    if (r.status === 'reverted') { await refresh(); throw new Error(`${fn} reverted`); } // e.g. queued behind a mispredicted resolve
    fromLogs(r.events, hash, `a${v.nonce}`).forEach(emit);
    return hash;
  }

  async function shot(fn: 'fire' | 'useHairDryer', args: readonly unknown[]) {
    const v = view ?? toView(await chain.getGame());
    // Certain outcome and not the last snowball: the contract resolves inside the action tx (no reveal wait).
    const instant = (v.remainingRocks === 0 || v.remainingRocks === v.remaining) && v.remaining > 1;
    const hash = await send(fn, args, instant ? undefined : fn === 'fire' ? 'fire' : 'eject');
    await settle(hash);
  }

  return {
    start: () => guard(async () => {
      // A SETUP still pending (the page reloaded right after startGame) cannot be restarted for SETUP_REROLL_DELAY:
      // its seed is public, so a restart would re-roll round 1. Finish it instead; it is a fresh match either way.
      const raw = await chain.getGame();
      if (raw.phase === PENDING && raw.pendingKind === SETUP) return settle();
      return settle(await send('startGame', [], 'setup'));
    }),
    fire: (queued, atSanta) => guard(() => shot('fire', [queued, atSanta])),
    useHairDryer: (queued, slot) => guard(() => shot('useHairDryer', [queued, slot])),
    useGoggles: (queued, slot) => guard(async () => {
      const nonce = (view ?? toView(await chain.getGame())).nonce;
      await send('useGoggles', [queued, slot], 'goggles');
      await peek(nonce);
      await settle();
    }),
    resume: () => guard(async () => {
      await settle();
      const saved = view?.phase === 'AWAIT_PLAYER' ? storage.getItem(peekKey(view.nonce)) : null;
      if (saved === 'pending') await peek(view!.nonce); // Goggles used, decrypt failed: try again
      else if (saved !== null) emit({ type: 'peek', isRock: saved === 'true', id: `a${view!.nonce}:peek:0` });
    }),
    onEvent(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    /** Resolves once no early-unlocked resolve is still being reconciled (tests, speed probe). */
    async settled() {
      for (let b: Promise<void> | null = null; b !== background;) { b = background; await b; }
    },
  };
}
