// Animation director: turns GameEvents into SceneAPI clips, in order, covering chain waits with loops.
import type { GameEvent, GameView } from './game/types';
import type { ClipId, ClipOpts, LoopId, SceneAPI } from './scene/types';

const SLEEP = { santa: 'A06_santaAsleep', player: 'D03_playerAsleep' } as const;

// Visual only: chain txs never wait on this queue (plan Revision 2). A stuck clip times out.
export function createDirector(scene: SceneAPI, { clipTimeoutMs = 6000 } = {}) {
  let queue = Promise.resolve();
  let last: GameView | null = null;
  const play = (clip: ClipId, opts?: ClipOpts) =>
    Promise.race([scene.play(clip, opts), new Promise<void>((r) => setTimeout(r, clipTimeoutMs))]);
  let suspense: { id: LoopId; stop: () => void }[] = [];
  const sleeping: Partial<Record<keyof typeof SLEEP, () => void>> = {};

  const start = (id: LoopId) => suspense.push({ id, stop: scene.loop(id) });
  const stopSuspense = () => {
    const ids = suspense.map((l) => l.id);
    suspense.forEach((l) => l.stop());
    suspense = [];
    return ids;
  };
  const setSleep = (side: keyof typeof SLEEP, on: boolean) => {
    if (on && !sleeping[side]) sleeping[side] = scene.loop(SLEEP[side]);
    if (!on && sleeping[side]) { sleeping[side]!(); delete sleeping[side]; }
  };

  async function step(e: GameEvent) {
    switch (e.type) {
      case 'state': {
        const v = (last = e.view);
        scene.setTable(v);
        setSleep('santa', v.santaAsleep);
        setSleep('player', v.playerAsleep);
        if (v.phase !== 'PENDING_REVEAL') stopSuspense();
        return;
      }
      case 'waiting':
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
        // Player items already played optimistically on click.
        if (e.side === 'santa') await play('A03_santaUseItem', { side: 'santa', item: e.item, slot: e.slot });
        return;
      case 'peek':
        stopSuspense();
        return play('C09_gogglesReveal', { isRock: e.isRock });
      case 'reveal': {
        const wasSpinning = stopSuspense().includes('B01b_wildSpin');
        if (e.kind === 'eject') return play('B06_eject', { side: e.shooter, isRock: e.isRock });
        const target = e.target!;
        if (wasSpinning) await play('B01_aim', { side: e.shooter, target }); // the wild spin lands
        await play('B03_fire', { side: e.shooter, target });
        await play('B04_flight', { side: e.shooter, target, isRock: e.isRock });
        if (e.damage && last) { // bump pops with the BONK (scene review M-4)
          const key = target === 'santa' ? 'santaBumps' : 'playerBumps';
          last = { ...last, [key]: Math.min(4, last[key] + e.damage) };
          scene.setTable(last);
        }
        const hit = target === 'santa' ? (e.isRock ? 'A04_santaHitRock' : 'A05_santaHitPlain')
          : e.isRock ? 'D01_playerHitRock' : 'D02_playerHitPlain';
        return play(hit, { isRock: e.isRock });
      }
      case 'roundLoaded': return play('B05_reload', { n: e.n, r: e.r });
      case 'gameOver':
        stopSuspense();
        if (e.playerWon) return play('A07_santaKO');
        await play('D04_playerKO');
        return play('A08_santaVictory');
      case 'error':
        stopSuspense();
        return;
      default:
        return;
    }
  }

  return {
    handle(e: GameEvent) {
      queue = queue.then(() => step(e)).catch((err) => console.warn('director', err));
    },
    idle: () => queue,
  };
}
export type Director = ReturnType<typeof createDirector>;
