// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEther, parseGwei, type Hex } from 'viem';
import { cashOut, cashOutValue, DUST, leftover, type Sled } from './wallet';

const MAIN = '0x00000000000000000000000000000000000000bb' as Hex;
const fee = parseGwei('2'); // maxFeePerGas after the 2x headroom

function sled(balance: bigint) {
  const sendTransaction = vi.fn(async () => '0xcash' as Hex);
  const s = {
    account: { address: '0x00000000000000000000000000000000000000aa' },
    publicClient: { getBalance: async () => balance, estimateFeesPerGas: async () => ({ maxFeePerGas: fee / 2n, maxPriorityFeePerGas: 1n }) },
    walletClient: { sendTransaction },
    queue: { enqueue: (f: (nonce: number) => Promise<Hex>) => f(7) },
  } as unknown as Sled;
  return { s, sendTransaction };
}

describe('sled cash-out amount', () => {
  it('sends the balance minus its own worst-case 21k-gas fee', () => {
    expect(cashOutValue(parseEther('0.01'), fee)).toBe(parseEther('0.01') - 21_000n * fee);
  });
  it('is 0 when what is left after the fee is dust (or negative)', () => {
    expect(cashOutValue(21_000n * fee + DUST, fee)).toBe(0n);
    expect(cashOutValue(DUST, fee)).toBe(0n);
    expect(cashOutValue(0n, fee)).toBe(0n);
    expect(cashOutValue(21_000n * fee + DUST + 1n, fee)).toBe(DUST + 1n);
  });
});

describe('cashOut', () => {
  beforeEach(() => localStorage.clear());

  it('never sends when the balance is dust', async () => {
    localStorage.setItem('wwm.mainWallet', MAIN);
    const { s, sendTransaction } = sled(DUST);
    expect(await cashOut(s)).toBe(null);
    expect(await leftover(s)).toBe(0n);
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  it('never sends without the wallet that funded the sled', async () => {
    const { s, sendTransaction } = sled(parseEther('0.01'));
    expect(await cashOut(s)).toBe(null);
    expect(await leftover(s)).toBe(0n);
    expect(sendTransaction).not.toHaveBeenCalled();
  });

  it('sends the leftover to the funding wallet only, keeping the fee', async () => {
    localStorage.setItem('wwm.mainWallet', MAIN);
    const { s, sendTransaction } = sled(parseEther('0.01'));
    expect(await cashOut(s)).toBe('0xcash');
    expect(sendTransaction).toHaveBeenCalledWith(expect.objectContaining({
      to: MAIN, value: parseEther('0.01') - 21_000n * fee, gas: 21_000n, maxFeePerGas: fee, nonce: 7,
    }));
  });

  it('retries once after a stale-nonce rejection (queue resyncs, first send still fails)', async () => {
    localStorage.setItem('wwm.mainWallet', MAIN);
    const { s, sendTransaction } = sled(parseEther('0.01'));
    sendTransaction.mockRejectedValueOnce(new Error('nonce too low'));
    expect(await cashOut(s)).toBe('0xcash');
    expect(sendTransaction).toHaveBeenCalledTimes(2);
  });

  it('gives up after one retry and surfaces the error', async () => {
    localStorage.setItem('wwm.mainWallet', MAIN);
    const { s, sendTransaction } = sled(parseEther('0.01'));
    sendTransaction.mockRejectedValue(new Error('insufficient funds for gas * price + value'));
    await expect(cashOut(s)).rejects.toThrow('insufficient funds');
    expect(sendTransaction).toHaveBeenCalledTimes(2);
  });
});
