// Shared interface (lead-owned). See docs/superpowers/plans/2026-12-07-winter-wish-me.md Appendix A.
import type { ItemId, Side } from '../game/types';

export type ClipId =
  | 'A03_santaUseItem' | 'A04_santaHitRock' | 'A05_santaHitPlain' | 'A07_santaKO' | 'A08_santaVictory' | 'A09_santaIntro'
  | 'B01_aim' | 'B03_fire' | 'B04_flight' | 'B05_reload' | 'B06_eject'
  | 'C_playerUseItem' | 'C09_gogglesReveal' | 'D01_playerHitRock' | 'D02_playerHitPlain' | 'D04_playerKO';
export type LoopId =
  | 'A01_santaIdle' | 'A02_santaThinking' | 'A06_santaAsleep'
  | 'B01b_wildSpin' | 'B02_fuse' | 'C07_gogglesFog' | 'C08_hairDryer' | 'D03_playerAsleep';

export interface TableState {
  playerItems: ItemId[]; santaItems: ItemId[];
  remaining: number; remainingRocks: number;
  playerBumps: number; santaBumps: number;
}

// B05_reload uses n/r for the lineup. B06_eject (hair dryer pops the snowball out) and C09_gogglesReveal use isRock.
// Secret aim: caller stops the B01b_wildSpin loop, then plays B01_aim with opts.target to land on the target.
export interface ClipOpts { target?: Side; item?: ItemId; isRock?: boolean; slot?: number; side?: Side; n?: number; r?: number }

export interface SceneAPI {
  mount(canvas: HTMLCanvasElement): Promise<void>;
  setTable(state: TableState): void;
  play(clip: ClipId, opts?: ClipOpts): Promise<void>;
  loop(id: LoopId, opts?: ClipOpts): () => void; // returns stop()
  onItemClick(cb: (side: Side, slot: number) => void): void;
  onTargetClick(cb: (target: Side) => void): void;
  /** Optional (added Rev 2): hovered item slot with its screen position in CSS px, or null when hover ends. */
  onItemHover?(cb: (side: Side, slot: number, screen: { x: number; y: number } | null) => void): void;
  /**
   * Optional (added Rev 3): animation-timed audio cues. The scene calls cb at the exact frame a sound belongs to
   * (e.g. 'cannon.fire', 'impact.rock', 'item.musicbox.wind'), and with 'loopStart:<LoopId>' / 'loopStop:<LoopId>'
   * when a loop starts/stops. Cue names are owned by the scene (exported list in scene/cues.ts).
   */
  onCue?(cb: (cue: string, opts?: ClipOpts) => void): void;
  /** Optional (added Rev 4): Santa's head in CSS px (gingerbread health sits beside it), or null before mount. */
  santaHeadScreen?(): { x: number; y: number } | null;
  /** Optional (added Rev 4): a PNG data URL of the item's 3D model (UI icons), or null before mount. Cached. */
  itemIcon?(item: ItemId): string | null;
  /** Optional (added Rev 4): main menu framing. Santa slides to the right half, the player's mittens hide. */
  setMenuView?(on: boolean): void;
  setReducedMotion(on: boolean): void;
  dispose(): void;
}

/** Frozen factory: client/src/scene/index.ts must export `createScene: CreateScene`. */
export type CreateScene = () => SceneAPI;
