// @zama-fhe/sdk wiring (brief §8). Loaded lazily so the WASM/worker cost is paid on the title screen pre-warm.
import type { Hex, PublicClient, WalletClient } from 'viem';
import type { RelayerConfig } from '@zama-fhe/sdk';
import type { FhePort } from './chainBackend';

/** `relayer` defaults to the browser relayer; the Node speed probe passes `node()` from '@zama-fhe/sdk/node'. */
export async function createFhe({ publicClient, walletClient, contract, relayer }: { publicClient: PublicClient; walletClient: WalletClient; contract: Hex; relayer?: RelayerConfig }): Promise<FhePort> {
  const [{ ZamaSDK }, { createConfig }, { sepolia }] = await Promise.all([
    import('@zama-fhe/sdk'), import('@zama-fhe/sdk/viem'), import('@zama-fhe/sdk/chains'),
  ]);
  relayer ??= (await import('@zama-fhe/sdk/web')).web();
  const sdk = new ZamaSDK(createConfig({ chains: [sepolia], publicClient, walletClient, relayers: { [sepolia.id]: relayer }, telemetry: 'off' }));
  const pick = (r: Record<string, unknown>, h: Hex) => r[h] ?? r[h.toLowerCase()];
  return {
    async decryptPublic(handles) {
      const r = await retryAcl(() => sdk.decryption.decryptPublicValues([...handles]));
      return { clear: handles.map((h) => pick(r.clearValues, h)), abi: r.abiEncodedClearValues, proof: r.decryptionProof };
    },
    // Goggles: EIP-712 permit signed silently by the burner; only this player is ACL-allowed on the handle.
    async decryptUser(handle) {
      const r = await retryAcl(() => sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]));
      const v = pick(r, handle);
      return v === true || v === 1n || v === 'true';
    },
  };
}

/**
 * The SDK checks the ACL on whichever RPC node answers; right after the tx that allowed a handle, a lagging
 * node still says "not allowed" and the SDK reports DECRYPTION_FAILED as non-retryable. Seen on Sepolia
 * (the handle was allowed seconds later), so retry a few times before giving up. Newer SDKs report the same lag
 * as NOT_ENTITLED (seen on the Goggles user decrypt, tape 2 of the seamless work).
 */
export async function retryAcl<T>(f: () => Promise<T>, tries = 6, delayMs = 1500): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await f(); } catch (e) {
      const { code, retryable } = e as { code?: string; retryable?: boolean };
      // SDK 3.9 reports the ACL lag as NOT_ENTITLED; NO_CIPHERTEXT = coprocessor not done yet; `retryable` = relayer busy/rate-limited
      if (i >= tries || !(retryable || code === 'DECRYPTION_FAILED' || code === 'NOT_ENTITLED' || code === 'NO_CIPHERTEXT')) throw e;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}
