// Event tape recorder: plays a few real actions on Sepolia through the same ChainBackend the browser uses and
// writes every emitted GameEvent with its timestamp to a JSON tape. Tapes are replayed through the real
// director + store + controller in src/tapes.test.ts to catch duplicated or restarted animations.
//
//   PROBE_PK=<testnet key or mnemonic> npx tsx scripts/tape.ts [actions=8] [outDir]
//
// PROBE_PK must be a throwaway Sepolia key. Never commit it, never use a real key. The key is never printed.
// Optional: VITE_SEPOLIA_RPC_URL or SEPOLIA_RPC_URL (falls back to the public RPC).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatEther, type Hex } from 'viem';
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import { node } from '@zama-fhe/sdk/node';
import addresses from '../src/chain/address.json' with { type: 'json' };
import { createChainBackend } from '../src/chain/chainBackend';
import { createFhe } from '../src/chain/fhe';
import { createClients, createViemPort, DEFAULT_RPC } from '../src/chain/viemPort';
import type { GameEvent, GameView } from '../src/game/types';
import { CARROT, COMPRESS, GOGGLES, HAIR_DRYER, MITTEN, MUSIC_BOX } from '../src/game/rules';

export type TapeEntry =
  | { t: number; kind: 'event'; e: GameEvent }
  | { t: number; kind: 'action'; label: string; phase: 'start' | 'end'; error?: string };

const secret = (process.env.PROBE_PK ?? '').trim();
if (!secret) {
  console.error('Set PROBE_PK to a testnet-only key (0x + 64 hex) or mnemonic.');
  process.exit(1);
}
const account = /^0x[0-9a-fA-F]{64}$/.test(secret) ? privateKeyToAccount(secret as Hex) : mnemonicToAccount(secret);
const actions = Number(process.argv[2] ?? 8);
const outDir = process.argv[3] ?? 'tapes';
const contract = addresses.sepolia as Hex;
const rpc = process.env.VITE_SEPOLIA_RPC_URL || process.env.SEPOLIA_RPC_URL || DEFAULT_RPC;
const clients = createClients(account, rpc);
const fhe = await createFhe({ publicClient: clients.publicClient, walletClient: clients.walletClient, contract, relayer: node() });
const mem = new Map<string, string>();
const backend = createChainBackend({
  chain: createViemPort({ ...clients, account, contract }), fhe, player: account.address,
  storage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) },
});

const t0 = performance.now();
const now = () => Math.round(performance.now() - t0);
const entries: TapeEntry[] = [];
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `tape-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
const save = () => writeFileSync(file, JSON.stringify({ contract, player: account.address, entries }, null, 1));

let view: GameView | null = null;
let peek: boolean | null = null;
backend.onEvent((e) => {
  entries.push({ t: now(), kind: 'event', e });
  if (e.type === 'state') view = e.view;
  if (e.type === 'peek') peek = e.isRock;
  if (e.type === 'reveal' || e.type === 'roundLoaded') peek = null;
  console.log(`  ${String(now()).padStart(7)} ${e.type}${e.type === 'state' ? ` ${e.view.phase} ${e.view.turn} n${e.view.nonce}` : ''}`);
});

async function act(label: string, f: () => Promise<void>) {
  entries.push({ t: now(), kind: 'action', label, phase: 'start' });
  console.log(`> ${label}`);
  try {
    await f();
    entries.push({ t: now(), kind: 'action', label, phase: 'end' });
  } catch (e) {
    entries.push({ t: now(), kind: 'action', label, phase: 'end', error: String((e as Error)?.message ?? e).slice(0, 200) });
  }
  save();
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log(`tape ${contract}, player ${account.address}, balance ${formatEther(await clients.publicClient.getBalance({ address: account.address }))} ETH`);
await act('resume', () => backend.resume());
const usedOnce = new Set<number>();
for (let i = 0; i < actions; i++) {
  const v = view as GameView | null;
  if (!v || v.phase === 'IDLE' || v.phase === 'OVER') { await act('start', () => backend.start()); continue; }
  if (v.phase !== 'AWAIT_PLAYER' || v.turn !== 'player') { await act('resume', () => backend.resume()); continue; }
  const certain = v.remainingRocks === 0 || v.remainingRocks === v.remaining;
  const slot = (item: number) => v.playerItems.indexOf(item as never);
  // Each item kind once per tape so every path is covered; at most one instant item per shot.
  const pick = (item: number, ok = true) => (ok && !usedOnce.has(item) && slot(item) >= 0 ? (usedOnce.add(item), slot(item)) : -1);
  const dryer = certain ? -1 : pick(HAIR_DRYER);
  if (dryer >= 0) { await act(`hairDryer slot ${dryer}`, () => backend.useHairDryer([], dryer)); await pause(2000); continue; }
  const goggles = certain || peek !== null ? -1 : pick(GOGGLES);
  if (goggles >= 0) { await act(`goggles slot ${goggles}`, () => backend.useGoggles([], goggles)); await pause(2000); continue; }
  const instant = [pick(COMPRESS, v.playerBumps > 0), pick(MUSIC_BOX, !v.santaAsleep), pick(MITTEN, !v.mittenArmed), pick(CARROT)].find((s) => s >= 0);
  const queued = instant === undefined ? [] : [instant];
  const flips = queued.length && v.playerItems[queued[0]] === CARROT;
  const rock = peek !== null ? peek !== !!flips : 2 * v.remainingRocks >= v.remaining;
  await act(`fire ${rock ? 'santa' : 'self'} queued [${queued}] (${v.remainingRocks}/${v.remaining})`, () => backend.fire(queued, rock));
  await pause(2000); // a player reacting to the outcome before the next click
}
entries.push({ t: now(), kind: 'action', label: 'settled', phase: 'start' });
await backend.settled();
entries.push({ t: now(), kind: 'action', label: 'settled', phase: 'end' });
save();
console.log(`\nwrote ${file} (${entries.length} entries)`);
process.exit(0);
