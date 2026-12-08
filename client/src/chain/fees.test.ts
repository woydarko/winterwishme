import { describe, expect, it } from 'vitest';
import { createFeeOracle, pickFees } from './fees';

const gwei = (n: number) => BigInt(Math.round(n * 1e9));

describe('next-block EIP-1559 fees', () => {
  it('priority = p75 of recent rewards clamped to [0.1, 1] gwei; maxFee = 2*baseFee + priority', () => {
    expect(pickFees(gwei(10), [gwei(0.2), gwei(0.4), gwei(0.6), gwei(0.8), gwei(1)]))
      .toEqual({ maxPriorityFeePerGas: gwei(0.8), maxFeePerGas: gwei(20.8) });
    expect(pickFees(gwei(10), [gwei(1), gwei(2), gwei(3), gwei(4), gwei(5)]).maxPriorityFeePerGas).toBe(gwei(1));
  });
  it('floors the tip at 0.1 gwei when blocks are empty', () => {
    expect(pickFees(gwei(0.001), [0n, 0n, 0n])).toEqual({ maxPriorityFeePerGas: gwei(0.1), maxFeePerGas: gwei(0.1) + 2n * gwei(0.001) });
  });
  it('oracle uses the pending base fee and p75 rewards of the last 5 blocks, cached briefly', async () => {
    const calls: unknown[] = [];
    const client = {
      getFeeHistory: async (a: unknown) => {
        calls.push(a);
        return { baseFeePerGas: [gwei(9), gwei(9), gwei(9), gwei(9), gwei(9), gwei(10)], reward: [[gwei(0.8)], [gwei(0.8)], [gwei(0.8)], [gwei(0.8)], [gwei(0.8)]] };
      },
    };
    const oracle = createFeeOracle(client);
    expect(await oracle()).toEqual({ maxPriorityFeePerGas: gwei(0.8), maxFeePerGas: gwei(20.8) });
    await oracle();
    expect(calls).toEqual([{ blockCount: 5, rewardPercentiles: [75], blockTag: 'latest' }]);
  });
});
