// Game audio: ElevenLabs-generated files in public/audio (see AUDIO_SOURCES.md) played on Web Audio buses.
// A tiny synth stands in for any one-shot whose file fails to load.
import type { GameEvent, ItemId } from './game/types';

export const SFX = [
  'ui_click', 'ui_hover', 'panel_open', 'panel_close', 'cannon_fire', 'stand_spin', 'whoosh', 'snow_hit', 'rock_bonk',
  'bump_boing', 'player_hurt', 'santa_laugh', 'santa_hiccup', 'santa_yawn', 'santa_think', 'santa_oof', 'ko_thud',
  'santa_chuckle', 'reload_rattle', 'item_goggles', 'item_compress', 'item_carrot', 'melt_sizzle', 'item_musicbox',
  'item_mitten', 'peek_reveal', 'zzz_chime', 'round_bell', 'funded_chime', 'error_blip', 'victory', 'defeat',
] as const;
export type Sfx = (typeof SFX)[number];
export const LOOPS = ['fuse_loop', 'dryer_loop', 'santa_snore_loop'] as const;
export type Loop = (typeof LOOPS)[number];
export const MUSIC = ['menu_theme', 'match_bgm', 'suspense_loop'] as const;
export type Music = Exclude<(typeof MUSIC)[number], 'suspense_loop'>;
type Name = Sfx | Loop | (typeof MUSIC)[number];

/** Files under public/audio/music; everything else is in public/audio/sfx. */
const IN_MUSIC_DIR: Name[] = [...MUSIC, 'victory', 'defeat'];
export const audioPath = (n: Name) => `${IN_MUSIC_DIR.includes(n) ? 'music' : 'sfx'}/${n}`;

export const ITEM_SFX: Record<Exclude<ItemId, 0>, Sfx | Loop> = {
  1: 'item_goggles', 2: 'item_compress', 3: 'item_carrot', 4: 'dryer_loop', 5: 'item_musicbox', 6: 'item_mitten',
};

/** Seconds after the event at which a sound starts, so a shot reads as fire -> flight -> impact -> reaction. */
const AT: Partial<Record<Sfx | Loop, number>> = {
  whoosh: 0.1, snow_hit: 0.35, rock_bonk: 0.35, bump_boing: 0.6, santa_oof: 0.45, player_hurt: 0.45,
  santa_chuckle: 1.1, santa_hiccup: 0.9, santa_snore_loop: 1.8, ko_thud: 0.3, santa_laugh: 0.7, victory: 1.2, defeat: 1.2,
};

export interface Cues { play?: Sfx[]; loop?: Loop; stop?: Loop[]; music?: Music | null; suspense?: boolean }
const SHOT_LOOPS: Loop[] = ['fuse_loop', 'dryer_loop'];

/** GameEvent -> what to play. Pure, so it is testable without an AudioContext. */
export function cuesFor(e: GameEvent): Cues {
  switch (e.type) {
    case 'state': return e.view.phase === 'AWAIT_PLAYER' || e.view.phase === 'PENDING_REVEAL' ? { music: 'match_bgm' } : {};
    case 'roundLoaded': return { music: 'match_bgm', play: ['round_bell', 'reload_rattle'] };
    case 'waiting':
      if (e.kind === 'setup') return {};
      if (e.kind === 'eject') return { loop: 'dryer_loop', suspense: true };
      if (e.kind === 'goggles') return { suspense: true };
      if (e.kind === 'santa') return { loop: 'fuse_loop', suspense: true, stop: ['santa_snore_loop'], play: e.secretAim ? ['santa_think', 'stand_spin'] : ['santa_think'] };
      return e.secretAim ? { loop: 'fuse_loop', suspense: true, play: ['stand_spin'] } : { loop: 'fuse_loop', suspense: true };
    case 'aim': return { play: ['stand_spin'] };
    case 'reveal': {
      const calm = { stop: e.shooter === 'santa' ? [...SHOT_LOOPS, 'santa_snore_loop' as const] : SHOT_LOOPS, suspense: false };
      if (e.kind === 'eject') return { ...calm, play: ['melt_sizzle'] };
      const play: Sfx[] = ['cannon_fire', 'whoosh'];
      if (e.isRock) {
        play.push('rock_bonk', 'bump_boing', e.target === 'santa' ? 'santa_oof' : 'player_hurt');
        if (e.shooter === 'santa' && e.target === 'player') play.push('santa_chuckle');
      } else {
        play.push('snow_hit');
        if (e.shooter === 'santa' && e.target === 'santa') play.push('santa_hiccup');
      }
      return { ...calm, play };
    }
    case 'itemUsed': {
      if (e.item === 0) return {};
      const s = ITEM_SFX[e.item];
      return s === 'dryer_loop' ? { loop: s } : { play: [s as Sfx] };
    }
    case 'peek': return { play: ['peek_reveal'] };
    case 'asleep': return e.side === 'santa' ? { play: ['santa_yawn'], loop: 'santa_snore_loop' } : { play: ['zzz_chime'] };
    case 'gameOver': return {
      stop: [...LOOPS], suspense: false, music: null,
      play: e.playerWon ? ['santa_oof', 'ko_thud', 'victory'] : ['ko_thud', 'santa_laugh', 'defeat'],
    };
    case 'error': return { stop: SHOT_LOOPS, suspense: false, play: ['error_blip'] };
    default: return {};
  }
}

