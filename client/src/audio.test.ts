import { describe, expect, it } from 'vitest';
import { cuesFor } from './audio';

describe('audio cues', () => {
  it('a rock hit: cannon, bonk, boing; the fuse stops', () => {
    expect(cuesFor({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 }))
      .toEqual({ stop: ['fuse', 'whirr'], play: ['poomf', 'bonk', 'boing'] });
  });
  it('plain snow: cannon and fwump', () => {
    expect(cuesFor({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 }).play).toEqual(['poomf', 'fwump']);
  });
  it('waits start the fuse hiss (hair dryer whirr for ejects), setup has none', () => {
    expect(cuesFor({ type: 'waiting', kind: 'fire', secretAim: false })).toEqual({ loop: 'fuse' });
    expect(cuesFor({ type: 'waiting', kind: 'eject', secretAim: false })).toEqual({ loop: 'whirr' });
    expect(cuesFor({ type: 'waiting', kind: 'setup', secretAim: false })).toEqual({});
  });
  it('errors and game over stop loops', () => {
    expect(cuesFor({ type: 'error', code: 'tx', message: '' }).stop).toEqual(['fuse', 'whirr']);
    expect(cuesFor({ type: 'gameOver', playerWon: true })).toEqual({ stop: ['fuse', 'whirr'], play: ['win'] });
  });
});
