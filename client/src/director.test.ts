import { describe, expect, it, vi } from 'vitest';
import { BEATS, createDirector, createWaitEstimate } from './director';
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

describe('director: turn banners (owner playtest)', () => {
  const zero = { bannerMs: 0, santaHoldMs: 0, playerHoldMs: 0 };
  function setup(beats = zero) {
    const { scene, log } = fakeScene();
    const d = createDirector(scene, { announce: (t) => log.push(`banner:${t}`), beats });
    return { d, log };
  }
  const banners = (log: string[]) => log.filter((l) => l.startsWith('banner:'));

  it('reload announces the round, then "Your turn" after the lineup', async () => {
    const { d, log } = setup();
    d.handle({ type: 'roundLoaded', round: 2, n: 4, r: 1, playerItems: [0, 0, 0, 0], santaItems: [0, 0, 0, 0] });
    d.handle({ type: 'state', view: view() });
    await d.idle();
    expect(banners(log)).toEqual(['banner:Round 2: 1 rock, 3 snow', 'banner:Your turn']);
    expect(log.indexOf('banner:Your turn')).toBeGreaterThan(log.indexOf('play:B05_reload'));
  });

  it('goggles keep the turn: no second "Your turn"', async () => {
    const { d, log } = setup();
    d.handle({ type: 'state', view: view() });
    d.handle({ type: 'peek', isRock: true });
    d.handle({ type: 'state', view: view() });
    await d.idle();
    expect(banners(log)).toEqual(['banner:Your turn']);
  });

  it("santa's turn is announced before his first item clip, once per turn", async () => {
    const { d, log } = setup();
    d.handle({ type: 'state', view: view() });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: false, damage: 0 });
    d.handle({ type: 'itemUsed', side: 'santa', item: 2, slot: 0 });
    d.handle({ type: 'aim', side: 'santa', target: 'player' });
    d.handle({ type: 'waiting', kind: 'santa', secretAim: false });
    d.handle({ type: 'state', view: view({ turn: 'santa', phase: 'PENDING_REVEAL' }) });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 });
    d.handle({ type: 'state', view: view() });
    await d.idle();
    expect(banners(log)).toEqual(['banner:Your turn', "banner:Santa's turn", 'banner:Your turn']);
    expect(log.indexOf("banner:Santa's turn")).toBeLessThan(log.indexOf('play:A03_santaUseItem'));
  });

  it("santa's conditional weight after his reveal stays in his turn", async () => {
    const { d, log } = setup();
    d.handle({ type: 'waiting', kind: 'santa', secretAim: true });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: true, damage: 2 });
    d.handle({ type: 'itemUsed', side: 'santa', item: 6, slot: 1 });
    d.handle({ type: 'state', view: view({ playerBumps: 2 }) });
    await d.idle();
    expect(banners(log)).toEqual(["banner:Santa's turn", 'banner:Your turn']);
  });

  it('asleep Santa skips: "Santa is asleep. Your turn again"', async () => {
    const { d, log } = setup();
    d.handle({ type: 'state', view: view() });
    d.handle({ type: 'state', view: view({ santaAsleep: true, phase: 'PENDING_REVEAL' }) });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: false, damage: 0 });
    d.handle({ type: 'state', view: view() });
    await d.idle();
    expect(banners(log)).toEqual(['banner:Your turn', 'banner:Santa is asleep. Your turn again']);
  });

  it("holds Santa's move 1.5 s after his banner and the player's input 1 s after hers", async () => {
    vi.useFakeTimers();
    try {
      const { scene, log } = fakeScene();
      const d = createDirector(scene, { announce: (t, ms) => log.push(`banner:${t}:${ms}`) });
      d.handle({ type: 'itemUsed', side: 'santa', item: 2, slot: 0 });
      await vi.advanceTimersByTimeAsync(0);
      expect(log).toEqual([`banner:Santa's turn:${BEATS.bannerMs}`]);
      await vi.advanceTimersByTimeAsync(BEATS.santaHoldMs - 1);
      expect(log).not.toContain('play:A03_santaUseItem');
      await vi.advanceTimersByTimeAsync(1);
      expect(log).toContain('play:A03_santaUseItem');
      d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 });
      d.handle({ type: 'state', view: view() });
      let idle = false;
      void d.idle().then(() => { idle = true; });
      await vi.advanceTimersByTimeAsync(BEATS.playerHoldMs - 1);
      expect(idle).toBe(false); // main.ts keeps store.animating (input lock) until idle
      await vi.advanceTimersByTimeAsync(1);
      expect(idle).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('director: one wait, one suspense presentation (Sepolia)', () => {
  it('a repeated waiting for the same wait keeps the running loops (no restart)', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene, { minSuspenseMs: 0 });
    d.handle({ type: 'waiting', kind: 'santa', secretAim: false });
    d.handle({ type: 'state', view: view({ turn: 'santa', phase: 'PENDING_REVEAL' }) });
    d.handle({ type: 'waiting', kind: 'santa', secretAim: true }); // the aim turned out secret: add the spin only
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 });
    await d.idle();
    const loops = log.filter((l) => /^(loop|stop):/.test(l));
    expect(loops).toEqual(['loop:A02_santaThinking', 'loop:B02_fuse', 'loop:B01b_wildSpin',
      'stop:A02_santaThinking', 'stop:B02_fuse', 'stop:B01b_wildSpin']);
  });

  it('an outcome that is already queued does not flash the loops: they show for a minimum beat first', async () => {
    vi.useFakeTimers();
    try {
      const { scene, log } = fakeScene();
      const d = createDirector(scene, { minSuspenseMs: 1200 });
      d.handle({ type: 'waiting', kind: 'santa', secretAim: true });
      d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 });
      await vi.advanceTimersByTimeAsync(1199);
      expect(log).not.toContain('stop:B01b_wildSpin');
      await vi.advanceTimersByTimeAsync(1);
      expect(log).toContain('stop:B01b_wildSpin');
    } finally {
      vi.useRealTimers();
    }
  });

  it('turn banners once per turn: a plain self-shot keeps the turn and its banner', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene, { announce: (t) => log.push(`banner:${t}`), beats: { bannerMs: 0, santaHoldMs: 0, playerHoldMs: 0 }, minSuspenseMs: 0 });
    d.handle({ type: 'state', view: view() });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'player', isRock: false, damage: 0 });
    d.handle({ type: 'state', view: view() });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: false, damage: 0 });
    d.handle({ type: 'waiting', kind: 'santa', secretAim: true });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'santa', isRock: false, damage: 0 });
    d.handle({ type: 'aim', side: 'santa', target: 'player' });
    d.handle({ type: 'waiting', kind: 'santa', secretAim: false });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 });
    d.handle({ type: 'state', view: view() });
    await d.idle();
    expect(log.filter((l) => l.startsWith('banner:'))).toEqual(['banner:Your turn', "banner:Santa's turn", 'banner:Your turn']);
  });
});

