import { describe, expect, it } from 'vitest';
import { createViemPort } from './viemPort';

describe('viemPort reads', () => {
  it('read at the newest receipt block, retrying while a lagging node lacks it', async () => {
    const calls: (bigint | undefined)[] = [];
    let lag = 1; // first pinned read hits a node one block behind
    const publicClient = {
      readContract: async ({ blockNumber }: { blockNumber?: bigint }) => {
        calls.push(blockNumber);
        if (blockNumber !== undefined && lag-- > 0) throw new Error('header not found');
        return { phase: blockNumber === undefined ? 1 : 2 };
      },
      waitForTransactionReceipt: async () => ({ status: 'success', blockNumber: 42n, logs: [] }),
    };
    const port = createViemPort({ account: { address: '0x00000000000000000000000000000000000000aa' }, contract: '0x00000000000000000000000000000000000000bb', publicClient, walletClient: {}, queue: {}, fees: {} } as never);

    expect((await port.getGame()).phase).toBe(1); // no receipt yet: latest
    await port.wait('0x01');
    expect((await port.getGame()).phase).toBe(2);
    expect(calls).toEqual([undefined, 42n, 42n]);
  });
});
