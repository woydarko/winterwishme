// Shared interface (lead-owned). See docs/superpowers/plans/2026-12-07-winter-wish-me.md Appendix A.
export type ItemId = 0 | 1 | 2 | 3 | 4 | 5 | 6; // NONE GOGGLES COMPRESS CARROT HAIR_DRYER MUSIC_BOX MITTEN(=One-Ton Weight)
export type Side = 'player' | 'santa';
export type Phase = 'IDLE' | 'AWAIT_PLAYER' | 'PENDING_REVEAL' | 'OVER';

export interface GameView {
  playerBumps: number; santaBumps: number;
  remaining: number; remainingRocks: number; round: number;
  playerItems: ItemId[]; santaItems: ItemId[]; // length 4, 0 = empty
  playerAsleep: boolean; santaAsleep: boolean;
  turn: Side; phase: Phase; nonce: number;
  mittenArmed: boolean; flipped: boolean;
  pendingKind: 'NONE' | 'SETUP' | 'FIRE' | 'EJECT';
}

export type GameEvent =
  | { type: 'state'; view: GameView }
  | { type: 'roundLoaded'; round: number; n: number; r: number; playerItems: ItemId[]; santaItems: ItemId[]; txHash?: string }
  | { type: 'itemUsed'; side: Side; item: ItemId; slot: number }
  | { type: 'waiting'; kind: 'setup' | 'fire' | 'eject' | 'goggles' | 'santa'; secretAim: boolean }
  | { type: 'aim'; side: Side; target: Side } // only when the aim is public before the reveal
  | { type: 'reveal'; kind: 'fire' | 'eject'; shooter: Side; target: Side | null; isRock: boolean; damage: number; actionTx?: string; resolveTx?: string }
  | { type: 'peek'; isRock: boolean } // private to the player
  | { type: 'asleep'; side: Side }
  | { type: 'gameOver'; playerWon: boolean }
  | { type: 'error'; code: 'insufficientFunds' | 'relayer' | 'tx' | 'unknown'; message: string };

export interface GameBackend {
  start(): Promise<void>;
  useGoggles(queued: number[], slot: number): Promise<void>;
  useHairDryer(queued: number[], slot: number): Promise<void>;
  fire(queued: number[], atSanta: boolean): Promise<void>;
  resume(): Promise<void>; // finishes any pending reveal after a reload
  onEvent(cb: (e: GameEvent) => void): () => void;
}
