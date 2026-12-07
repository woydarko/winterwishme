// Wallet onboarding (GDD §11): connect an injected wallet once, switch to Sepolia, fund the burner
// ("sled") in one popup. Everything after that is signed by the burner. Cash out sends it back.
import { createWalletClient, custom, formatEther, parseEther, type Account, type EIP1193Provider, type Hex, type PublicClient, type WalletClient } from 'viem';
import { sepolia } from 'viem/chains';
import type { TxQueue } from '../chain/txQueue';
import { panel } from './screens';

export const FUND_AMOUNT = parseEther('0.02'); // shortcut: GDD placeholder; tune from K6 gas profile
export const MIN_BALANCE = parseEther('0.005');
const MAIN_KEY = 'wwm.mainWallet'; // public address only, for cash out
const FAUCETS = [
  ['Google Cloud faucet', 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia'],
  ['Alchemy faucet', 'https://www.alchemy.com/faucets/ethereum-sepolia'],
];

export interface Sled { account: Account; publicClient: PublicClient; walletClient: WalletClient; queue: TxQueue }

async function connectMain(): Promise<{ address: Hex; client: WalletClient }> {
  const eth = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
  if (!eth) throw new Error('No browser wallet found. Install one (for example MetaMask) to play on Sepolia.');
  const client = createWalletClient({ chain: sepolia, transport: custom(eth) });
  const [address] = await client.requestAddresses();
  try {
    await client.switchChain({ id: sepolia.id });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await client.addChain({ chain: sepolia });
  }
  localStorage.setItem(MAIN_KEY, address);
  return { address, client };
}

/** Shows the sled panel; calls onReady once the burner holds enough test ETH. */
export function showWallet(root: HTMLElement, sled: Sled, onReady: () => void, title = 'Fund your sled') {
  const p = panel(root, 'wallet', `
    <h2>${title}</h2>
    <p>Your sled is a throwaway wallet kept in this browser. It signs every move, so there are no popups mid-game.
      <strong>Sepolia testnet only.</strong> Never send real funds to it.</p>
    <dl><dt>Sled</dt><dd data-addr>${sled.account.address}</dd><dt>Balance</dt><dd data-bal>checking…</dd></dl>
    <p class="warn" data-msg role="alert"></p>
    <div class="row"><button class="primary" data-fund>Send ${formatEther(FUND_AMOUNT)} test ETH from my wallet</button>
      <button data-go disabled>Sit down at the table</button><button class="link" data-back>Back</button></div>
    <p class="fine" data-faucets hidden>Your wallet has no Sepolia ETH yet. Get some free:
      ${FAUCETS.map(([l, h]) => `<a href="${h}" target="_blank" rel="noopener">${l}</a>`).join(' · ')}</p>`);
  const $ = <T extends HTMLElement>(s: string) => p.el.querySelector<T>(s)!;
  const msg = (t: string) => { $('[data-msg]').textContent = t; };

  async function refresh() {
    const bal = await sled.publicClient.getBalance({ address: sled.account.address });
    $('[data-bal]').textContent = `${Number(formatEther(bal)).toFixed(4)} Sepolia ETH`;
    $<HTMLButtonElement>('[data-go]').disabled = bal < MIN_BALANCE;
    return bal;
  }
  refresh().catch(() => msg('Could not read the sled balance. Check your connection.'));

  $('[data-fund]').addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('[data-fund]');
    btn.disabled = true;
    msg('');
    try {
      const { address, client } = await connectMain();
      if ((await sled.publicClient.getBalance({ address })) < FUND_AMOUNT) $('[data-faucets]').hidden = false;
      msg('Confirm the transfer in your wallet. This is the only popup.');
      const hash = await client.sendTransaction({ account: address, chain: sepolia, to: sled.account.address, value: FUND_AMOUNT });
      msg('Loading the sled…');
      await sled.publicClient.waitForTransactionReceipt({ hash });
      msg('');
      if ((await refresh()) >= MIN_BALANCE) { p.close(); onReady(); }
    } catch (e) {
      msg(String((e as Error).message ?? e).split('\n')[0].slice(0, 160));
    } finally {
      btn.disabled = false;
    }
  });
  $('[data-go]').addEventListener('click', () => { p.close(); onReady(); });
  $('[data-back]').addEventListener('click', () => p.close());
  return p;
}

/** Sends the burner's balance (minus the transfer fee) back to the main wallet. Burner-signed, no popup. */
export async function cashOut(sled: Sled): Promise<Hex | null> {
  const to = localStorage.getItem(MAIN_KEY) as Hex | null;
  if (!to) return null;
  const [balance, fees] = await Promise.all([
    sled.publicClient.getBalance({ address: sled.account.address }), sled.publicClient.estimateFeesPerGas(),
  ]);
  const maxFeePerGas = fees.maxFeePerGas * 2n;
  const value = balance - 21_000n * maxFeePerGas;
  if (value <= 0n) return null;
  return sled.queue.enqueue((nonce) => sled.walletClient.sendTransaction({
    account: sled.account, chain: sepolia, to, value, nonce, gas: 21_000n, maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
  }));
}
