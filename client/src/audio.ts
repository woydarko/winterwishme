// Web Audio: every sound is synthesized at runtime (no files, nothing to license). See AUDIO_SOURCES.md.
import type { GameEvent } from './game/types';

type Cue = 'poomf' | 'bonk' | 'boing' | 'fwump' | 'melt' | 'sparkle' | 'peek' | 'snore' | 'reload' | 'win' | 'lose';
type Loop = 'fuse' | 'whirr';
const LOOPS: Loop[] = ['fuse', 'whirr'];

/** GameEvent -> what to play. Pure, so it is testable without an AudioContext. */
export function cuesFor(e: GameEvent): { play?: Cue[]; loop?: Loop; stop?: Loop[] } {
  switch (e.type) {
    case 'waiting':
      return e.kind === 'eject' ? { loop: 'whirr' } : e.kind === 'fire' || e.kind === 'santa' ? { loop: 'fuse' } : {};
    case 'reveal':
      if (e.kind === 'eject') return { stop: LOOPS, play: ['melt'] };
      return { stop: LOOPS, play: e.isRock ? ['poomf', 'bonk', 'boing'] : ['poomf', 'fwump'] };
    case 'itemUsed': return { play: ['sparkle'] };
    case 'peek': return { play: ['peek'] };
    case 'asleep': return { play: ['snore'] };
    case 'roundLoaded': return { play: ['reload'] };
    case 'gameOver': return { stop: LOOPS, play: [e.playerWon ? 'win' : 'lose'] };
    case 'error': return { stop: LOOPS };
    default: return {};
  }
}

export function createAudio() {
  let ctx: AudioContext | null = null;
  let out: GainNode;
  let muted = false;
  const loops = new Map<Loop, () => void>();

  /** Browsers allow audio only after a user gesture: call from the first click. */
  function unlock() {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createGain();
      out.gain.value = muted ? 0 : 0.5;
      out.connect(ctx.destination);
    }
    void ctx.resume();
  }

  function tone(type: OscillatorType, from: number, to: number, dur: number, vol = 0.4, delay = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur: number, freq: number, vol = 0.4, delay = 0, loop = false) {
    if (!ctx) return () => {};
    const t = ctx.currentTime + delay;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = buf;
    src.loop = loop;
    f.type = 'bandpass';
    f.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    if (!loop) g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    if (!loop) src.stop(t + dur + 0.02);
    return () => { g.gain.setTargetAtTime(0, ctx!.currentTime, 0.08); src.stop(ctx!.currentTime + 0.4); };
  }

  const SOUNDS: Record<Cue, () => void> = {
    poomf: () => { noise(0.35, 180, 0.6); tone('sine', 140, 50, 0.3, 0.5); },
    fwump: () => noise(0.4, 900, 0.35, 0.25),
    bonk: () => { tone('square', 520, 180, 0.18, 0.25, 0.25); tone('sine', 900, 300, 0.12, 0.3, 0.25); },
    boing: () => tone('triangle', 220, 660, 0.5, 0.25, 0.45),
    melt: () => { noise(0.6, 2500, 0.15); tone('sine', 600, 200, 0.6, 0.12); },
    sparkle: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone('triangle', f, f, 0.12, 0.12, i * 0.06)),
    peek: () => tone('sine', 1200, 1800, 0.15, 0.15),
    snore: () => { tone('sawtooth', 70, 55, 0.9, 0.12); tone('sawtooth', 60, 80, 0.7, 0.1, 1.0); },
    reload: () => [392, 523, 659].forEach((f, i) => tone('triangle', f, f, 0.15, 0.15, i * 0.09)),
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.3, 0.2, i * 0.16)),
    lose: () => [392, 370, 349, 262].forEach((f, i) => tone('triangle', f, f * 0.98, 0.35, 0.2, i * 0.2)),
  };
  const LOOP_SOUNDS: Record<Loop, () => () => void> = {
    fuse: () => noise(1, 5000, 0.08, 0, true),
    whirr: () => noise(1, 1400, 0.1, 0, true),
  };

  function handle(e: GameEvent) {
    if (!ctx) return;
    const c = cuesFor(e);
    c.stop?.forEach((l) => { loops.get(l)?.(); loops.delete(l); });
    if (c.loop && !loops.has(c.loop)) loops.set(c.loop, LOOP_SOUNDS[c.loop]());
    c.play?.forEach((p) => SOUNDS[p]());
  }

  return {
    unlock,
    handle,
    setMuted(on: boolean) {
      muted = on;
      if (ctx) out.gain.setTargetAtTime(on ? 0 : 0.5, ctx.currentTime, 0.05);
    },
  };
}
