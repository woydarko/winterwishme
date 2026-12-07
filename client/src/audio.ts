// Game audio: ElevenLabs-generated files in public/audio (see AUDIO_SOURCES.md) played on Web Audio buses.
// Game SFX are triggered only by the scene's animation cues (scene/cues.ts via scene.onCue), so they land on the
// frame the animation moves, in practice and on-chain alike. Outside the scene: UI sounds, the music bus
// (menu / match BGM via handle()) and the error blip. A tiny synth stands in for a one-shot whose file fails to load.
import type { GameEvent } from './game/types';
import type { LoopId } from './scene/types';
import type { Cue, LoopCue } from './scene/cues';

export const SFX = [
  'ui_click', 'ui_hover', 'panel_open', 'panel_close', 'cannon_fire', 'stand_spin', 'whoosh', 'snow_hit', 'rock_bonk',
  'bump_boing', 'player_hurt', 'santa_laugh', 'santa_hiccup', 'santa_yawn', 'santa_think', 'santa_oof', 'ko_thud',
  'santa_chuckle', 'reload_rattle', 'item_goggles', 'item_compress', 'item_carrot', 'melt_sizzle', 'item_musicbox',
  'item_coal_pickup', 'item_coal_press', 'peek_reveal', 'zzz_chime', 'round_bell', 'funded_chime', 'error_blip', 'victory', 'defeat',
] as const;
export type Sfx = (typeof SFX)[number];
export const LOOPS = ['fuse_loop', 'dryer_loop', 'santa_snore_loop', 'musicbox_lullaby'] as const;
export type Loop = (typeof LOOPS)[number];
export const MUSIC = ['menu_theme', 'match_bgm', 'suspense_loop'] as const;
export type Music = Exclude<(typeof MUSIC)[number], 'suspense_loop'>;
type Name = Sfx | Loop | (typeof MUSIC)[number];

/** Files under public/audio/music; everything else is in public/audio/sfx. */
const IN_MUSIC_DIR: Name[] = [...MUSIC, 'victory', 'defeat'];
export const audioPath = (n: Name) => `${IN_MUSIC_DIR.includes(n) ? 'music' : 'sfx'}/${n}`;

/** One playback: from `at` s into the file, for `dur` s, `delay` s from now; loop = whole file or [start, end] s. */
export interface Spec { n: Name; at?: number; dur?: number; gain?: number; delay?: number; loop?: true | [number, number] }

/** One-shot cue -> sound. null = covered by another cue's sound (kept explicit so every cue is mapped). */
export const CUE_SFX: Record<Cue, Spec | null> = {
  'stand.spinStart': { n: 'stand_spin', at: 0.15, dur: 0.7 },
  'stand.spinStop': { n: 'ui_click', gain: 0.8 }, // wooden clunk as the stand settles on its target
  'cannon.fire': { n: 'cannon_fire' },
  'cannon.recoil': null, // inside cannon_fire's thump
  'cannon.fuseLight': null, // the fuse channel starts on loopStart:B02_fuse
  'snowball.whoosh': { n: 'whoosh' },
  'impact.rock': { n: 'rock_bonk' },
  'impact.snow': { n: 'snow_hit' },
  'bump.pop': { n: 'bump_boing' },
  'player.hurt': { n: 'player_hurt' },
  'player.ko': null, // ends loops + music; the thud is ko.thud
  'santa.oof': { n: 'santa_oof' },
  'santa.laugh': { n: 'santa_laugh' },
  'santa.chuckle': { n: 'santa_chuckle' },
  'santa.hiccup': { n: 'santa_hiccup', gain: 0.7 },
  'santa.ko': null, // ends loops + music
  'ko.thud': { n: 'ko_thud' },
  'round.bell': { n: 'round_bell' },
  'reload.rattle': { n: 'reload_rattle' },
  'eject.pop': { n: 'whoosh', gain: 0.8 },
  'eject.reveal': { n: 'peek_reveal', gain: 0.6 },
  'melt.sizzle': { n: 'melt_sizzle' },
  'goggles.reveal': { n: 'peek_reveal' },
  'jingle.victory': { n: 'victory' },
  'jingle.defeat': { n: 'defeat' },
  'item.goggles.on': { n: 'item_goggles' },
  'item.goggles.fog': null, // item_goggles ends in the fogging hiss
  'item.compress.press': { n: 'item_compress' },
  'item.compress.hiss': null, // item_compress ends in the icy hiss
  'item.carrot.bite': { n: 'item_carrot' },
  'item.carrot.sparkle': { n: 'peek_reveal', gain: 0.6 },
  'item.dryer.start': null, // holds the dryer channel
  'item.dryer.melt': { n: 'melt_sizzle', gain: 0.8 },
  'item.dryer.stop': null, // releases the dryer channel
  'item.musicbox.wind': { n: 'item_musicbox', at: 0, dur: 0.85 }, // the crank clicks are the head of this file
  'item.musicbox.lidOpen': { n: 'ui_hover', gain: 0.7 },
  'item.musicbox.lullabyStart': null, // holds the lullaby channel
  'item.musicbox.lullabyStop': null, // releases it
  'item.coal.pickup': { n: 'item_coal_pickup' },
  'item.coal.blow': { n: 'item_coal_press', at: 0, dur: 0.42 }, // the file opens with the breath on the ember...
  'item.coal.press': { n: 'item_coal_press', at: 0.4 }, // ...then the steamy press-in at 0.4 s
};

