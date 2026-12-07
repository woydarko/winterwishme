import { describe, expect, it } from 'vitest';
import type { GameEvent, GameView } from './types';
import { createMockBackend } from './mockBackend';

function record(b: ReturnType<typeof createMockBackend>) {
  const events: GameEvent[] = [];
  let view: GameView | undefined;
  b.onEvent((e) => { events.push(e); if (e.type === 'state') view = e.view; });
  return { events, view: () => view! };
}

describe('MockBackend', () => {
  it('start loads round 1 and hands the turn to the player', async () => {
    const b = createMockBackend();
    const r = record(b);
    await b.start();
    expect(r.events[0]).toEqual({ type: 'waiting', kind: 'setup', secretAim: false });
    expect(r.events.some((e) => e.type === 'roundLoaded')).toBe(true);
    expect(r.view()).toMatchObject({ round: 1, phase: 'AWAIT_PLAYER', turn: 'player' });
  });

  it('event order for a fire is waiting -> reveal -> state', async () => {
    const b = createMockBackend();
    const r = record(b);
    await b.start();
    r.events.length = 0;
    await b.fire([], true);
    const types = r.events.map((e) => e.type);
    const w = types.indexOf('waiting'), rv = types.indexOf('reveal');
    expect(w).toBeGreaterThanOrEqual(0);
    expect(rv).toBeGreaterThan(w);
    expect(types.indexOf('state', rv)).toBeGreaterThan(rv);
    expect(r.events[rv]).toMatchObject({ kind: 'fire', shooter: 'player', target: 'santa' });
  });

  it('state events never leak the chambered snowball', async () => {
    const b = createMockBackend();
    const r = record(b);
    await b.start();
    expect(Object.keys(r.view())).not.toContain('next');
    expect(Object.keys(r.view())).not.toContain('pending');
  });

  it('rejects actions on the wrong phase', async () => {
    const b = createMockBackend();
    await expect(b.fire([], true)).rejects.toThrow('WrongPhase');
  });

  it('full mock match reaches gameOver (random policy, items included)', async () => {
    for (let m = 0; m < 25; m++) {
      const b = createMockBackend();
      const r = record(b);
      await b.start();
      for (let guard = 0; r.view().phase !== 'OVER'; guard++) {
        expect(guard).toBeLessThan(500);
        const v = r.view();
        const slots = v.playerItems.map((it, i) => [it, i]).filter(([it]) => it);
        const box = slots.find(([it]) => it === 5); // a second music box in one action would revert
        const instant = slots.filter(([it]) => [2, 3].includes(it)).map(([, i]) => i);
        if (box && !v.santaAsleep) instant.push(box[1]);
        const mitten = slots.find(([it]) => it === 6); // one at a time, never while armed
        if (mitten && !v.mittenArmed) instant.push(mitten[1]);
        const certain = v.remainingRocks === 0 || v.remainingRocks === v.remaining;
        const goggles = certain ? undefined : slots.find(([it]) => it === 1), dryer = slots.find(([it]) => it === 4);
        if (goggles && Math.random() < 0.5) await b.useGoggles(instant, goggles[1]);
        else if (dryer && Math.random() < 0.5) await b.useHairDryer(instant, dryer[1]);
        else await b.fire(instant, Math.random() < 0.6);
        const nv = r.view();
        expect(nv.playerBumps).toBeLessThanOrEqual(4);
        expect(nv.santaBumps).toBeLessThanOrEqual(4);
        expect(nv.remainingRocks).toBeLessThanOrEqual(nv.remaining);
        if (nv.phase !== 'OVER') expect(nv).toMatchObject({ phase: 'AWAIT_PLAYER', turn: 'player' });
      }
      expect(r.events.filter((e) => e.type === 'gameOver')).toHaveLength(1);
    }
  });
});

describe('MockBackend persistence (C5)', () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

  it('resumes pending reveal after reload', async () => {
    const storage = mem();
    const first = createMockBackend({ storage, delayMs: 50 });
    await first.start();
    void first.fire([], true); // "page reload" while the reveal is pending
    await new Promise((r) => setTimeout(r, 5));
    const saved = JSON.parse(storage.getItem('wwm.practice')!);
    expect(saved.phase).toBe('PENDING_REVEAL');

    const second = createMockBackend({ storage });
    const r = record(second);
    await second.resume();
    const types = r.events.map((e) => e.type);
    expect(types[0]).toBe('state');
    expect(types).toContain('reveal');
    expect(r.view()).toMatchObject({ phase: expect.stringMatching(/AWAIT_PLAYER|OVER/) });
  });

  it('keeps bigint seeds across the round trip', async () => {
    const storage = mem();
    const a = createMockBackend({ storage, delayMs: 50 });
    void a.start();
    const b = createMockBackend({ storage });
    const r = record(b);
    await b.resume();
    expect(r.events.some((e) => e.type === 'roundLoaded')).toBe(true);
  });
});
