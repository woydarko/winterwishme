import { describe, expect, it } from 'vitest';
import { audioPath, cuesFor, ITEM_SFX, LOOPS, MUSIC, SFX } from './audio';
import type { GameEvent, ItemId, Side } from './game/types';

const view = (phase: 'IDLE' | 'AWAIT_PLAYER' | 'PENDING_REVEAL' | 'OVER') => ({
  playerBumps: 0, santaBumps: 0, remaining: 0, remainingRocks: 0, round: 1, playerItems: [], santaItems: [],
  playerAsleep: false, santaAsleep: false, turn: 'player', phase, nonce: 0, mittenArmed: false, flipped: false, pendingKind: 'NONE',
}) as unknown as Extract<GameEvent, { type: 'state' }>['view'];

describe('audio cues', () => {
  it('a rock hit on Santa: cannon, flight, bonk, boing, oof; fuse and drum roll stop', () => {
    expect(cuesFor({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 }))
      .toEqual({ stop: ['fuse_loop', 'dryer_loop'], suspense: false, play: ['cannon_fire', 'whoosh', 'rock_bonk', 'bump_boing', 'santa_oof'] });
  });
  it('Santa bonks the player: player groans, Santa chuckles, his snore stops', () => {
    const c = cuesFor({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: true, damage: 2 });
    expect(c.play).toEqual(['cannon_fire', 'whoosh', 'rock_bonk', 'bump_boing', 'player_hurt', 'santa_chuckle']);
    expect(c.stop).toContain('santa_snore_loop');
  });
  it('plain snow: fwump (Santa hiccups after blasting himself)', () => {
    expect(cuesFor({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'player', isRock: false, damage: 0 }).play)
      .toEqual(['cannon_fire', 'whoosh', 'snow_hit']);
    expect(cuesFor({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'santa', isRock: false, damage: 0 }).play).toContain('santa_hiccup');
  });
  it('waits start a loop and the drum roll; setup has none', () => {
    expect(cuesFor({ type: 'waiting', kind: 'fire', secretAim: false })).toEqual({ loop: 'fuse_loop', suspense: true });
    expect(cuesFor({ type: 'waiting', kind: 'eject', secretAim: false })).toEqual({ loop: 'dryer_loop', suspense: true });
    expect(cuesFor({ type: 'waiting', kind: 'santa', secretAim: true }).play).toEqual(['santa_think', 'stand_spin']);
    expect(cuesFor({ type: 'waiting', kind: 'setup', secretAim: false })).toEqual({});
  });
  it('music: match BGM on load and during play, stops at game over with a jingle', () => {
    expect(cuesFor({ type: 'roundLoaded', round: 1, n: 6, r: 2, playerItems: [], santaItems: [] }).music).toBe('match_bgm');
    expect(cuesFor({ type: 'state', view: view('AWAIT_PLAYER') }).music).toBe('match_bgm');
    expect(cuesFor({ type: 'state', view: view('OVER') })).toEqual({});
    expect(cuesFor({ type: 'gameOver', playerWon: true })).toMatchObject({ music: null, suspense: false, stop: [...LOOPS] });
    expect(cuesFor({ type: 'gameOver', playerWon: true }).play).toContain('victory');
    expect(cuesFor({ type: 'gameOver', playerWon: false }).play).toContain('defeat');
  });
  it('errors stop shot loops and blip', () => {
    expect(cuesFor({ type: 'error', code: 'tx', message: '' })).toEqual({ stop: ['fuse_loop', 'dryer_loop'], suspense: false, play: ['error_blip'] });
  });
  it('every item used by either side makes a sound', () => {
    for (const side of ['player', 'santa'] as Side[]) {
      for (const item of [1, 2, 3, 4, 5, 6] as const) {
        const c = cuesFor({ type: 'itemUsed', side, item: item as ItemId, slot: 0 });
        expect([...(c.play ?? []), c.loop].filter(Boolean)).toEqual([ITEM_SFX[item]]);
      }
    }
  });
  it('every non-state event maps to a sound', () => {
    const events: GameEvent[] = [
      { type: 'roundLoaded', round: 1, n: 6, r: 2, playerItems: [], santaItems: [] },
      { type: 'itemUsed', side: 'player', item: 1, slot: 0 },
      { type: 'waiting', kind: 'goggles', secretAim: false },
      { type: 'aim', side: 'santa', target: 'player' },
      { type: 'reveal', kind: 'eject', shooter: 'player', target: null, isRock: false, damage: 0 },
      { type: 'peek', isRock: true },
      { type: 'asleep', side: 'santa' }, { type: 'asleep', side: 'player' },
      { type: 'gameOver', playerWon: false },
    ];
    for (const e of events) {
      const c = cuesFor(e);
      expect(c.play?.length || c.loop || c.suspense, e.type).toBeTruthy();
    }
  });
  it('every sound name has its ogg and mp3 file', () => {
    const files = Object.keys(import.meta.glob('../public/audio/**/*.{ogg,mp3}', { query: '?url' }));
    for (const n of [...SFX, ...LOOPS, ...MUSIC]) {
      for (const ext of ['ogg', 'mp3']) expect(files).toContain(`../public/audio/${audioPath(n)}.${ext}`);
    }
  });
});
