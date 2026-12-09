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
  setup: 'Santa is coming to the table.',
  fire: 'The fuse is burning.',
  eject: 'Melting the snowball.',
  goggles: 'Looking through the goggles.',
  santa: 'Santa is thinking.',
};

function revealCopy(e: Extract<GameEvent, { type: 'reveal' }>): string {
  if (e.kind === 'eject') return e.isRock ? 'It was a rock.' : 'It was just snow.';
  const who = e.target === 'santa' ? 'Santa' : 'You';
  if (!e.isRock) return e.target === e.shooter ? 'Just snow. Go again.' : 'Just snow. No damage.';
  return `Rock! ${who} lose${who === 'You' ? '' : 's'} ${e.damage === 2 ? 'two gingerbread' : 'a gingerbread'}.`;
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
        return mine && !st.over ? set({ status: 'Your turn.' }) : undefined;
      }
      case 'waiting': return st.status === WAIT_COPY[e.kind] ? undefined : set({ status: WAIT_COPY[e.kind] });
      case 'peek': return set({ peek: e.isRock, status: e.isRock ? 'Goggles: the next one is a rock.' : 'Goggles: the next one is snow.' });
      case 'reveal': {
        const { kind, shooter, target, isRock, damage, actionTx, resolveTx } = e;
        const row: LedgerRow = { round: (st.display ?? st.view)?.round ?? 0, kind, shooter, target, isRock, damage, actionTx, resolveTx };
        return set({ peek: null, ledger: [...st.ledger, row], status: revealCopy(e) });
      }
      case 'roundLoaded':
        return set({ peek: null, ledger: [...st.ledger, { round: e.round, kind: 'load', n: e.n, r: e.r, resolveTx: e.txHash }],
          status: `Round ${e.round}: ${e.r} rock${e.r === 1 ? '' : 's'}, ${e.n - e.r} snow.` });
      case 'asleep': return set({ status: e.side === 'santa' ? 'Santa fell asleep.' : 'You fell asleep.' });
      case 'gameOver':
        return set({ status: e.playerWon ? 'You win. Santa is out cold.' : 'Santa wins this time.' });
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
    /** Player items as the scene shows them (director display, so a new round's items appear with the reload, not
     *  before it), with queued slots looking used already (optimistic; zeroing a slot twice is harmless). */
    tray: (): ItemId[] => { const v = st.display ?? st.view; return v ? optimistic(v).playerItems : [0, 0, 0, 0]; },
    reset: () => set({ display: null, queue: [], sent: [], peek: null, busy: false, animating: false, ledger: [], over: null, status: '' }),
  };
}
export type Store = ReturnType<typeof createStore>;
