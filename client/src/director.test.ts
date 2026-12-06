import { describe, expect, it } from 'vitest';
import { createDirector } from './director';
import { fakeScene, view } from './testkit';

describe('director', () => {
  it('plays B02 fuse loop until the reveal, then B03 fire and B04 flight', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene);
    d.handle({ type: 'waiting', kind: 'fire', secretAim: false });
    d.handle({ type: 'state', view: view({ phase: 'PENDING_REVEAL' }) });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 });
    await d.idle();
    const at = (s: string) => log.indexOf(s);
    expect(at('loop:B02_fuse')).toBeGreaterThanOrEqual(0);
    expect(at('stop:B02_fuse')).toBeGreaterThan(at('setTable'));
    expect(at('play:B03_fire:santa')).toBeGreaterThan(at('stop:B02_fuse'));
    expect(at('play:B04_flight:santa')).toBeGreaterThan(at('play:B03_fire:santa'));
    expect(at('play:A04_santaHitRock')).toBeGreaterThan(at('play:B04_flight:santa'));
  });

  it("santa's secret aim adds the wild spin loop; blind aim plays B01", async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene);
    d.handle({ type: 'waiting', kind: 'santa', secretAim: true });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 });
    d.handle({ type: 'aim', side: 'santa', target: 'santa' });
    await d.idle();
    expect(log).toContain('loop:B01b_wildSpin');
    expect(log).toContain('stop:B01b_wildSpin');
    expect(log).toContain('play:D02_playerHitPlain');
    expect(log).toContain('play:B01_aim:santa');
  });

  it('starts and stops sleep loops from state', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene);
    d.handle({ type: 'state', view: view({ santaAsleep: true }) });
    d.handle({ type: 'state', view: view({ santaAsleep: false }) });
    await d.idle();
    expect(log.filter((l) => l.includes('A06'))).toEqual(['loop:A06_santaAsleep', 'stop:A06_santaAsleep']);
  });

  it('player item use is not replayed (already played optimistically); santa item use is', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene);
    d.handle({ type: 'itemUsed', side: 'player', item: 2, slot: 0 });
    d.handle({ type: 'itemUsed', side: 'santa', item: 2, slot: 0 });
    await d.idle();
    expect(log).toEqual(['play:A03_santaUseItem']);
  });
});

describe('director: instant certain shot', () => {
  it('plays the reveal with no suspense loop when no waiting event precedes it', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene);
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'player', isRock: false, damage: 0 });
    d.handle({ type: 'reveal', kind: 'eject', shooter: 'player', target: null, isRock: true, damage: 0 });
    await d.idle();
    expect(log.some((l) => l.startsWith('loop:'))).toBe(false);
    expect(log).toEqual(['play:B03_fire:player', 'play:B04_flight:player', 'play:D02_playerHitPlain', 'play:B06_eject']);
  });
});

describe('director: revision 2', () => {
  it('updates the table with the new bumps right before the hit clip', async () => {
    const { scene, log } = fakeScene();
    const tables: number[] = [];
    scene.setTable = (t) => { tables.push(t.santaBumps); log.push('setTable'); };
    const d = createDirector(scene);
    d.handle({ type: 'state', view: view({ santaBumps: 1 }) });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 2 });
    await d.idle();
    expect(log.slice(-2)).toEqual(['setTable', 'play:A04_santaHitRock']);
    expect(tables).toEqual([1, 3]);
  });

  it('a clip that never resolves does not stall later events', async () => {
    const { scene, log } = fakeScene();
    scene.play = (clip) => { log.push(`play:${clip}`); return clip === 'A09_santaIntro' ? new Promise(() => {}) : Promise.resolve(); };
    const d = createDirector(scene, { clipTimeoutMs: 20 });
    d.handle({ type: 'waiting', kind: 'setup', secretAim: false });
    d.handle({ type: 'roundLoaded', round: 1, n: 3, r: 1, playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0] });
    await d.idle();
    expect(log).toEqual(['play:A09_santaIntro', 'play:B05_reload']);
  });
});
