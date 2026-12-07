// Player input -> optimistic clips + backend actions. Shared by the HUD, the 3D scene clicks and the keyboard.
import type { GameBackend } from './game/types';
import type { SceneAPI } from './scene/types';
import type { Director } from './director';
import type { Store } from './store';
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
    store.set({ busy: true, queue: [] });
    try {
      await action(queued);
    } catch (e) {
      // Nothing reached the chain: keep the queued items for the next try.
      store.set({ queue: queued, status: 'The elves dropped the snowball. Try again.' });
      console.warn('action failed', e);
    } finally {
      store.set({ busy: false });
    }
  }

  /** Why an item can't be used right now, or null. Used by the HUD for disabled tooltips too. */
  function blocked(slot: number): string | null {
    const { view, queue } = store.get();
    const item = store.tray()[slot];
    if (!view || !item) return 'Empty tray.';
    if (item === MUSIC_BOX && (view.santaAsleep || queue.some((i) => view.playerItems[i] === MUSIC_BOX)))
      return 'Santa is already snoring.';
    if (item === MITTEN && (view.mittenArmed || queue.some((i) => view.playerItems[i] === MITTEN)))
      return 'Your mitten is already packed.';
    if (item === GOGGLES && (view.remainingRocks === 0 || view.remainingRocks === view.remaining))
      return 'No need. The slate already tells you.';
    return null;
  }

  function useItem(slot: number): Promise<void> {
    if (!canAct() || blocked(slot)) return Promise.resolve();
    const { queue, peek } = store.get();
    const item = store.tray()[slot];
    void scene.play('C_playerUseItem', { side: 'player', item, slot });
    if (item === GOGGLES) return run((q) => deps.backend.useGoggles(q, slot));
    if (item === HAIR_DRYER) return run((q) => deps.backend.useHairDryer(q, slot));
    store.set({ queue: [...queue, slot], peek: item === CARROT && peek !== null ? !peek : peek });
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
