// EIP-1559 fees aimed at the next block: waiting for inclusion is the slowest part of a turn (DEPLOYMENTS.md p50 10.7 s).
// FHE txs use ~0.5-1.25M gas, so the tip dominates cost: 1.5 gwei drained ~0.045 ETH in one probe.
// Sepolia base fee is ~0 and most txs tip ~0, so a small floor still wins the next block; cap guards spikes.
const MIN_TIP = 100_000_000n; // 0.1 gwei
const MAX_TIP = 1_000_000_000n; // 1 gwei: at a 2 gwei cap one v2 match cost more than a 0.02 ETH sled

export interface Fees { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }

/** tip = clamp(p75 of recent rewards, 0.1 gwei, 1 gwei); maxFee = 2 * next base fee + tip. */
export function pickFees(baseFeeNext: bigint, rewards: bigint[]): Fees {
  const sorted = [...rewards].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const p75 = sorted.length ? sorted[Math.ceil(sorted.length * 0.75) - 1] : 0n;
  const tip = p75 < MIN_TIP ? MIN_TIP : p75 > MAX_TIP ? MAX_TIP : p75;
  return { maxPriorityFeePerGas: tip, maxFeePerGas: 2n * baseFeeNext + tip };
}

interface FeeHistoryClient {
  getFeeHistory(a: { blockCount: number; rewardPercentiles: number[]; blockTag: 'latest' }): Promise<{ baseFeePerGas: bigint[]; reward?: bigint[][] }>;
}

/** One eth_feeHistory call; its last baseFeePerGas entry is the next block's. Cached so back-to-back txs skip the RPC. */
export function createFeeOracle(client: FeeHistoryClient, ttlMs = 4000) {
  let cached: { at: number; fees: Promise<Fees> } | null = null;
  return () => {
    if (!cached || Date.now() - cached.at > ttlMs) {
      const fees = client.getFeeHistory({ blockCount: 5, rewardPercentiles: [75], blockTag: 'latest' })
        .then((h) => pickFees(h.baseFeePerGas.at(-1) ?? 0n, (h.reward ?? []).map((r) => r[0] ?? 0n)));
      fees.catch(() => { cached = null; });
      cached = { at: Date.now(), fees };
    }
    return cached.fees;
  };
}
