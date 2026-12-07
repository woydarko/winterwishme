import { afterEach, describe, expect, it, vi } from 'vitest';
import { actionFor, audioPath, CHANNELS, createAudio, CUE_SFX, LOOP_CHANNEL, LOOPS, MUSIC, SFX } from './audio';
import { ALL_CUES, clipBeats, CUES, isStopCue, LOOP_IDS } from './scene/cues';
import { createDirector } from './director';
import { fakeAudio, fakeScene, view } from './testkit';
import type { ClipId, ClipOpts } from './scene/types';
import type { ItemId, Side } from './game/types';

const CLIPS: ClipId[] = [
  'A03_santaUseItem', 'A04_santaHitRock', 'A05_santaHitPlain', 'A07_santaKO', 'A08_santaVictory', 'A09_santaIntro',
  'B01_aim', 'B03_fire', 'B04_flight', 'B05_reload', 'B06_eject', 'C_playerUseItem', 'C09_gogglesReveal',
  'D01_playerHitRock', 'D02_playerHitPlain', 'D04_playerKO',
];
const ITEMS = [1, 2, 3, 4, 5, 6] as ItemId[];
/** Every clip with every option that changes its beats. */
const allClipRuns = (): [ClipId, ClipOpts][] => CLIPS.flatMap((c) =>
  c === 'C_playerUseItem' || c === 'A03_santaUseItem' ? ITEMS.map((item) => [c, { item }] as [ClipId, ClipOpts])
    : c === 'B04_flight' ? [[c, { isRock: true }], [c, { isRock: false }]] : [[c, {}]]);

afterEach(() => vi.unstubAllGlobals());

describe('cue -> sound mapping', () => {
  it('maps every scene cue explicitly, to a file that exists in the bank', () => {
    const names = new Set<string>([...SFX, ...LOOPS]);
    for (const cue of CUES) {
      expect(cue in CUE_SFX, cue).toBe(true);
      const s = CUE_SFX[cue];
      if (s) expect(names.has(s.n), `${cue} -> ${s.n}`).toBe(true);
    }
    for (const specs of Object.values(CHANNELS)) for (const s of specs) expect(names.has(s.n), s.n).toBe(true);
  });
  it('impacts: rock BONK vs snow fwump; flight whoosh; fire poomf', () => {
    expect(actionFor('impact.rock').play?.n).toBe('rock_bonk');
    expect(actionFor('impact.snow').play?.n).toBe('snow_hit');
    expect(actionFor('snowball.whoosh').play?.n).toBe('whoosh');
    expect(actionFor('cannon.fire').play?.n).toBe('cannon_fire');
    expect(clipBeats('B04_flight', { isRock: true }).map((b) => b[1])).toEqual(['snowball.whoosh', 'impact.rock']);
    expect(clipBeats('B04_flight', { isRock: false }).map((b) => b[1])).toEqual(['snowball.whoosh', 'impact.snow']);
  });
  it('KO ends every loop and the match music', () => {
    expect(actionFor('santa.ko').end).toBe(true);
    expect(actionFor('player.ko').end).toBe(true);
  });
  it('music box: wind clicks, then the lullaby channel from lid open to consume', () => {
    for (const side of ['player', 'santa'] as Side[]) {
      const clip = side === 'player' ? 'C_playerUseItem' : 'A03_santaUseItem';
      const beats = Object.fromEntries(clipBeats(clip, { item: 5 }).map(([t, c]) => [c, t]));
      expect(beats['item.musicbox.wind']).toBeLessThan(beats['item.musicbox.lullabyStart']);
      expect(beats['item.musicbox.lullabyStart']).toBe(beats['item.musicbox.lidOpen']);
      expect(beats['item.musicbox.lullabyStop']).toBeGreaterThan(beats['item.musicbox.lullabyStart']);
    }
    expect(actionFor('item.musicbox.lullabyStart')).toEqual({ channel: 'lullaby', on: true });
    expect(CHANNELS.lullaby[0]).toMatchObject({ n: 'musicbox_lullaby', loop: true });
  });
  it('beats sit inside their clip, in time order, and name known cues', () => {
    for (const [clip, opts] of allClipRuns()) {
      const ts = clipBeats(clip, opts).map(([t, c]) => {
        expect(ALL_CUES, c).toContain(c);
        return t;
      });
      expect(ts.every((t) => t >= 0 && t <= 1), clip).toBe(true);
      expect([...ts].sort((a, b) => a - b), clip).toEqual(ts);
    }
  });
});

