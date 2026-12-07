// Offline GameBackend: runs the TS rules port locally with simulated chain latency.
import type { GameBackend, GameEvent } from './types';
import { interpretReveal, newState, playerAction, resolve, startGame, toView, type PlayerAction, type Rng, type State } from './rules';

export const cryptoRng: Rng = {
  byte: () => crypto.getRandomValues(new Uint8Array(1))[0],
  bool: () => (crypto.getRandomValues(new Uint8Array(1))[0] & 1) === 1,
  seed: () => crypto.getRandomValues(new BigUint64Array(1))[0],
};

export interface MockOptions { delayMs?: number; rng?: Rng; storage?: Pick<Storage, 'getItem' | 'setItem'> }
const KEY = 'wwm.practice';
const toJson = (s: State) => JSON.stringify(s, (_, v) => (typeof v === 'bigint' ? { $big: v.toString() } : v));
const fromJson = (j: string): State => JSON.parse(j, (_, v) => (v && typeof v === 'object' && '$big' in v ? BigInt(v.$big) : v));

export function createMockBackend({ delayMs = 0, rng = cryptoRng, storage }: MockOptions = {}): GameBackend {
  const saved = storage?.getItem(KEY);
  const s: State = saved ? fromJson(saved) : newState();
  // Practice games survive a reload like on-chain ones (state lives in localStorage instead of Sepolia).
  const save = () => storage?.setItem(KEY, toJson(s));
  const listeners = new Set<(e: GameEvent) => void>();
  const emit = (e: GameEvent) => listeners.forEach((cb) => cb(e));
  const emitState = () => { save(); emit({ type: 'state', view: toView(s) }); };
  const wait = () => (delayMs ? new Promise<void>((r) => setTimeout(r, delayMs)) : Promise.resolve());

  // decrypt -> show the reveal -> resolve (which may queue Santa's next reveal), until the player's turn.
  async function settle() {
    while (s.pending) {
      const p = s.pending;
      if (!p.instant) await wait();
      if (p.kind !== 'setup') emit(interpretReveal(p, p.secret!).event);
      resolve(s, p.secret!, rng).forEach(emit);
      emitState();
    }
  }

  async function act(action: PlayerAction, queued: number[]) {
    const ev = playerAction(s, rng, action, queued);
    const peek = ev.find((e) => e.type === 'peek');
    ev.filter((e) => e !== peek).forEach(emit);
    if (peek) {
      emit({ type: 'waiting', kind: 'goggles', secretAim: false });
      await wait();
      emit(peek);
    }
    emitState();
    await settle();
  }

  return {
    async start() {
      startGame(s, rng).forEach(emit);
      emitState();
      await settle();
    },
    useGoggles: (queued, slot) => act({ type: 'goggles', slot }, queued),
    useHairDryer: (queued, slot) => act({ type: 'dryer', slot }, queued),
    fire: (queued, atSanta) => act({ type: 'fire', atSanta }, queued),
    async resume() {
      emitState();
      await settle();
    },
    onEvent(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
