import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { encodeAbiParameters, keccak256 } from "viem";

import type { WinterWishMe } from "../types";

export const Phase = { IDLE: 0n, AWAIT_PLAYER: 1n, PENDING_REVEAL: 2n, OVER: 3n } as const;
export const Kind = { NONE: 0n, SETUP: 1n, FIRE: 2n, EJECT: 3n, EXCHANGE: 4n } as const;
export const Actor = { PLAYER: 0n, SANTA: 1n } as const;
export const Mode = { NONE: 0n, BLIND: 1n, COIN: 2n, PEEK: 3n, PEEK_CARROT: 4n } as const;
export const Item = { NONE: 0, GOGGLES: 1, COMPRESS: 2, CARROT: 3, HAIR_DRYER: 4, MUSIC_BOX: 5, MITTEN: 6 } as const;

/** TS port of the seed derivation (must match the contract bit-for-bit). */
export function deriveRoundTs(seed: bigint, round: number) {
  const h = BigInt(keccak256(encodeAbiParameters([{ type: "uint64" }, { type: "uint8" }], [seed, round])));
  const n = 2n + (h % 5n);
  const r = 1n + ((h >> 8n) % (n - 1n));
  const playerDeal = [0, 1].map((i) => Number((h >> BigInt(16 + 8 * i)) % 6n) + 1);
  const santaDeal = [0, 1].map((i) => Number((h >> BigInt(32 + 8 * i)) % 6n) + 1);
  return { n: Number(n), r: Number(r), playerDeal, santaDeal };
}

/** Public-decrypts the pending handles of `player` and calls resolve from `caller`. */
export async function resolvePending(c: WinterWishMe, player: string, caller?: HardhatEthersSigner) {
  const handles = await c.getPendingHandles(player);
  const { nonce } = await c.getGame(player);
  const res = await fhevm.publicDecrypt([...handles]);
  const signer = caller ?? (await ethers.getSigners())[0];
  const tx = await c.connect(signer).resolve(player, nonce, res.abiEncodedClearValues, res.decryptionProof);
  const receipt = await tx.wait();
  return { handles: [...handles], nonce, res, receipt };
}

export async function deploy(name = "WinterWishMe") {
  const f = await ethers.getContractFactory(name);
  const c = await f.deploy();
  await c.waitForDeployment();
  return c;
}