/** Sustained sounds. Each plays while at least one holder (a scene loop or an item beat) keeps it on. */
export const CHANNELS = {
  fuse: [{ n: 'fuse_loop', loop: true }],
  dryer: [{ n: 'dryer_loop', loop: true }],
  spin: [{ n: 'stand_spin', loop: [0.35, 1.6] }], // the whirring middle of the spin, without its start/stop
  think: [{ n: 'santa_think' }],
  sleep: [{ n: 'santa_yawn' }, { n: 'santa_snore_loop', loop: true, delay: 2 }],
  dream: [{ n: 'zzz_chime' }],
  lullaby: [{ n: 'musicbox_lullaby', loop: true }],
} satisfies Record<string, Spec[]>;
export type Channel = keyof typeof CHANNELS;
export const LOOP_CHANNEL: Partial<Record<LoopId, Channel>> = {
  A02_santaThinking: 'think', A06_santaAsleep: 'sleep', B01b_wildSpin: 'spin', B02_fuse: 'fuse',
  C08_hairDryer: 'dryer', D03_playerAsleep: 'dream',
};
/** The director's suspense loops: the drum-roll layer plays while any of them runs. */
export const SUSPENSE_LOOPS: LoopId[] = ['A02_santaThinking', 'B01b_wildSpin', 'B02_fuse', 'C07_gogglesFog', 'C08_hairDryer'];
const ITEM_HOLD: Partial<Record<Cue, [Channel, boolean]>> = {
  'item.dryer.start': ['dryer', true], 'item.dryer.stop': ['dryer', false],
  'item.musicbox.lullabyStart': ['lullaby', true], 'item.musicbox.lullabyStop': ['lullaby', false],
};

export interface CueAction { play?: Spec; channel?: Channel; on?: boolean; suspense?: boolean; end?: boolean }

/** Scene cue -> what the mixer does. Pure, so it is testable without an AudioContext. */
export function actionFor(cue: Cue | LoopCue | string): CueAction {
  const m = /^loop(Start|Stop):(.+)$/.exec(cue);
  if (m) {
    const id = m[2] as LoopId, on = m[1] === 'Start';
    return { channel: LOOP_CHANNEL[id], on, suspense: SUSPENSE_LOOPS.includes(id) ? on : undefined };
  }
  const hold = ITEM_HOLD[cue as Cue];
  if (hold) return { channel: hold[0], on: hold[1] };
  return { play: CUE_SFX[cue as Cue] ?? undefined, end: cue === 'santa.ko' || cue === 'player.ko' };
}

const VOL = { master: 0.8, music: 0.45, duck: 0.3, sfx: 1 };

