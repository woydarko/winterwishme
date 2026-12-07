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
      const r = await sdk.decryption.decryptPublicValues([...handles]);
      return { clear: handles.map((h) => pick(r.clearValues, h)), abi: r.abiEncodedClearValues, proof: r.decryptionProof };
    },
    // Goggles: EIP-712 permit signed silently by the burner; only this player is ACL-allowed on the handle.
    async decryptUser(handle) {
      const r = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
      const v = pick(r, handle);
      return v === true || v === 1n || v === 'true';
    },
  };
}
