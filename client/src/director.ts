// Animation director: turns GameEvents into SceneAPI clips, in order, covering chain waits with loops.
import type { GameEvent, GameView, ItemId, Side } from './game/types';
import type { ClipId, ClipOpts, LoopId, SceneAPI } from './scene/types';
import { CARROT, COMPRESS, MITTEN } from './game/rules';

const SLEEP = { santa: 'A06_santaAsleep', player: 'D03_playerAsleep' } as const;

/** Turn banners and the beat after them (owner playtest: "who is moving?" plus time to react). Visual only. */
export const BEATS = {
  bannerMs: 1400, // banner on screen, fade in and out included
  santaHoldMs: 1500, // Santa's first move of a turn waits this long after "Santa's turn" appears
  playerHoldMs: 1000, // input unlocks (store.animating) this long after "Your turn" appears
};

export interface DirectorOptions {
  clipTimeoutMs?: number;
  /** Confirmed view -> view with this turn's unconfirmed instant items applied (store.optimistic). */
  overlay?: (v: GameView) => GameView;
  /** Shows a turn banner. Without it the director plays no banners and no beats. */
  announce?: (text: string, ms: number) => void;
  beats?: typeof BEATS;
  /** A suspense loop shows at least this long before its outcome lands, so a fast reveal never flashes it. */
  minSuspenseMs?: number;
  /** Called when an event's animation lands (impact, reload, peek, ...): status line and ledger follow the scene. */
  land?: (e: GameEvent) => void;
  /** Called with every table the scene is given: HUD numbers follow the scene, not the backend. */
  onShow?: (v: GameView) => void;
}

/** Chain waits (inclusion + decrypt) seen recently; a new wait is expected to last about their average. */
export function createWaitEstimate(firstMs = 14_000, keep = 5) {
  const xs: number[] = [];
  return {
    get: () => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : firstMs),
    add(ms: number) { xs.push(ms); if (xs.length > keep) xs.shift(); },
  };
}

