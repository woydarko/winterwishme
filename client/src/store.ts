// Client game store: mirrors backend state, plus local-only knowledge (queued items, goggles peek, ledger).
import type { GameEvent, GameView, ItemId, Side } from './game/types';
import { CARROT, COMPRESS, MITTEN, MUSIC_BOX } from './game/rules';

export type LedgerRow =
  | { round: number; kind: 'fire' | 'eject'; shooter: Side; target: Side | null; isRock: boolean; damage: number; actionTx?: string; resolveTx?: string }
  | { round: number; kind: 'load'; n: number; r: number; resolveTx?: string };

export interface UiState {
  view: GameView | null; // confirmed backend state: game logic (input, item rules)
  display: GameView | null; // the table as the scene shows it right now (director): HUD numbers
  queue: number[]; // instant item slots clicked this turn, flushed with the next chain action
  sent: number[]; // flushed slots whose action is in flight; dropped once a state shows them consumed
  peek: boolean | null; // private Goggles knowledge of the chambered snowball (true = rock)
  busy: boolean; // a chain action is in flight
  animating: boolean; // director still playing queued clips; input waits so visuals and state stay in sync
  status: string; // in-world ticker line
  ledger: LedgerRow[];
  over: { playerWon: boolean } | null;
}

const WAIT_COPY: Record<Extract<GameEvent, { type: 'waiting' }>['kind'], string> = {
  setup: 'Santa is waddling over to the table…',
  fire: 'Lighting the fuse…',
  eject: 'The hair dryer is doing its best…',
  goggles: 'Wiping the goggles…',
  santa: 'Santa is thinking (badly)…',
};

function revealCopy(e: Extract<GameEvent, { type: 'reveal' }>): string {
  if (e.kind === 'eject') return e.isRock ? 'The dryer melts it down to a rock. One less to worry about.' : 'Just a puddle. It was plain snow.';
  const who = e.target === 'santa' ? 'Santa' : 'You';
  if (!e.isRock) return e.target === e.shooter ? 'Fwump. Plain snow. Go again.' : `Fwump. Plain snow. ${who} just look${who === 'You' ? '' : 's'} cold.`;
  return `BONK! ${who} take${who === 'You' ? '' : 's'} ${e.damage === 2 ? 'two bumps' : 'a bump'}.`;
}


export function createStore() {
  let st: UiState = { view: null, display: null, queue: [], sent: [], peek: null, busy: false, animating: false, status: '', ledger: [], over: null };
  const subs = new Set<(s: UiState) => void>();
  const set = (patch: Partial<UiState>) => {
    st = { ...st, ...patch };
    subs.forEach((f) => f(st));
  };

  /** Backend event -> logic state, at once (input rules, game over). What the player sees changes in land(). */
  function apply(e: GameEvent) {
    if (e.type === 'state') return set({ view: e.view, sent: st.sent.filter((i) => e.view.playerItems[i] !== 0) });
    if (e.type === 'gameOver') return set({ over: { playerWon: e.playerWon } });
  }

  /**
   * The director calls this when an event's animation lands (impact frame, reload, goggles reveal...), so the status
   * line, the ledger and the private peek change with the scene, in practice and on chain alike. GDD §10.2.6: no
   * spinner and no timed hint text during a wait, only the in-world status line.
   */
  function land(e: GameEvent) {
    switch (e.type) {
      case 'state': {
        const mine = e.view.phase === 'AWAIT_PLAYER' && e.view.turn === 'player';
        return mine && !st.over ? set({ status: 'Your move.' }) : undefined;
      }
      case 'waiting': return st.status === WAIT_COPY[e.kind] ? undefined : set({ status: WAIT_COPY[e.kind] });
      case 'peek': return set({ peek: e.isRock, status: e.isRock ? 'The goggles show a rock. Only you know.' : 'The goggles show plain snow. Only you know.' });
      case 'reveal': {
        const { kind, shooter, target, isRock, damage, actionTx, resolveTx } = e;
        const row: LedgerRow = { round: (st.display ?? st.view)?.round ?? 0, kind, shooter, target, isRock, damage, actionTx, resolveTx };
        return set({ peek: null, ledger: [...st.ledger, row], status: revealCopy(e) });
      }
      case 'roundLoaded':
        return set({ peek: null, ledger: [...st.ledger, { round: e.round, kind: 'load', n: e.n, r: e.r, resolveTx: e.txHash }],
          status: e.round === 1 ? `Round 1: ${e.r} rocks, ${e.n - e.r} plain.` : `Santa reloads with suspicious enthusiasm. ${e.r} rocks, ${e.n - e.r} plain.` });
      case 'asleep': return set({ status: e.side === 'santa' ? 'Santa dozes off. Five more minutes…' : 'The music box gets you. Zzz…' });
      case 'gameOver':
        return set({ status: e.playerWon ? 'Santa is taking a nap. A long one. Merry Christmas.' : 'You see four Santas. All of them are laughing.' });
      default: return;
    }
  }

  /** GDD §6: an instant item's effect shows when clicked. Applies unconfirmed slots (still held in `v`) in click order. */
  function optimistic(v: GameView): GameView {
    const o = { ...v, playerItems: [...v.playerItems] };
    for (const i of [...st.sent, ...st.queue]) {
      const item = v.playerItems[i]; // 0 once a confirmed state consumed it: `v` already has the effect
      o.playerItems[i] = 0;
      if (item === COMPRESS) o.playerBumps = Math.max(0, o.playerBumps - 1);
      else if (item === CARROT) o.flipped = !o.flipped;
      else if (item === MUSIC_BOX) o.santaAsleep = true;
      else if (item === MITTEN) o.mittenArmed = true;
    }
    return o;
  }
  const shown = () => st.view && optimistic(st.view);

  return {
    get: () => st,
    optimistic,
    /** The view as displayed: confirmed state plus this turn's queued items. */
    shown,
    set,
    apply,
    land,
    /** The director's table (store.set is fine too); kept separate so tests and main read the same intent. */
    show: (v: GameView) => set({ display: v }),
    subscribe(f: (s: UiState) => void) { subs.add(f); return () => subs.delete(f); },
    /** Player items as displayed: queued slots look used already (optimistic). */
    tray: (): ItemId[] => shown()?.playerItems ?? [0, 0, 0, 0],
    reset: () => set({ display: null, queue: [], sent: [], peek: null, busy: false, animating: false, ledger: [], over: null, status: '' }),
  };
}
export type Store = ReturnType<typeof createStore>;