export function createAudio(base = `${import.meta.env.BASE_URL}audio/`) {
  let ctx: AudioContext | null = null;
  let master: GainNode, musicBus: GainNode, duck: GainNode, sfxBus: GainNode, suspense: GainNode;
  let muted = false;
  let wantMusic: Music | null = null;
  let playing: { name: Music; stop(): void } | null = null;
  let suspenseOn = false, suspenseStarted = false, suspenseHolders = 0;
  const held = new Map<Channel, { count: number; stops: (() => void)[] }>();

  // Preload on the title screen: fetch every file now, decode once the context exists (first gesture).
  const ext = typeof Audio !== 'undefined' && new Audio().canPlayType('audio/ogg; codecs=opus') ? 'ogg' : 'mp3';
  const bytes = new Map<Name, Promise<ArrayBuffer | null>>();
  for (const n of [...SFX, ...LOOPS, ...MUSIC] as Name[]) {
    bytes.set(n, fetch(`${base}${audioPath(n)}.${ext}`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
  }
  const decoded = new Map<Name, Promise<AudioBuffer | null>>();
  const buffer = (n: Name) => {
    if (!decoded.has(n)) decoded.set(n, bytes.get(n)!.then((b) => (b ? ctx!.decodeAudioData(b) : null)).catch(() => null));
    return decoded.get(n)!;
  };

  /** Browsers allow audio only after a user gesture: call from the first click. */
  function unlock() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : VOL.master;
      master.connect(ctx.destination);
      sfxBus = ctx.createGain();
      sfxBus.gain.value = VOL.sfx;
      musicBus = ctx.createGain();
      musicBus.gain.value = VOL.music;
      duck = ctx.createGain();
      suspense = ctx.createGain();
      suspense.gain.value = 0;
      sfxBus.connect(master);
      musicBus.connect(master);
      duck.connect(musicBus);
      suspense.connect(musicBus);
      for (const n of bytes.keys()) void buffer(n); // decode everything up front
      const n = wantMusic;
      wantMusic = null;
      music(n);
    }
    void ctx.resume();
  }

  /** Starts a buffer on a bus; the returned stop() fades it out, even if it has not started yet. */
  function start(s: Spec, bus: AudioNode, fadeIn = 0, onMissing?: () => void) {
    const c = ctx!;
    const { at = 0, dur, gain = 1, loop } = s;
    const g = c.createGain();
    g.gain.value = gain;
    g.connect(bus);
    let src: AudioBufferSourceNode | null = null, stopped = false;
    const t0 = c.currentTime + (s.delay ?? 0);
    void buffer(s.n).then((b) => {
      if (stopped) return;
      if (!b) return onMissing?.();
      src = c.createBufferSource();
      src.buffer = b;
      src.loop = !!loop;
      if (Array.isArray(loop)) [src.loopStart, src.loopEnd] = loop;
      src.connect(g);
      const t = Math.max(t0, c.currentTime);
      if (fadeIn) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + fadeIn); }
      if (dur) g.gain.setTargetAtTime(0, t + dur - 0.08, 0.03); // soft end for a cut-out segment
      src.start(t, Array.isArray(loop) ? loop[0] : at, loop ? undefined : dur);
    });
    return () => {
      stopped = true;
      if (!src) return;
      g.gain.cancelScheduledValues(c.currentTime);
      g.gain.setTargetAtTime(0, c.currentTime, 0.06);
      src.stop(c.currentTime + 0.4);
    };
  }

  function playSpec(s: Spec) {
    if (ctx) start(s, sfxBus, 0, () => synth(s.n as Sfx, s.delay ?? 0));
  }
  /** UI sounds (clicks, panels, funded chime); game SFX come only from cue(). */
  const play = (n: Sfx) => playSpec({ n });

  function hold(ch: Channel, on: boolean) {
    const h = held.get(ch) ?? { count: 0, stops: [] };
    held.set(ch, h);
    if (on && h.count++ === 0 && ctx) h.stops = CHANNELS[ch].map((s: Spec) => start(s, sfxBus, 0.05));
    if (!on && h.count > 0 && --h.count === 0) { h.stops.forEach((f) => f()); h.stops = []; }
  }

  /** Stops every sustained sound and the drum roll (game over, quit, new match). */
  function stopLoops() {
    for (const h of held.values()) { h.stops.forEach((f) => f()); h.stops = []; h.count = 0; }
    suspenseHolders = 0;
    setSuspense(false);
  }

  /** Animation cue from the scene (SceneAPI.onCue): the only trigger for game SFX. */
  function cue(name: string) {
    const a = actionFor(name);
    if (a.end) { stopLoops(); music(null); }
    if (a.channel) hold(a.channel, !!a.on);
    if (a.suspense !== undefined) {
      suspenseHolders = Math.max(0, suspenseHolders + (a.suspense ? 1 : -1));
      setSuspense(suspenseHolders > 0);
    }
    if (a.play) playSpec(a.play);
  }

  /** Switches the background track with a short crossfade; null stops it. Remembered until unlock. */
  function music(n: Music | null) {
    if (wantMusic === n) return;
    wantMusic = n;
    if (!ctx) return;
    playing?.stop();
    playing = n ? { name: n, stop: start({ n, loop: true }, duck, 1.5) } : null;
  }

  /** Drum roll layer while the director's suspense loops run; it ducks the background music. */
  function setSuspense(on: boolean) {
    if (!ctx || on === suspenseOn) return;
    suspenseOn = on;
    if (on && !suspenseStarted) { suspenseStarted = true; start({ n: 'suspense_loop', loop: true }, suspense); }
    const t = ctx.currentTime;
    suspense.gain.setTargetAtTime(on ? 1 : 0, t, on ? 0.4 : 0.15);
    duck.gain.setTargetAtTime(on ? VOL.duck : 1, t, 0.3);
  }

  // --- Fallback synth (only when a file failed to load) ---
  function tone(type: OscillatorType, from: number, to: number, dur: number, vol = 0.4, delay = 0) {
    const t = ctx!.currentTime + delay;
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(sfxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const arp = (notes: number[], step: number, dur: number, d: number) => notes.forEach((f, i) => tone('triangle', f, f, dur, 0.15, d + i * step));
  const SYNTH: Partial<Record<Sfx, (d: number) => void>> = {
    cannon_fire: (d) => tone('sine', 140, 50, 0.3, 0.5, d),
    rock_bonk: (d) => { tone('square', 520, 180, 0.18, 0.25, d); tone('sine', 900, 300, 0.12, 0.3, d); },
    bump_boing: (d) => tone('triangle', 220, 660, 0.5, 0.25, d),
    snow_hit: (d) => tone('sine', 300, 120, 0.2, 0.2, d),
    round_bell: (d) => tone('sine', 1320, 1320, 0.6, 0.2, d),
    reload_rattle: (d) => arp([392, 523, 659], 0.09, 0.15, d),
    victory: (d) => arp([523, 659, 784, 1047], 0.16, 0.3, d),
    defeat: (d) => arp([392, 370, 349, 262], 0.2, 0.35, d),
    error_blip: (d) => { tone('sine', 300, 300, 0.08, 0.2, d); tone('sine', 220, 220, 0.1, 0.2, d + 0.1); },
  };
  const synth = (n: Sfx, d: number) => (SYNTH[n] ?? ((t: number) => tone('triangle', 880, 1320, 0.08, 0.1, t)))(d);

  /** Backend events drive only the music bus and the error blip; game SFX follow the animation (cue). */
  function handle(e: GameEvent) {
    if (e.type === 'state' && (e.view.phase === 'AWAIT_PLAYER' || e.view.phase === 'PENDING_REVEAL')) music('match_bgm');
    if (e.type === 'error') play('error_blip');
  }

  return {
    unlock,
    handle,
    cue,
    play,
    music,
    stopLoops,
    setMuted(on: boolean) {
      muted = on;
      if (ctx) master.gain.setTargetAtTime(on ? 0 : VOL.master, ctx.currentTime, 0.05);
    },
  };
}
