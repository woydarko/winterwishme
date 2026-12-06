// Session (burner) wallet: a throwaway key in localStorage that signs every gameplay tx with no popups.
// TESTNET ONLY. Never log the key, never send it anywhere.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { Hex } from 'viem';

export const BURNER_KEY = 'wwm.burner.sepolia-testnet-only';

export function loadBurner(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
  let key = storage.getItem(BURNER_KEY) as Hex | null;
  if (!key || !/^0x[0-9a-f]{64}$/i.test(key)) {
    key = generatePrivateKey();
    storage.setItem(BURNER_KEY, key);
  }
  return privateKeyToAccount(key);
}