const VOL = { master: 0.8, music: 0.45, duck: 0.3, sfx: 1 };

export function createAudio(base = `${import.meta.env.BASE_URL}audio/`) {
  let ctx: AudioContext | null = null;
  let master: GainNode, musicBus: GainNode, duck: GainNode, sfxBus: GainNode, suspense: GainNode;
  let muted = false;
  let wantMusic: Music | null = null;
  let playing: { name: Music; stop(): void } | null = null;
  let suspenseOn = false, suspenseStarted = false;
  const loops = new Map<Loop, () => void>();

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

  /** Starts a buffer (looped or not) on a bus; the returned stop() fades it out, even if it has not started yet. */
  function start(n: Name, bus: AudioNode, loop: boolean, delay = 0, fadeIn = 0, onMissing?: () => void) {
    const c = ctx!;
    const g = c.createGain();
    g.connect(bus);
    let src: AudioBufferSourceNode | null = null, stopped = false;
    const at = c.currentTime + delay;
    void buffer(n).then((b) => {
      if (stopped) return;
      if (!b) return onMissing?.();
      src = c.createBufferSource();
      src.buffer = b;
      src.loop = loop;
      src.connect(g);
      const t = Math.max(at, c.currentTime);
      if (fadeIn) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + fadeIn); }
      src.start(t);
    });
    return () => {
      stopped = true;
      if (!src) return;
      g.gain.cancelScheduledValues(c.currentTime);
      g.gain.setTargetAtTime(0, c.currentTime, 0.15);
      src.stop(c.currentTime + 0.8);
    };
  }

  function play(n: Sfx) {
    if (!ctx) return;
    start(n, sfxBus, false, AT[n] ?? 0, 0, () => synth(n, AT[n] ?? 0));
  }

  /** Switches the background track with a short crossfade; null stops it. Remembered until unlock. */
  function music(n: Music | null) {
    if (wantMusic === n) return;
    wantMusic = n;
    if (!ctx) return;
    playing?.stop();
    playing = n ? { name: n, stop: start(n, duck, true, 0, 1.5) } : null;
  }

  /** Drum roll layer for reveals; it ducks the background music while it plays. */
  function setSuspense(on: boolean) {
    if (!ctx || on === suspenseOn) return;
    suspenseOn = on;
    if (on && !suspenseStarted) { suspenseStarted = true; start('suspense_loop', suspense, true); }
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

  function handle(e: GameEvent) {
    const c = cuesFor(e);
    if (c.music !== undefined) music(c.music);
    if (!ctx) return;
    c.stop?.forEach((l) => { loops.get(l)?.(); loops.delete(l); });
    if (c.loop && !loops.has(c.loop)) loops.set(c.loop, start(c.loop, sfxBus, true, AT[c.loop] ?? 0, 0.2));
    if (c.suspense !== undefined) setSuspense(c.suspense);
    c.play?.forEach(play);
  }

  return {
    unlock,
    handle,
    play,
    music,
    setMuted(on: boolean) {
      muted = on;
      if (ctx) master.gain.setTargetAtTime(on ? 0 : VOL.master, ctx.currentTime, 0.05);
    },
  };
}
