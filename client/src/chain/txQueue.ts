// One FIFO queue for every burner tx (plan Revision 1 §6): explicit nonces, and an explicit gas
// limit when an earlier tx is still unconfirmed (estimation would simulate against stale state and revert).
import type { Hex } from 'viem';

export interface QueueClient {
  getTransactionCount(a: { address: Hex; blockTag: 'pending' }): Promise<number>;
  waitForTransactionReceipt(a: { hash: Hex }): Promise<unknown>;
}
export type Submit = (nonce: number, gas?: bigint) => Promise<Hex>;

export function createTxQueue(client: QueueClient, address: Hex = '0x') {
  let nonce: number | null = null;
  let tail: Promise<unknown> = Promise.resolve();
  const unconfirmed = new Set<Hex>();

  function enqueue(submit: Submit, gasLimit?: bigint): Promise<Hex> {
    const run = tail.then(async () => {
      nonce ??= await client.getTransactionCount({ address, blockTag: 'pending' });
      try {
        const hash = await submit(nonce, unconfirmed.size ? gasLimit : undefined);
        nonce++;
        unconfirmed.add(hash);
        client.waitForTransactionReceipt({ hash }).finally(() => unconfirmed.delete(hash)).catch(() => {});
        return hash;
      } catch (e) {
        if (/nonce too low|nonce has already been used|replacement/i.test(String((e as Error)?.message))) nonce = null;
        throw e;
      }
    });
    tail = run.catch(() => {});
    return run;
  }

  return { enqueue };
}
export type TxQueue = ReturnType<typeof createTxQueue>;