describe('every sustained sound has a stop path', () => {
  it('each loopStart has a matching loopStop that releases the same channel and drum roll', () => {
    for (const id of LOOP_IDS) {
      const on = actionFor(`loopStart:${id}`), off = actionFor(`loopStop:${id}`);
      expect(off.channel, id).toBe(on.channel);
      expect(on.channel === undefined || (on.on === true && off.on === false), id).toBe(true);
      expect(off.suspense, id).toBe(on.suspense === undefined ? undefined : false);
    }
    expect(LOOP_CHANNEL.A06_santaAsleep).toBe('sleep');
  });
  it('a clip that holds a channel releases it later in the same clip with a stop cue', () => {
    for (const [clip, opts] of allClipRuns()) {
      const beats = clipBeats(clip, opts);
      beats.forEach(([t, c]) => {
        const a = actionFor(c);
        if (!a.channel || !a.on) return;
        const stop = beats.find(([t2, c2]) => t2 > t && actionFor(c2).channel === a.channel && actionFor(c2).on === false);
        expect(stop && isStopCue(stop[1]), `${clip} ${c}`).toBeTruthy();
      });
    }
  });
});

describe('mixer driven by the scene', () => {
  function rig() {
    const a = fakeAudio();
    const { scene, emit } = fakeScene();
    const audio = createAudio('/audio/');
    audio.unlock();
    scene.onCue!((c) => audio.cue(c));
    return { ...a, scene, emit, audio };
  }

  it('the snore stops exactly when the scene stops the sleep loop', async () => {
    const { scene, audio, playing, flush } = rig();
    const director = createDirector(scene);
    director.handle({ type: 'state', view: view({ santaAsleep: true }) });
    await director.idle();
    await flush();
    expect(playing('santa_snore_loop')).toBe(true);
    expect(playing('santa_yawn')).toBe(true);
    director.handle({ type: 'state', view: view({ santaAsleep: false }) });
    await director.idle();
    expect(playing('santa_snore_loop')).toBe(false);
    expect(playing('santa_yawn')).toBe(false);
    void audio;
  });

  it('no SFX from backend events: only scene cues play them', async () => {
    const { audio, sources, flush } = rig();
    audio.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 });
    audio.handle({ type: 'asleep', side: 'santa' });
    await flush();
    expect(sources.map((s) => s.name).filter((n) => n !== 'match_bgm')).toEqual([]);
  });

  it('suspense loops: fuse sound and drum roll stop with the director clearing suspense', async () => {
    const { scene, playing, flush } = rig();
    const director = createDirector(scene);
    director.handle({ type: 'waiting', kind: 'santa', secretAim: true });
    await director.idle();
    await flush();
    expect(playing('fuse_loop')).toBe(true);
    expect(playing('stand_spin')).toBe(true);
    expect(playing('suspense_loop')).toBe(true); // started once, then gated by its gain
    director.handle({ type: 'state', view: view({ phase: 'AWAIT_PLAYER' }) });
    await director.idle();
    expect(playing('fuse_loop')).toBe(false);
    expect(playing('stand_spin')).toBe(false);
    expect(playing('santa_think')).toBe(false);
  });

  it('the dryer plays while either the use clip or the waiting loop holds it', async () => {
    const { emit, playing, flush } = rig();
    emit('item.dryer.start');
    emit('loopStart:C08_hairDryer');
    await flush();
    emit('item.dryer.stop');
    expect(playing('dryer_loop')).toBe(true);
    emit('loopStop:C08_hairDryer');
    expect(playing('dryer_loop')).toBe(false);
  });

  it('KO and stopLoops() cut every sustained sound', async () => {
    const { emit, audio, playing, flush } = rig();
    emit('loopStart:B02_fuse');
    emit('item.musicbox.lullabyStart');
    await flush();
    expect(playing('musicbox_lullaby')).toBe(true);
    emit('santa.ko');
    expect(playing('fuse_loop') || playing('musicbox_lullaby')).toBe(false);
    emit('loopStart:A06_santaAsleep');
    await flush();
    audio.stopLoops();
    expect(playing('santa_snore_loop')).toBe(false);
  });
});

describe('files', () => {
  it('every sound name has its ogg and mp3 file', () => {
    const files = Object.keys(import.meta.glob('../public/audio/**/*.{ogg,mp3}', { query: '?url' }));
    for (const n of [...SFX, ...LOOPS, ...MUSIC]) {
      for (const ext of ['ogg', 'mp3']) expect(files).toContain(`../public/audio/${audioPath(n)}.${ext}`);
    }
  });
});
