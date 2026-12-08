// Player input -> optimistic clips + backend actions. Shared by the HUD, the 3D scene clicks and the keyboard.
import type { GameBackend, GameEvent } from './game/types';
import type { SceneAPI } from './scene/types';
import type { Director } from './director';
import type { Store } from './store';
import type { Rec } from './debugLog';
import { CARROT, GOGGLES, HAIR_DRYER, MITTEN, MUSIC_BOX } from './game/rules';

export interface ControllerDeps {
  backend: GameBackend; scene: SceneAPI; store: Store; director: Director;
  toggleLedger(): void; menu(): void;
}

export function createController(deps: ControllerDeps) {
  const { scene, store, director, toggleLedger, menu } = deps; // backend read lazily: main swaps it per match
  const canAct = () => {
    const { view, busy, animating, over } = store.get();
    return !!view && view.phase === 'AWAIT_PLAYER' && view.turn === 'player' && !busy && !animating && !over;
  };

  async function run(action: (queued: number[]) => Promise<void>) {
    const queued = store.get().queue;
    store.set({ busy: true, queue: [], sent: queued });
    try {
      await action(queued);
    } catch (e) {
      // Nothing reached the chain: keep the queued items for the next try while the turn is still ours.
      // Otherwise they are cancelled and their optimistic effects roll back (director.sync).
      const v = store.get().view;
      const keep = v?.phase === 'AWAIT_PLAYER' && v.turn === 'player' ? queued.filter((i) => v.playerItems[i]) : [];
      store.set({ queue: keep, sent: [], status: 'The elves dropped the snowball. Try again.' });
      director.sync();
      console.warn('action failed', e);
    } finally {
      store.set({ busy: false, sent: [] });
    }
  }

  /** Why an item can't be used right now, or null. Used by the HUD for disabled tooltips too. */
  function blocked(slot: number): string | null {
    const view = store.shown(); // queued items count: a queued Music Box already put Santa to sleep
    const item = view?.playerItems[slot];
    if (!view || !item) return 'Empty tray.';
    if (item === MUSIC_BOX && view.santaAsleep) return 'Santa is already snoring.';
    if (item === MITTEN && view.mittenArmed) return 'The weight is already packed.';
    if (item === GOGGLES && (view.remainingRocks === 0 || view.remainingRocks === view.remaining))
      return 'No need. The slate already tells you.';
    return null;
  }

  function useItem(slot: number): Promise<void> {
    if (!canAct() || blocked(slot)) return Promise.resolve();
    const { queue, peek } = store.get();
    const item = store.tray()[slot];
    if (item === GOGGLES || item === HAIR_DRYER) {
      void scene.play('C_playerUseItem', { side: 'player', item, slot }); // its chain wait loop overlaps the clip
      return run((q) => (item === GOGGLES ? deps.backend.useGoggles(q, slot) : deps.backend.useHairDryer(q, slot)));
    }
    store.set({ queue: [...queue, slot], peek: item === CARROT && peek !== null ? !peek : peek });
    // The effect shows right after the clip (owner playtest: Santa dozed only after the Blast).
    void director.playerItem(item, slot).then(() => {
      if (item === MUSIC_BOX && store.get().queue.includes(slot)) store.apply({ type: 'asleep', side: 'santa' });
    });
    return Promise.resolve();
  }

  function fire(atSanta: boolean): Promise<void> {
    if (!canAct()) return Promise.resolve();
    director.handle({ type: 'aim', side: 'player', target: atSanta ? 'santa' : 'player' });
    return run((q) => deps.backend.fire(q, atSanta));
  }

  // Scene clicks: the mouse is always over the scene for look-around, so debounce and act only when idle.
  let lastTarget = 0;
  function targetClick(target: 'santa' | 'player'): Promise<void> {
    const now = Date.now();
    if (now - lastTarget < 600) return Promise.resolve();
    lastTarget = now;
    return fire(target === 'santa');
  }

  function onKey(key: string): Promise<void> {
    if (key >= '1' && key <= '4') return useItem(Number(key) - 1);
    const k = key.toLowerCase();
    if (k === 's') return fire(true);
    if (k === 'm') return fire(false);
    if (k === 'l') toggleLedger();
    if (key === 'Escape') menu();
    return Promise.resolve();
  }

  return { useItem, fire, targetClick, onKey, blocked, canAct };
}
export type Controller = ReturnType<typeof createController>;

/** Backend events -> store, director (input waits while it animates) and audio. Shared by main.ts and the tape replays. */
export function connect(backend: GameBackend, { store, director, audio, rec }: { store: Store; director: Director; audio?: { handle(e: GameEvent): void }; rec?: Rec }, extra?: (e: GameEvent) => void) {
  const applied = new Set<string>(); // fact ids (chain/chainBackend.ts keyed): each on-chain fact plays once
  return backend.onEvent((e) => {
    const id = (e as { id?: string }).id;
    const dup = !!id && applied.has(id);
    rec?.('event', dup ? `${e.type} (duplicate dropped)` : e.type, id, e.type === 'state'
      ? { phase: e.view.phase, turn: e.view.turn, nonce: e.view.nonce, pb: e.view.playerBumps, sb: e.view.santaBumps, n: e.view.remaining, r: e.view.remainingRocks }
      : e.type === 'error' ? { code: e.code, message: e.message.slice(0, 160) } : e);
    if (dup) return;
    if (id) applied.add(id);
    store.apply(e);
    director.handle(e);
    // Gate player input until the director has caught up with this event (and any queued after it).
    const tail = director.idle();
    if (!store.get().animating) store.set({ animating: true });
    void tail.then(() => { if (director.idle() === tail) store.set({ animating: false }); });
    audio?.handle(e);
    extra?.(e);
  });
}