describe('director: v2 exchange plays as one continuous sequence', () => {
  it('player shot, impact, "Santa\'s turn", his items, aim, shot, impact, "Your turn": no loop between the shots', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene, { announce: (t) => log.push(`banner:${t}`), beats: { bannerMs: 0, santaHoldMs: 0, playerHoldMs: 0 }, minSuspenseMs: 0 });
    d.handle({ type: 'state', view: view() });
    d.handle({ type: 'aim', side: 'player', target: 'santa' });
    d.handle({ type: 'waiting', kind: 'fire', secretAim: false });
    d.handle({ type: 'state', view: view({ phase: 'PENDING_REVEAL' }) });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 });
    d.handle({ type: 'itemUsed', side: 'santa', item: 2, slot: 0 });
    d.handle({ type: 'aim', side: 'santa', target: 'player' });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: false, damage: 0 });
    d.handle({ type: 'state', view: view({ santaBumps: 0 }) });
    await d.idle();
    expect(log.filter((l) => !l.startsWith('setTable'))).toEqual([
      'banner:Your turn', 'play:B01_aim:santa', 'loop:B02_fuse', 'stop:B02_fuse',
      'play:B03_fire:santa', 'play:B04_flight:santa', 'play:A04_santaHitRock',
      "banner:Santa's turn", 'play:A03_santaUseItem', 'play:B01_aim:player',
      'play:B03_fire:player', 'play:B04_flight:player', 'play:D02_playerHitPlain',
      'banner:Your turn',
    ]);
  });
});

