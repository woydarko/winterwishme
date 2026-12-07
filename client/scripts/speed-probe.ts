// Sepolia speed probe: plays a few real actions through the same ChainBackend the browser uses and prints
// click->outcome-shown and click->input-unlocked latency (p50/p90).
//
//   PROBE_PK=0x<testnet burner key> npm run probe [-- 6]
//
// PROBE_PK must be a throwaway Sepolia key holding a little test ETH. Never commit it, never use a real key.
// Optional: VITE_SEPOLIA_RPC_URL (falls back to the public RPC). A match in progress for that key is resumed.
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { node } from '@zama-fhe/sdk/node';
import addresses from '../src/chain/address.json' with { type: 'json' };
import { createChainBackend } from '../src/chain/chainBackend';
import { createFhe } from '../src/chain/fhe';
import { createClients, createViemPort, DEFAULT_RPC } from '../src/chain/viemPort';
import type { GameView } from '../src/game/types';

const pk = process.env.PROBE_PK ?? '';
if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) {
  console.error('Set PROBE_PK=0x<64 hex> to a testnet-only burner key.');
  process.exit(1);
}
const actions = Number(process.argv[2] ?? 6);
const account = privateKeyToAccount(pk as Hex);
const contract = addresses.sepolia as Hex;
const clients = createClients(account, process.env.VITE_SEPOLIA_RPC_URL || DEFAULT_RPC);
const fhe = await createFhe({ publicClient: clients.publicClient, walletClient: clients.walletClient, contract, relayer: node() });
const mem = new Map<string, string>();
const backend = createChainBackend({
  chain: createViemPort({ ...clients, account, contract }), fhe, player: account.address,
  storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) },
});

let view: GameView | null = null;
let outcomeAt = 0;
backend.onEvent((e) => {
  if (e.type === 'state') view = e.view;
  if ((e.type === 'reveal' || e.type === 'peek' || e.type === 'roundLoaded') && !outcomeAt) outcomeAt = performance.now();
  if (e.type === 'error') console.error(`  error ${e.code}: ${e.message}`);
});

const rows: { label: string; outcome: number; unlock: number }[] = [];
async function timed(label: string, act: () => Promise<void>) {
  outcomeAt = 0;
  const t0 = performance.now();
  await act();
  const unlock = performance.now() - t0;
  const outcome = outcomeAt ? outcomeAt - t0 : unlock;
  rows.push({ label, outcome, unlock });
  console.log(`  ${label.padEnd(26)} outcome ${(outcome / 1000).toFixed(1)} s   unlock ${(unlock / 1000).toFixed(1)} s`);
}

console.log(`WinterWishMe ${contract}, player ${account.address}`);
await backend.resume();
const current = () => view as GameView | null;
if (!current() || current()!.phase === 'IDLE' || current()!.phase === 'OVER') await timed('startGame', () => backend.start());
for (let i = 0; i < actions; i++) {
  const v = current();
  if (!v || v.phase !== 'AWAIT_PLAYER') break;
  const atSanta = 2 * v.remainingRocks >= v.remaining;
  await timed(`fire ${atSanta ? 'santa' : 'self'} (${v.remainingRocks}/${v.remaining})`, () => backend.fire([], atSanta));
}
await backend.settled();

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * p) - 1)] / 1000;
const report = (k: 'outcome' | 'unlock') => `p50 ${pct(rows.map((r) => r[k]), 0.5).toFixed(1)} s, p90 ${pct(rows.map((r) => r[k]), 0.9).toFixed(1)} s`;
console.log(`\nclick -> outcome shown:  ${report('outcome')}  (n=${rows.length})`);
console.log(`click -> input unlocked: ${report('unlock')}  (n=${rows.length})`);
process.exit(0);
