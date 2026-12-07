// Animation-timed audio cues (SceneAPI.onCue). Beats are fractions of a clip's duration, placed on the frame the
// animation code in animation.ts / itemChoreography.ts moves (item beats: t = 0.30 + 0.58 * midT, see apply()).
import type { ItemId, Side } from '../game/types';
import type { ClipId, ClipOpts, LoopId } from './types';

export const CUES = [
  'stand.spinStart', 'stand.spinStop', 'cannon.fire', 'cannon.recoil', 'cannon.fuseLight', 'snowball.whoosh',
  'impact.rock', 'impact.snow', 'bump.pop', 'player.hurt', 'player.ko', 'santa.oof', 'santa.laugh', 'santa.chuckle',
  'santa.hiccup', 'santa.ko', 'ko.thud', 'round.bell', 'reload.rattle', 'eject.pop', 'eject.reveal', 'melt.sizzle',
  'goggles.reveal', 'jingle.victory', 'jingle.defeat',
  'item.goggles.on', 'item.goggles.fog', 'item.compress.press', 'item.compress.hiss', 'item.carrot.bite',
  'item.carrot.sparkle', 'item.dryer.start', 'item.dryer.melt', 'item.dryer.stop', 'item.musicbox.wind',
  'item.musicbox.lidOpen', 'item.musicbox.lullabyStart', 'item.musicbox.lullabyStop', 'item.mitten.pull',
  'item.mitten.pack', 'item.mitten.throw', 'item.mitten.slam',
] as const;
export type Cue = (typeof CUES)[number];

export const LOOP_IDS: LoopId[] = [
  'A01_santaIdle', 'A02_santaThinking', 'A06_santaAsleep', 'B01b_wildSpin', 'B02_fuse', 'C07_gogglesFog', 'C08_hairDryer',
  'D03_playerAsleep',
];
export type LoopCue = `loopStart:${LoopId}` | `loopStop:${LoopId}`;
/** Every cue name the scene can emit. */
export const ALL_CUES: (Cue | LoopCue)[] = [
  ...CUES, ...LOOP_IDS.flatMap((id) => [`loopStart:${id}`, `loopStop:${id}`] as LoopCue[]),
];

/** A cue that ends a sustained sound: if its clip is cut short (timeout), the scene still emits it. */
export const isStopCue = (cue: string) => /(\.stop|Stop)$/.test(cue);

type Beat = [t: number, cue: Cue];
const mid = (m: number) => 0.30 + 0.58 * m; // itemChoreography action phase -> clip t

const ITEM_BEATS: Record<Side, Record<Exclude<ItemId, 0>, Beat[]>> = {
  player: {
    1: [[mid(0.42), 'item.goggles.on'], [mid(0.55), 'item.goggles.fog']],
    2: [[mid(0.45), 'item.compress.press'], [mid(0.5), 'item.compress.hiss']],
    3: [[mid(0.22), 'item.carrot.bite'], [mid(0.44), 'item.carrot.sparkle']],
    4: [[mid(0.12), 'item.dryer.start'], [mid(0.45), 'item.dryer.melt'], [0.88, 'item.dryer.stop']],
    5: [[mid(0), 'item.musicbox.wind'], [mid(0.36), 'item.musicbox.lidOpen'], [mid(0.36), 'item.musicbox.lullabyStart'], [0.88, 'item.musicbox.lullabyStop']],
    6: [[mid(0), 'item.mitten.pull'], [mid(0.25), 'item.mitten.pack'], [mid(0.6), 'item.mitten.throw'], [mid(0.904), 'item.mitten.slam']],
  },
  santa: {
    1: [[mid(0.45), 'item.goggles.on'], [mid(0.55), 'item.goggles.fog']],
    2: [[mid(0.45), 'item.compress.press'], [mid(0.5), 'item.compress.hiss']],
    3: [[mid(0.22), 'item.carrot.bite'], [mid(0.22), 'santa.hiccup'], [mid(0.44), 'item.carrot.sparkle']],
    4: [[mid(0.12), 'item.dryer.start'], [mid(0.5), 'item.dryer.melt'], [0.88, 'item.dryer.stop']],
    5: [[mid(0), 'item.musicbox.wind'], [mid(0.36), 'item.musicbox.lidOpen'], [mid(0.36), 'item.musicbox.lullabyStart'], [0.88, 'item.musicbox.lullabyStop']],
    6: [[mid(0), 'item.mitten.pull'], [mid(0.12), 'item.mitten.pack'], [mid(0.5), 'item.mitten.throw'], [mid(0.777), 'item.mitten.slam']],
  },
};

/** Cue beats of a one-shot clip, as [fraction of the clip's duration, cue], in time order. */
export function clipBeats(clip: ClipId, opts: ClipOpts = {}): Beat[] {
  switch (clip) {
    case 'B01_aim': return [[0, 'stand.spinStart'], [0.8, 'stand.spinStop']];
    case 'B03_fire': return [[0, 'cannon.fire'], [0.11, 'cannon.recoil']]; // recoil keyframe peak 0.08 s / 0.7 s
    case 'B04_flight': return [[0.03, 'snowball.whoosh'], [0.78, opts.isRock ? 'impact.rock' : 'impact.snow']];
    case 'A04_santaHitRock': return [[0, 'santa.oof'], [0.22, 'bump.pop']];
    case 'A05_santaHitPlain': return [[0.3, 'santa.hiccup']];
    case 'A07_santaKO': return [[0, 'santa.ko'], [0, 'santa.oof'], [0.72, 'ko.thud'], [0.8, 'jingle.victory']];
    case 'A08_santaVictory': return [[0, 'santa.laugh'], [0.4, 'jingle.defeat']];
    case 'B05_reload': return [[0, 'round.bell'], [0.54, 'reload.rattle'], [0.76, 'reload.rattle']]; // first / middle balls land
    case 'B06_eject': return [[0, 'eject.pop'], [0.3, 'eject.reveal'], [0.62, 'melt.sizzle']];
    case 'C09_gogglesReveal': return [[0.25, 'goggles.reveal']];
    // + 'santa.chuckle' at 0.5 unless he is asleep (emitted in animation.ts with his laugh)
    case 'D01_playerHitRock': return [[0, 'player.hurt'], [0.18, 'bump.pop']];
    case 'D04_playerKO': return [[0, 'player.ko'], [0.85, 'ko.thud']];
    case 'C_playerUseItem': return opts.item ? ITEM_BEATS.player[opts.item] : [];
    case 'A03_santaUseItem': return opts.item ? ITEM_BEATS.santa[opts.item] : [];
    default: return [];
  }
}