describe('director: HUD and status follow the animation (owner: "terlambat dan gak on point")', () => {
  it('bumps and the slate reach the HUD on the impact frame, status and ledger at impact', async () => {
    const { scene, log } = fakeScene();
    const shownAt: string[] = [];
    const d = createDirector(scene, {
      minSuspenseMs: 0,
      onShow: (v) => shownAt.push(`${log.length}:${v.santaBumps}/${v.remaining}`),
      land: (e) => log.push(`land:${e.type}`),
    });
    d.handle({ type: 'state', view: view({ remaining: 3 }) });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: true, damage: 1 });
    d.handle({ type: 'state', view: view({ remaining: 2, santaBumps: 1 }) });
    await d.idle();
    expect(log).toEqual(['setTable', 'land:state', 'play:B03_fire:santa', 'play:B04_flight:santa', 'setTable', 'land:reveal',
      'play:A04_santaHitRock', 'setTable', 'land:state']);
    expect(shownAt).toEqual(['0:0/3', '4:1/2', '7:1/2']); // bump and slate at impact; the confirmed state agrees
  });

  it('the slate counts each shot at its impact, not after Santa\'s whole reply (owner: "slate not realtime")', async () => {
    const { scene } = fakeScene();
    const slate: string[] = [];
    const d = createDirector(scene, { minSuspenseMs: 0, onShow: (v) => slate.push(`${v.remaining}/${v.remainingRocks}`) });
    d.handle({ type: 'state', view: view({ remaining: 4, remainingRocks: 2 }) });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: false, damage: 0 });
    d.handle({ type: 'reveal', kind: 'eject', shooter: 'santa', target: null, isRock: true, damage: 0 });
    d.handle({ type: 'reveal', kind: 'fire', shooter: 'santa', target: 'player', isRock: true, damage: 1 });
    d.handle({ type: 'state', view: view({ remaining: 1, remainingRocks: 0, playerBumps: 1 }) });
    await d.idle();
    expect(slate).toEqual(['4/2', '3/2', '2/1', '1/0', '1/0']);
  });

  it("Santa's items land with his item clip, not after his whole reply (owner: heal shows late)", async () => {
    const { scene, log } = fakeScene();
    const shown: string[] = [];
    const d = createDirector(scene, {
      minSuspenseMs: 0,
      onShow: (v) => shown.push(`${log.length}:${v.santaBumps}/${v.santaItems.join('')}/${v.playerAsleep ? 'zz' : '-'}`),
    });
    d.handle({ type: 'state', view: view({ santaBumps: 2, santaItems: [2, 5, 0, 0] }) });
    d.handle({ type: 'itemUsed', side: 'santa', item: 2, slot: 0 }); // Snow Compress
    d.handle({ type: 'itemUsed', side: 'santa', item: 5, slot: 1 }); // Music Box
    d.handle({ type: 'asleep', side: 'player' });
    await d.idle();
    expect(shown).toEqual(['0:2/2500/-', '2:1/0500/-', '4:1/0000/-', '5:1/0000/zz']); // each right after its clip
    expect(log).toContain('loop:D03_playerAsleep');
  });

  it('a new round reaches the HUD with its reload clip, not after it', async () => {
    const { scene, log } = fakeScene();
    const shown: string[] = [];
    const d = createDirector(scene, { minSuspenseMs: 0, onShow: (v) => shown.push(`${log.length}:r${v.round} ${v.remaining}/${v.remainingRocks} ${v.playerItems.join('')}`) });
    d.handle({ type: 'state', view: view({ round: 1, remaining: 0, remainingRocks: 0, playerItems: [0, 0, 0, 0] }) });
    d.handle({ type: 'roundLoaded', round: 2, n: 5, r: 2, playerItems: [3, 1, 0, 0], santaItems: [2, 6, 0, 0] });
    await d.idle();
    expect(shown).toEqual(['0:r1 0/0 0000', '1:r2 5/2 3100']);
    expect(log.indexOf('play:B05_reload')).toBeGreaterThan(1); // the table changed before the clip started
  });
});

describe('director: calm hold while the chain is slow', () => {
  it('Santa reacts once, halfway through the expected wait, and the reaction is never re-triggered', async () => {
    vi.useFakeTimers();
    try {
      const { scene, log } = fakeScene();
      const d = createDirector(scene, { minSuspenseMs: 0 });
      d.handle({ type: 'waiting', kind: 'fire', secretAim: false });
      await vi.advanceTimersByTimeAsync(6_999);
      expect(log).toEqual(['loop:B02_fuse']);
      await vi.advanceTimersByTimeAsync(1);
      expect(log).toEqual(['loop:B02_fuse', 'loop:A02_santaThinking']);
      d.handle({ type: 'state', view: view({ phase: 'PENDING_REVEAL' }) });
      await vi.advanceTimersByTimeAsync(60_000); // a very slow chain: still one fuse, one reaction
      expect(log.filter((l) => l.startsWith('loop:'))).toEqual(['loop:B02_fuse', 'loop:A02_santaThinking']);
      d.handle({ type: 'reveal', kind: 'fire', shooter: 'player', target: 'santa', isRock: false, damage: 0 });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(log.filter((l) => l.startsWith('stop:'))).toEqual(['stop:B02_fuse', 'stop:A02_santaThinking']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the expected wait is the rolling average of recent waits (14 s before any)', () => {
    const e = createWaitEstimate();
    expect(e.get()).toBe(14_000);
    [10_000, 20_000].forEach((ms) => e.add(ms));
    expect(e.get()).toBe(15_000);
    for (let i = 0; i < 5; i++) e.add(8_000);
    expect(e.get()).toBe(8_000);
  });

  it('an error while the reveal is still pending keeps the fuse burning for Resume; with nothing pending it stops', async () => {
    const { scene, log } = fakeScene();
    const d = createDirector(scene, { minSuspenseMs: 0 });
    d.handle({ type: 'waiting', kind: 'fire', secretAim: false });
    d.handle({ type: 'state', view: view({ phase: 'PENDING_REVEAL' }) });
    d.handle({ type: 'error', code: 'relayer', message: 'x' });
    await d.idle();
    expect(log).not.toContain('stop:B02_fuse');
    d.handle({ type: 'state', view: view() });
    d.handle({ type: 'error', code: 'tx', message: 'x' });
    await d.idle();
    expect(log.filter((l) => l === 'stop:B02_fuse')).toHaveLength(1);
  });
});
