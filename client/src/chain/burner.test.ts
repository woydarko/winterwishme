import { describe, expect, it } from 'vitest';
import { BURNER_KEY, loadBurner } from './burner';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe('burner', () => {
  it('creates one key, stores it under a testnet-only label, and reuses it', () => {
    const s = mem();
    const a = loadBurner(s);
    expect(BURNER_KEY).toMatch(/testnet-only/);
    expect(s.m.get(BURNER_KEY)).toMatch(/^0x[0-9a-f]{64}$/);
    expect(loadBurner(s).address).toBe(a.address);
  });
});
