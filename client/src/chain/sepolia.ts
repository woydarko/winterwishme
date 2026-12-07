// viem wiring for the Sepolia ChainPort: burner wallet, FIFO tx queue, decoded event logs.
import { createPublicClient, createWalletClient, http, parseEventLogs, type Account, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { winterWishMeAbi as abi, WWM_ADDRESS_SEPOLIA } from './abi';
import { createChainBackend, type ChainPort, type RawGame, type WriteFn } from './chainBackend';
import { createTxQueue } from './txQueue';
import { createFhe } from './fhe';
import { loadBurner } from './burner';

// address.json is written by the contracts deploy (K6); fall back to the abi.ts constant until then.
const files = import.meta.glob<{ sepolia?: string }>('./address.json', { eager: true, import: 'default' });
export const CONTRACT = (files['./address.json']?.sepolia ?? WWM_ADDRESS_SEPOLIA) as Hex;
export const chainReady = !/^0x0+$/.test(CONTRACT);
export const EXPLORER = 'https://sepolia.etherscan.io';

// shortcut: fixed gas limits until the contracts workstream reports measured worst case. Used when queued behind an
// unconfirmed tx; fire/useHairDryer/resolve always use them (one tx may apply several certain shots, DEVIATIONS 4).
const GAS: Record<WriteFn, bigint> = { startGame: 800_000n, useGoggles: 800_000n, useHairDryer: 2_000_000n, fire: 3_000_000n, resolve: 6_000_000n };
const ALWAYS_EXPLICIT: WriteFn[] = ['fire', 'useHairDryer', 'resolve'];

export function sepoliaClients(account: Account) {
  const transport = http(import.meta.env.VITE_SEPOLIA_RPC || undefined);
  const publicClient = createPublicClient({ chain: sepolia, transport });
  const walletClient = createWalletClient({ chain: sepolia, transport, account });
  const queue = createTxQueue(publicClient, account.address);
  return { publicClient, walletClient, queue };
}

export async function createSepoliaBackend(storage: Storage = localStorage) {
  const account = loadBurner(storage);
  const { publicClient, walletClient, queue } = sepoliaClients(account);
  const player = account.address;
  const read = (functionName: 'getGame' | 'getPendingHandles' | 'getNextHandle') =>
    publicClient.readContract({ address: CONTRACT, abi, functionName, args: [player] });
  const port: ChainPort = {
    getGame: () => read('getGame') as Promise<RawGame>,
    getPendingHandles: () => read('getPendingHandles') as Promise<readonly Hex[]>,
    getNextHandle: () => read('getNextHandle') as Promise<Hex>,
    send: (functionName, args) => queue.enqueue((nonce, gas) =>
      walletClient.writeContract({ address: CONTRACT, abi, functionName, args, nonce,
        gas: gas ?? (ALWAYS_EXPLICIT.includes(functionName) ? GAS[functionName] : undefined) } as Parameters<typeof walletClient.writeContract>[0]), GAS[functionName]),
    async wait(hash) {
      const r = await publicClient.waitForTransactionReceipt({ hash });
      const mine = r.logs.filter((l) => l.address.toLowerCase() === CONTRACT.toLowerCase());
      const events = parseEventLogs({ abi, logs: mine }).filter((l) => (l.args as { player?: string }).player?.toLowerCase() === player.toLowerCase());
      return { status: r.status, events: events.map((l) => ({ eventName: l.eventName, args: l.args as Record<string, unknown> })) };
    },
  };
  const fhe = await createFhe({ publicClient, walletClient, contract: CONTRACT });
  return { backend: createChainBackend({ chain: port, fhe, player, storage }), account, publicClient, walletClient, queue };
}
