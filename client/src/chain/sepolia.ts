// Browser wiring: contract address, RPC from env, burner, viem port and Zama SDK.
import type { Hex } from 'viem';
import { WWM_ADDRESS_SEPOLIA } from './abi';
import { createChainBackend } from './chainBackend';
import { createFhe } from './fhe';
import { loadBurner } from './burner';
import { createClients, createViemPort, DEFAULT_RPC } from './viemPort';
import { traceChain, traceFhe, type Rec } from '../debugLog';

// address.json is written by the contracts deploy (K6); fall back to the abi.ts constant until then.
const files = import.meta.glob<{ sepolia?: string }>('./address.json', { eager: true, import: 'default' });
export const CONTRACT = (files['./address.json']?.sepolia ?? WWM_ADDRESS_SEPOLIA) as Hex;
export const chainReady = !/^0x0+$/.test(CONTRACT);
export const EXPLORER = 'https://sepolia.etherscan.io';
// A keyed RPC URL set here is visible in the shipped bundle (VITE_ vars are public). See README.
const RPC = (import.meta.env.VITE_SEPOLIA_RPC_URL as string | undefined) || DEFAULT_RPC;

export async function createSepoliaBackend(storage: Storage = localStorage, rec?: Rec) {
  const account = loadBurner(storage);
  const clients = createClients(account, RPC);
  const port = createViemPort({ ...clients, account, contract: CONTRACT });
  const fhe = await createFhe({ publicClient: clients.publicClient, walletClient: clients.walletClient, contract: CONTRACT });
  const chain = rec ? traceChain(port, rec) : port;
  return { backend: createChainBackend({ chain, fhe: rec ? traceFhe(fhe, rec) : fhe, player: account.address, storage }), account, ...clients };
}
