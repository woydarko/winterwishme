import { describe, expect, it } from 'vitest';
import { createTxQueue } from './txQueue';

function fakes(startNonce = 7) {
  const sent: { nonce: number; gas?: bigint }[] = [];
  const confirm: Record<string, () => void> = {};
  const client = {
    getTransactionCount: async () => startNonce,
    waitForTransactionReceipt: ({ hash }: { hash: string }) => new Promise<void>((r) => { confirm[hash] = r; }),
  };
  const submit = async (nonce: number, gas?: bigint) => { sent.push({ nonce, gas }); return `0x${nonce}` as `0x${string}`; };
  return { sent, confirm, q: createTxQueue(client) , submit };
}

describe('tx queue (one FIFO per burner, explicit nonces)', () => {
  it('sequences nonces from the pending count, in call order', async () => {
    const { q, sent, submit } = fakes();
    const [a, b, c] = await Promise.all([q.enqueue(submit), q.enqueue(submit), q.enqueue(submit)]);
    expect([a, b, c]).toEqual(['0x7', '0x8', '0x9']);
    expect(sent.map((s) => s.nonce)).toEqual([7, 8, 9]);
  });

  it('a tx queued behind an unconfirmed one gets an explicit gas limit (no estimation)', async () => {
    const { q, sent, confirm, submit } = fakes();
    await q.enqueue(submit, 3_000_000n);
    await q.enqueue(submit, 1_500_000n);
    confirm['0x7']();
    confirm['0x8']();
    await new Promise((r) => setTimeout(r, 0));
    await q.enqueue(submit, 1_500_000n);
    expect(sent.map((s) => s.gas)).toEqual([undefined, 1_500_000n, undefined]);
  });

  it('a failed send does not consume the nonce or block the queue', async () => {
    const { q, sent } = fakes();
    await expect(q.enqueue(async () => { throw new Error('insufficient funds for gas'); })).rejects.toThrow('insufficient funds');
    await q.enqueue(async (n) => { sent.push({ nonce: n }); return '0xok'; });
    expect(sent.map((s) => s.nonce)).toEqual([7]);
  });

  it('resyncs the nonce after "nonce too low"', async () => {
    let count = 7;
    const q = createTxQueue({ getTransactionCount: async () => count, waitForTransactionReceipt: () => new Promise(() => {}) });
    await expect(q.enqueue(async () => { count = 9; throw new Error('nonce too low'); })).rejects.toThrow();
    const used: number[] = [];
    await q.enqueue(async (n) => { used.push(n); return '0x'; });
    expect(used).toEqual([9]);
  });
});
