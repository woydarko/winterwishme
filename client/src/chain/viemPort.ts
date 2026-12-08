// viem ChainPort shared by the browser (sepolia.ts) and the Node speed probe: explicit nonce, gas and next-block fees.
import { createPublicClient, createWalletClient, http, parseEventLogs, type Account, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { winterWishMeAbi as abi } from './abi';
import type { ChainPort, RawGame, WriteFn } from './chainBackend';
import { createTxQueue } from './txQueue';
import { createFeeOracle } from './fees';

export const DEFAULT_RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const POLL_MS = 500;
// Explicit gas skips estimation (one RPC round trip) and works behind an unconfirmed resolve.
// Contracts measured worst case ~410k (test "worst-case gas"); these leave headroom.
// Measured on Sepolia (real FHEVM host calls ≈3x the mock): resolve ≤1.25M, startGame ≤0.78M, fire ≤0.56M, goggles ≤0.45M.
// ~2x headroom; fire/useHairDryer can run a chain of Santa's certain shots in-tx. Only gasUsed is charged.
const GAS: Record<WriteFn, bigint> = { startGame: 1_600_000n, useGoggles: 1_000_000n, useHairDryer: 2_500_000n, fire: 2_500_000n, resolve: 3_000_000n };

export function createClients(account: Account, rpcUrl = DEFAULT_RPC) {
  const transport = http(rpcUrl);
  const publicClient = createPublicClient({ chain: sepolia, transport, pollingInterval: POLL_MS });
  const walletClient = createWalletClient({ chain: sepolia, transport, account, pollingInterval: POLL_MS });
  const queue = createTxQueue(publicClient, account.address);
  const fees = createFeeOracle(publicClient);
  return { publicClient, walletClient, queue, fees };
}

export function createViemPort({ account, contract, publicClient, walletClient, queue, fees }: ReturnType<typeof createClients> & { account: Account; contract: Hex }): ChainPort {
  const player = account.address;
  const read = (functionName: 'getGame' | 'getPendingHandles' | 'getNextHandle') =>
    publicClient.readContract({ address: contract, abi, functionName, args: [player] });
  return {
    getGame: () => read('getGame') as Promise<RawGame>,
    getPendingHandles: () => read('getPendingHandles') as Promise<readonly Hex[]>,
    getNextHandle: () => read('getNextHandle') as Promise<Hex>,
    planReply: (rock) => publicClient.readContract({ address: contract, abi, functionName: 'planReply', args: [player, rock] }),
    send: (functionName, args) => queue.enqueue(async (nonce, gas) =>
      walletClient.writeContract({ address: contract, abi, functionName, args, nonce, gas: gas ?? GAS[functionName], ...(await fees()) } as Parameters<typeof walletClient.writeContract>[0]),
    GAS[functionName]),
    async wait(hash) {
      const r = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: POLL_MS });
      const mine = r.logs.filter((l) => l.address.toLowerCase() === contract.toLowerCase());
      const events = parseEventLogs({ abi, logs: mine }).filter((l) => (l.args as { player?: string }).player?.toLowerCase() === player.toLowerCase());
      return { status: r.status, events: events.map((l) => ({ eventName: l.eventName, args: l.args as Record<string, unknown> })) };
    },
  };
}
