import { describe, expect, it, vi } from 'vitest';
import type { Hex } from 'viem';
import { createRecorder, traceChain, traceFhe, traceScene } from './debugLog';
import { fakeScene } from './testkit';
import type { ChainPort, FhePort } from './chain/chainBackend';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe('session recorder', () => {
  it('keeps the last 2000 entries and mirrors them to sessionStorage across a reload', () => {
    vi.useFakeTimers();
    try {
      const s = mem();
      const r = createRecorder(s);
      for (let i = 0; i < 2100; i++) r.rec('event', `e${i}`);
      expect(r.entries()).toHaveLength(2000);
      expect(r.entries().at(-1)!.name).toBe('e2099');
      vi.advanceTimersByTime(600);
      const again = createRecorder(s);
      expect(again.entries().at(-2)!.name).toBe('e2099'); // then the new session's marker
      expect(again.entries().at(-1)!.name).toBe('session start');
    } finally {
      vi.useRealTimers();
    }
  });

  it('records clips, loops with their stop, table syncs and cues from the scene', async () => {
    const { scene, emit } = fakeScene();
    const r = createRecorder(null);
    const s = traceScene(scene, r.rec);
    await s.play('B03_fire', { target: 'santa' });
    s.loop('B02_fuse')();
    emit('cannon.fire');
    expect(r.entries().map((e) => `${e.kind}:${e.name}`)).toEqual(['input:session start', 'clip:B03_fire', 'clip:B03_fire:end',
      'loopStart:B02_fuse', 'cue:loopStart:B02_fuse', 'loopStop:B02_fuse', 'cue:loopStop:B02_fuse', 'cue:cannon.fire']);
  });

  it('logs txs and decrypts without arguments, proofs or clear values', async () => {
    const r = createRecorder(null);
    const chain = traceChain({ send: async () => '0xabc' as Hex, wait: async () => ({ status: 'success', events: [{ eventName: 'Resolved', args: {} }] }) } as unknown as ChainPort, r.rec);
    const fhe = traceFhe({ decryptPublic: async () => ({ clear: [true], abi: '0xsecretabi', proof: '0xsecretproof' }), decryptUser: async () => true } as FhePort, r.rec);
    await chain.send('resolve', ['0xplayer', 5n, '0xsecretabi', '0xsecretproof']);
    await chain.wait('0xabc');
    await fhe.decryptPublic(['0x01' as Hex]);
    const text = JSON.stringify(r.entries(), (_, v) => (typeof v === 'bigint' ? String(v) : v));
    expect(text).not.toMatch(/secret/);
    expect(r.entries().map((e) => e.name)).toEqual(['session start', 'resolve sent', 'mined', 'public start', 'public end']);
  });
});
