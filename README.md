# Winter Wish Me

A snowball-cannon duel against Santa, where nobody can see which snowball has a rock inside. Not you, not Santa, not
the blockchain explorer. Built on the **Zama Protocol (FHEVM)** and deployed on **Sepolia**.

Submission for the Zama Developer Program, Mainnet Season 5: Confidential Gaming.

| | |
|---|---|
| Live demo | **https://winterwishme.vercel.app** (Practice runs in the browser; Play on Sepolia needs a wallet with test ETH) |
| Video (3 min) | _TBD_ |
| X thread | _TBD_ |
| Contract (Sepolia) | [`0xE65Ed197173f055776f7adace8C88259243e08f1`](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1) · [verified source](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1#code) |

## The game

You and Santa sit at a picnic table with a snowball cannon between you. Each of you starts with **4 gingerbread**.

- The cannon is loaded with a mix of **rocks** and **snowballs**. The slate on the table shows how many of each are
  left, never the order.
- On your turn, shoot **Santa** or shoot **yourself**. A rock costs the target one gingerbread. Snow on yourself is
  safe and you shoot again; anything else passes the turn.
- Every round deals **items** (Goggles, Snow Compress, Magic Carrot, Hair Dryer, Lullaby Music Box, One-Ton Weight).
  Use them before you shoot.
- Turn all four of Santa's gingerbread gray to win. When the cannon is empty it reloads with a new mix.

Santa plays by the same rules. He is a probability bot that can also peek with his own Goggles, and he decides on the
encrypted snowball without ever seeing it.

## Why it needs FHE

If the next snowball were readable on-chain, every turn would have one obviously correct move: no risk, no bluff, no
game. Goggles would be worthless (everyone could peek for free), and Santa's choices would leak the snowball before
the shot. **The encryption is the game.**

| Value | Encrypted as | Who can decrypt | Public when |
|---|---|---|---|
| Next snowball (rock or snow) | `ebool` | The contract. The player only after using Goggles (`FHE.allow`) | It is fired or melted by the Hair Dryer |
| Santa's peek and his secret aim | the same `ebool` | Nobody. The contract computes on it | With the shot |
| Santa's conditional Carrot flip | `ebool` (`FHE.not`) | Nobody | With the shot |
| Santa's coin flip | `ebool` | Nobody | With the shot |
| Next round's seed (cannon mix, item deals) | `euint64` | Nobody | With the last snowball of the round |

Counts, gingerbread, items, turn and the revealed history are plaintext. At most one drawn snowball is ever hidden, so
the remaining rock/snow counts can stay public.

## Fairness: draws anyone can verify, nobody can spy on

- **On-chain randomness.** Each snowball is drawn on demand with `FHE.randEuint8()`: `rock = rand < ceil(256·r/n)`,
  the same odds as drawing from a shuffled sack (bias ≤ 1/256 per draw, see `docs/GDD.md` §8.3).
- **Ungrindable rounds.** The next round's seed (`FHE.randEuint64()`) is drawn in the same transaction as the last
  shot of the round, so nobody can wait for a favorable block. The round-1 seed is public before `resolve`, so
  `startGame` refuses to restart a pending setup for 10 minutes (`SETUP_REROLL_DELAY`): no free re-roll of the deal.
- **Proven reveals.** A shot marks its handles publicly decryptable. The Zama KMS decrypts them and signs the result;
  `resolve()` checks the proof with `FHE.checkSignatures` before applying anything, and a nonce stops replays.
- **Fairness Ledger.** In-game (`L`), every revealed snowball and every round load is listed with links to its action
  and reveal transactions on Sepolia.

## Architecture

```
Browser (client/)                                    Sepolia
 three.js scene + HUD                                 WinterWishMe.sol (FHEVM)
 GameBackend ── burner wallet (viem) ── tx ───────▶  fire / useGoggles / useHairDryer / startGame
            └── @zama-fhe/sdk ── public decrypt ◀──  handles marked publicly decryptable
                                 └── resolve(proof) ▶ FHE.checkSignatures, apply outcome, Santa replies
```

- **One wait per exchange (v2).** When you fire, the contract also computes Santa's reply for both possible outcomes
  on ciphertext, and a single decrypt reveals your shot and his answer together. Measured on Sepolia (v4): p50 17.5 s per
  exchange (`docs/hackathon/DEPLOYMENTS.md`).
- **No popups while playing.** A throwaway session wallet ("sled") in `localStorage` signs every move. You fund it once
  with 0.03 Sepolia ETH; the leftover is sent back to your wallet automatically when a match ends.
- **The animation follows the chain.** Each event plays its clip, and the HUD, slate and gingerbread change on the
  impact frame. Waits show in-world (fuse, Santa thinking), never a spinner.
- **Practice mode** runs the same rules in the browser (no wallet, not on-chain) for a quick try.

| Path | What |
|---|---|
| `contracts/contracts/WinterWishMe.sol` | Game contract: draws, items, Santa AI, reveal and `resolve` |
| `contracts/test/` | Hardhat tests on the FHEVM mock (72) |
| `contracts/tasks/play.ts` | `task:play-match`: plays a full match on Sepolia and logs latency |
| `client/src/chain/` | Sepolia backend: burner, tx queue, FHE decrypts, event reconciliation |
| `client/src/game/` | Shared rules (practice backend and on-chain prediction) |
| `client/src/scene/` | three.js scene, clips and audio cues |
| `client/src/ui/` | HUD, menus, How to play, gingerbread health, Fairness Ledger |
| `docs/GDD.md` | Game design document |
| `contracts/DEVIATIONS.md` | Where the contract differs from the GDD, and why |

## Run it

Requirements: Node.js 20+ (even version), npm.

```bash
# client: http://localhost:5173 (Practice works offline; Play on Sepolia needs a wallet with test ETH)
cd client
npm install
npm run dev
npm test            # 192 tests

# contracts
cd contracts
npm install
npm test            # 72 tests on the FHEVM mock
npm run lint
```

Deploy and play on Sepolia (needs `MNEMONIC` and `INFURA_API_KEY` via `npx hardhat vars set`):

```bash
cd contracts
npx hardhat deploy --network sepolia
npx hardhat --network sepolia task:play-match
```

The client reads Sepolia through `VITE_SEPOLIA_RPC_URL` (see `client/.env.example`) and falls back to
`https://ethereum-sepolia-rpc.publicnode.com`. Every `VITE_` variable is compiled into the public bundle, so a keyed RPC
URL put there is visible to anyone who opens the site. Use a key restricted to your domain, or none.

## Security notes

- The sled key lives in `localStorage` and is **for Sepolia test ETH only**. It is never logged or sent anywhere.
- Leftover sled ETH only ever goes back to the wallet that funded it.
- Reloading or leaving starts a fresh match: `startGame` records the old match as a forfeit on-chain.

## Credits

3D models: original Blender scripts in `art/blender/` plus CC0 props from Kenney's Holiday Kit. Details and licenses in
[ASSETS.md](ASSETS.md). Contracts start from Zama's
[fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) (BSD 3-Clause Clear, `contracts/LICENSE`).