// Visual only: chain txs never wait on this queue (plan Revision 2). A stuck clip times out.
export function createDirector(scene: SceneAPI, { clipTimeoutMs = 6000, overlay = (v) => v, announce, beats = BEATS, minSuspenseMs = 1200, land = () => {}, onShow }: DirectorOptions = {}) {
  let queue = Promise.resolve();
  let raw: GameView | null = null; // last confirmed view
  let last: GameView | null = null; // what the table shows: raw plus optimistic items
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const play = (clip: ClipId, opts?: ClipOpts) => Promise.race([scene.play(clip, opts), wait(clipTimeoutMs)]);
  let suspense: { id: LoopId; stop: () => void; reaction?: number }[] = [];
  let suspenseSince = 0;
  const sleeping: Partial<Record<keyof typeof SLEEP, () => void>> = {};
  let turn: Side | null = null; // whose turn was announced; null once a shot or a reload ends it
  let shot: { shooter: Side; isRock: boolean; santaAsleep: boolean } | null = null; // the shot that ended the last turn
  let afterSantaShot = false;
  let press = false; // a player Snow Compress clip is playing: its bump goes on the press beat

  // One wait = one presentation: a loop already running for this wait keeps running (no restart).
  // A reaction (Santa thinking mid-wait) does not count as the presentation's start: it never delays the outcome.
  const start = (id: LoopId, reaction = false) => {
    if (suspense.some((l) => l.id === id)) return;
    if (!reaction) suspenseSince = Date.now();
    suspense.push({ id, stop: scene.loop(id), reaction: reaction ? Date.now() : undefined });
  };
  // Chain wait timing (measured from event arrival, not from the queue) and Santa's one reaction per long wait.
  const estimate = createWaitEstimate();
  let waitSince = 0;
  let reaction: ReturnType<typeof setTimeout> | undefined;
  const waitEnded = () => {
    if (waitSince) estimate.add(Date.now() - waitSince);
    waitSince = 0;
    clearTimeout(reaction);
  };
  /** Before an outcome ends the wait: let the newest loop show for its minimum beat. */
  const settleSuspense = () => (suspense.length ? wait(Math.max(0, minSuspenseMs - (Date.now() - suspenseSince))) : undefined);
  const stopSuspense = () => {
    const ids = suspense.map((l) => l.id);
    // A young reaction finishes its minimum beat on its own instead of twitching off (or delaying the outcome).
    suspense.forEach((l) => (l.reaction ? setTimeout(l.stop, Math.max(0, minSuspenseMs - (Date.now() - l.reaction))) : l.stop()));
    suspense = [];
    return ids;
  };
  const setSleep = (side: keyof typeof SLEEP, on: boolean) => {
    if (on && !sleeping[side]) sleeping[side] = scene.loop(SLEEP[side]);
    if (!on && sleeping[side]) { sleeping[side]!(); delete sleeping[side]; }
  };
  const show = (v: GameView) => {
    last = v;
    onShow?.(v);
    scene.setTable(v);
    setSleep('santa', v.santaAsleep);
    setSleep('player', v.playerAsleep);
  };
  const sync = () => { if (raw) show(overlay(raw)); };
  /** Table change the shown outcome already implies: the slate and bumps update on the beat, not when the confirmed
   *  state arrives (that waits for Santa's whole reply, owner: "slate not realtime"). The next state overwrites it. */
  const showNow = (f: (v: GameView) => Partial<GameView>) => { if (last) { last = { ...last, ...f(last) }; onShow?.(last); scene.setTable(last); } };
  const spent = (isRock: boolean) => (v: GameView) => ({ remaining: Math.max(0, v.remaining - 1), remainingRocks: Math.max(0, v.remainingRocks - (isRock ? 1 : 0)) });
  scene.onCue?.((cue) => { if (press && cue === 'item.compress.press') { press = false; sync(); } });

  async function banner(text: string, holdMs: number) {
    if (!announce) return;
    announce(text, beats.bannerMs);
    await wait(holdMs);
  }
  // Santa's conditional Carrot / Weight are announced right after his reveal (rules DEVIATIONS 9): same turn.
  const santaTail = (e: GameEvent) => e.type === 'itemUsed' && e.side === 'santa' && afterSantaShot
    && (e.item === CARROT || (e.item === MITTEN && !!shot?.isRock));
  const santaMoves = (e: GameEvent) => ((e.type === 'itemUsed' || e.type === 'aim') && e.side === 'santa')
    || (e.type === 'waiting' && e.kind === 'santa') || (e.type === 'reveal' && e.shooter === 'santa');

  async function step(e: GameEvent, shown?: GameView) {
    const tail = santaTail(e);
    afterSantaShot = tail || (e.type === 'reveal' && e.kind === 'fire' && e.shooter === 'santa');
    if (turn !== 'santa' && santaMoves(e) && !tail) {
      turn = 'santa';
      await banner("Santa's turn", beats.santaHoldMs);
    }
    switch (e.type) {
      case 'state': {
        raw = e.view;
        const v = shown ?? e.view;
        show(v);
        land(e);
        if (v.phase !== 'PENDING_REVEAL') stopSuspense();
        if (v.phase === 'AWAIT_PLAYER' && v.turn === 'player' && turn !== 'player') {
          turn = 'player';
          const again = shot?.shooter === 'player' && shot.santaAsleep;
          await banner(again ? 'Santa is asleep. Your turn again' : 'Your turn', beats.playerHoldMs);
        }
        return;
      }
      case 'waiting':
        land(e);
        if (e.kind === 'setup') return play('A09_santaIntro');
        if (e.kind === 'goggles') return void start('C07_gogglesFog');
        if (e.kind === 'eject') return void start('C08_hairDryer');
        if (e.kind === 'santa') {
          start('A02_santaThinking');
          if (e.secretAim) start('B01b_wildSpin');
        }
        return void start('B02_fuse');
      case 'aim': return play('B01_aim', { side: e.side, target: e.target });
      case 'itemUsed':
        // Player items already played optimistically on click. Santa's land with his clip (owner: his heal showed
        // only after his whole reply): the item leaves his tray, a Snow Compress takes a bump off at once.
        if (e.side === 'santa') {
          await play('A03_santaUseItem', { side: 'santa', item: e.item, slot: e.slot });
          showNow((v) => ({
            santaItems: v.santaItems.map((it, i) => (i === e.slot ? 0 : it)),
            ...(e.item === COMPRESS ? { santaBumps: Math.max(0, v.santaBumps - 1) } : {}),
          }));
        }
        return;
      case 'peek':
        await settleSuspense();
        stopSuspense();
        land(e);
        return play('C09_gogglesReveal', { isRock: e.isRock });
      case 'reveal': {
        await settleSuspense();
        const wasSpinning = stopSuspense().includes('B01b_wildSpin');
        if (e.kind === 'eject') { land(e); await play('B06_eject', { side: e.shooter, isRock: e.isRock }); return showNow(spent(e.isRock)); }
        if (!(e.target === e.shooter && !e.isRock)) turn = null; // a plain self-shot keeps the turn (and its banner)
        shot = { shooter: e.shooter, isRock: e.isRock, santaAsleep: !!last?.santaAsleep };
        const target = e.target!;
        if (wasSpinning) await play('B01_aim', { side: e.shooter, target }); // the wild spin lands
        await play('B03_fire', { side: e.shooter, target });
        await play('B04_flight', { side: e.shooter, target, isRock: e.isRock });
        const key = target === 'santa' ? 'santaBumps' : 'playerBumps';
        showNow((v) => ({ ...spent(e.isRock)(v), ...(e.damage ? { [key]: Math.min(4, v[key] + e.damage) } : {}) })); // bump pops with the BONK (scene review M-4)
        land(e); // impact: the status line and the ledger row change now
        const hit = target === 'santa' ? (e.isRock ? 'A04_santaHitRock' : 'A05_santaHitPlain')
          : e.isRock ? 'D01_playerHitRock' : 'D02_playerHitPlain';
        return play(hit, { isRock: e.isRock });
      }
      case 'roundLoaded':
        turn = null;
        shot = null;
        announce?.(`Round ${e.round}: ${e.r} rock${e.r === 1 ? '' : 's'}, ${e.n - e.r} snow`, beats.bannerMs);
        // The new round shows with its reload (round, slate, dealt items, sleep cleared), not after the clip.
        showNow(() => ({ round: e.round, remaining: e.n, remainingRocks: e.r, playerItems: e.playerItems, santaItems: e.santaItems,
          playerAsleep: false, santaAsleep: false }));
        setSleep('player', false);
        setSleep('santa', false);
        land(e);
        return play('B05_reload', { n: e.n, r: e.r });
      case 'gameOver':
        stopSuspense();
        if (e.playerWon) await play('A07_santaKO');
        else { await play('D04_playerKO'); await play('A08_santaVictory'); }
        return land(e);
      case 'error':
        // A reveal still pending on chain keeps its presentation for the toast's Resume (no restart later);
        // nothing pending (e.g. the action never reached the chain): the wait is over.
        if (raw?.phase !== 'PENDING_REVEAL') stopSuspense();
        return;
      case 'asleep':
        // Music Box: fall asleep now, not when the confirmed state arrives after the rest of the turn.
        showNow(() => (e.side === 'player' ? { playerAsleep: true } : { santaAsleep: true }));
        setSleep(e.side, true);
        return land(e);
      default:
        return;
    }
  }

  const enqueue = (f: () => unknown) => (queue = queue.then(f).then(() => {}).catch((err) => console.warn('director', err)));
  return {
    handle(e: GameEvent) {
      // Overlay now, not when the step runs: the store's queue may have been flushed by then.
      const shown = e.type === 'state' ? overlay(e.view) : undefined;
      if (e.type === 'waiting' && !waitSince && e.kind !== 'setup') {
        waitSince = Date.now();
        // Calm hold: one Santa reaction halfway through the expected wait, held until the wait ends (never re-triggered).
        reaction = setTimeout(() => { if (waitSince && suspense.length) start('A02_santaThinking', true); }, estimate.get() / 2);
      }
      if (e.type === 'reveal' || e.type === 'peek' || e.type === 'gameOver' || (e.type === 'state' && e.view.phase !== 'PENDING_REVEAL')) waitEnded();
      enqueue(() => step(e, shown));
    },
    /** Player instant item: its clip, then its deterministic effect on the table (GDD §6 optimistic). Resolves after both. */
    playerItem(item: ItemId, slot: number) {
      return enqueue(async () => {
        press = item === COMPRESS;
        await play('C_playerUseItem', { side: 'player', item, slot });
        press = false;
        sync();
      });
    },
    /** Re-applies the optimistic overlay, e.g. after queued items were rolled back. */
    sync: () => void enqueue(sync),
    /** New match or leaving the table: stop the running presentation. */
    reset() { waitEnded(); stopSuspense(); turn = null; shot = null; },
    idle: () => queue,
  };
}
export type Director = ReturnType<typeof createDirector>;
