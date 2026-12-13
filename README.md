<div align="center">

# ❄️ Winter Wish Me

**A snowball-cannon duel against Santa where nobody can see which snowball hides a rock.**
Not you, not Santa, not the block explorer. Built on the **Zama Protocol (FHEVM)**, live on **Sepolia**.

[**▶ Play now**](https://winterwishme.vercel.app) ·
[Contract on Etherscan](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1#code) ·
[Game design doc](docs/GDD.md) ·
[**Video demo (3 min)**](https://youtu.be/Xb6fKeV1w5c) ·
[X thread](https://x.com/woydarko/status/2131155110390907312)

<img src="docs/media/02-gameplay.webp" alt="Gameplay: the player's view across the table at Santa, the cannon in the middle, items on the table and the wooden HUD" width="860">

*Submission for the Zama Developer Program, Mainnet Season 5: Confidential Gaming.*

</div>

---

## Contents

1. [At a glance](#at-a-glance)
2. [For judges: evaluate in 5 minutes](#for-judges-evaluate-in-5-minutes)
3. [The game](#the-game)
4. [Why it needs FHE](#why-it-needs-fhe)
5. [Fairness you can verify](#fairness-you-can-verify)
6. [How it works](#how-it-works)
7. [Tech stack](#tech-stack)
8. [Screenshots](#screenshots)
9. [Repository layout](#repository-layout)
10. [Run it yourself](#run-it-yourself)
11. [Testing and quality](#testing-and-quality)
12. [Deployments and measured latency](#deployments-and-measured-latency)
13. [Security notes](#security-notes)
14. [Credits and license](#credits-and-license)

---

## At a glance

| | |
|---|---|
| **Genre** | Turn-based push-your-luck duel (shell-roulette family), first-person 3D, slapstick winter comedy |
| **The secret** | The order of rocks and snow in the cannon, held as encrypted booleans on-chain |
| **Opponent** | Santa, a probability bot that plays by the same rules and decides **on ciphertext** |
| **Randomness** | `FHE.randEuint8` / `FHE.randEuint64` inside transactions; every reveal checked with `FHE.checkSignatures` |
| **Network** | Ethereum Sepolia (11155111), contract [`0xE65Ed197…08f1`](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1#code) (verified) |
| **Play modes** | **Play on Sepolia** (real FHE, ~17 s per exchange) and **Practice** (same rules in the browser, no chain waits) |
| **Match length** | About 5 minutes on Sepolia; 2–6 snowballs per round, rounds reload until someone loses 4 gingerbread |
| **Tests** | 72 contract tests (FHEVM mock) · 193 client tests · a full live match on Sepolia |

## For judges: evaluate in 5 minutes

1. **Open [winterwishme.vercel.app](https://winterwishme.vercel.app)** and press **Practice**. The How to play cards
   explain the rules in under a minute; the same rules run on-chain.
2. Play a few shots. Watch the **Cannon load** sign on the table: it always shows how many rocks and snowballs are
   left, never their order.
3. Press **Play on Sepolia** with a wallet holding ~0.03 Sepolia ETH (faucet links are on the screen). You approve
   **one** transfer to fund a session wallet ("sled"); after that, no popups.
4. Fire. While the transaction and the decryption run (~17 s), the fuse burns and Santa thinks: that wait is Zama's
   KMS decrypting a value **nobody** has seen.
5. Press **L** for the **Fairness Ledger**: every reveal links to its action and its `resolve` transaction on Etherscan.

| Judging criterion | Where to look |
|---|---|
| Gameplay and UX | Live demo; [How to play](#screenshots); no wallet popups mid-match; waits shown in-world, never as a spinner |
| Confidentiality design | [Why it needs FHE](#why-it-needs-fhe): what is encrypted, who can decrypt, what breaks if it were public |
| Fairness | [Fairness you can verify](#fairness-you-can-verify); Fairness Ledger in game |
| Functionality on Sepolia | [Deployments](#deployments-and-measured-latency): verified contract, a full live match with no revert |
| Code quality | [Testing and quality](#testing-and-quality); [`contracts/DEVIATIONS.md`](contracts/DEVIATIONS.md) documents every design change |

## The game

You and Santa sit at a snowy picnic table with a snowball cannon between you. Each of you has **4 gingerbread**.

```mermaid
flowchart TD
    A(["Round loads: 2-6 snowballs, at least 1 rock, order encrypted"]) --> B["Your turn: use items"]
    B --> C{"Shoot whom?"}
    C -->|Santa| D{"Rock?"}
    C -->|Yourself| E{"Rock?"}
    D -->|yes| F["Santa loses 1 gingerbread"]
    D -->|no| G["Nothing happens"]
    E -->|yes| H["You lose 1 gingerbread"]
    E -->|"no: safe, shoot again"| B
    F --> J["Santa's turn, same rules and items"]
    G --> J
    H --> J
    J --> K{"Someone out of gingerbread?"}
    K -->|yes| L(["Game over"])
    K -->|"no, cannon empty"| A
    K -->|no| B
```

- **The cannon** is loaded with a public number of rocks and snowballs in a **secret, encrypted order**.
- **Shoot Santa** or **shoot yourself.** A rock costs the target one gingerbread. Snow on yourself is safe and you
  shoot again, so the bet is: *is the next one more likely snow?*
- **Items** are dealt every round (two each, up to four held) and used before you shoot:

| Item | Effect | What FHE does |
|---|---|---|
| 🥽 Rudolph Goggles | See whether the next snowball is a rock. Only you. | `FHE.allow` grants *you* the right to decrypt that one handle |
| 🧊 Snow Compress | Get one gingerbread back | Plain state |
| 🥕 Magic Carrot | Flip the next snowball (rock ↔ snow) | `FHE.not` on the encrypted value |
| 💨 Hair Dryer | Melt the next snowball: everyone sees what it was, your turn continues | Public decrypt of that handle |
| 🎵 Lullaby Music Box | Santa falls asleep and misses his next turn | Plain state |
| 🏋️ One-Ton Weight | If the next snowball is a rock, it costs 2 gingerbread | Applied after the reveal |

**Santa plays by the same rules.** He heals, lulls you to sleep, peeks with his own Goggles and flips with his own
Carrot, but the contract makes those decisions on the encrypted snowball, so even his choice only becomes public with
the shot (see [GDD §7](docs/GDD.md)).

## Why it needs FHE

On a transparent chain this game cannot exist. If the next snowball were readable in contract storage, every turn would
have one obviously correct move: no risk, no bluff, no game. Goggles would be worthless (everyone could peek for free),
and Santa's choices would leak the snowball before the shot. **The encryption is the game.**

| Value | Encrypted as | Who can decrypt | Becomes public when |
|---|---|---|---|
| Next snowball (rock or snow) | `ebool` | The contract. You, only after using Goggles (`FHE.allow`) | It is fired, or melted by the Hair Dryer |
| Santa's peek and his secret aim | the same `ebool` | Nobody: the contract computes on it | With his shot |
| Santa's conditional Carrot flip | `ebool` (`FHE.not`) | Nobody | With his shot |
| Santa's coin flip at 50/50 | `ebool` (`FHE.randEbool`) | Nobody | With his shot |
| Next round's seed (cannon mix, item deals) | `euint64` | Nobody | With the last snowball of the round |

Counts, gingerbread, items, turn and the revealed history are plaintext. At most one drawn snowball is ever hidden at a
time, so the remaining rock and snow counts can stay public and the game stays readable.

## Fairness you can verify

- **On-chain randomness.** Each snowball is drawn when it is needed with `FHE.randEuint8()`:
  `rock = rand < ceil(256·r/n)`, the same odds as drawing from a shuffled sack (bias ≤ 1/256 per draw, [GDD §8.3](docs/GDD.md)).
- **No grinding.** The next round's seed (`FHE.randEuint64()`) is drawn in the same transaction as the last shot of the
  round, so nobody can wait for a favourable block. The round-1 seed is public before `resolve`, so `startGame` refuses
  to restart a pending setup for 10 minutes (`SETUP_REROLL_DELAY`): no free re-roll of the deal.
- **Proven reveals.** A shot marks its handles publicly decryptable. The Zama KMS decrypts them and signs the result;
  `resolve()` checks the proof with `FHE.checkSignatures` before applying anything, and a nonce blocks replays.
- **Public derivation.** Round size and item deals come from `deriveRound(seed, round)`, a pure function anyone can call
  on the verified contract; the client re-derives the same values bit for bit.
- **Fairness Ledger.** In game (`L`), every revealed snowball and every round load is listed with links to its action and
  reveal transactions.

## How it works

### Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser · client/ (Vite + TypeScript)"]
        UI["HUD and menus<br/>(DOM, Meshy-made art)"]
        Scene["three.js scene<br/>Santa, cannon, table"]
        Dir["Director<br/>events → animations"]
        Rules["Rules port<br/>(practice + prediction)"]
        Sled["Sled wallet<br/>viem burner + tx queue"]
        SDK["@zama-fhe/sdk<br/>public decrypt"]
    end
    subgraph Sepolia["Ethereum Sepolia"]
        C["WinterWishMe.sol<br/>FHEVM contract"]
        FHE["Zama FHEVM<br/>coprocessor + ACL"]
    end
    KMS["Zama relayer + KMS<br/>threshold decryption"]

    UI --> Dir --> Scene
    Rules --> Dir
    Sled -- "fire / useGoggles / useHairDryer / resolve" --> C
    C <--> FHE
    C -- "events (RevealPending, Resolved, RoundLoaded…)" --> Dir
    SDK -- "decrypt handles" --> KMS
    KMS -- "cleartext + signature" --> SDK
    SDK --> Sled
```

### One exchange on Sepolia (your shot and Santa's reply)

```mermaid
sequenceDiagram
    autonumber
    actor P as Player
    participant B as Browser (sled + SDK)
    participant C as WinterWishMe.sol
    participant K as Zama KMS
    P->>B: Shoot Santa
    B->>C: fire(queuedItems, atSanta), signed by the sled (no popup)
    Note over C: Next snowball is an encrypted ebool.<br/>Santa's reply is computed on ciphertext<br/>for both outcomes (FHE.select).
    C-->>B: RevealPending(handles)
    B->>K: public decrypt(handles)
    K-->>B: cleartext + KMS signature
    B->>C: resolve(clear, proof, nonce)
    Note over C: FHE.checkSignatures(proof)<br/>apply your shot, then Santa's reply
    C-->>B: Resolved, BumpsChanged, RoundLoaded
    B-->>P: Cannon fires, Santa reacts, HUD updates on the impact frame
```

- **One wait per exchange.** When you fire, the contract also computes Santa's reply for both possible outcomes on
  ciphertext, so a single decryption reveals your shot and his answer together.
- **No popups while playing.** A throwaway session wallet ("sled") in `localStorage` signs every move. You fund it once
  with 0.03 Sepolia ETH; when a match ends the leftover goes back to the wallet that funded it.
- **The animation follows the chain.** Each event plays its clip; the HUD, the cannon-load sign and the gingerbread
  change on the impact frame. Chain waits show in-world (burning fuse, Santa thinking), never as a spinner.
- **Practice mode** runs the same rules in the browser (no wallet, not on-chain) for a quick try.

### Contract surface (`contracts/contracts/WinterWishMe.sol`)

| Function | What it does |
|---|---|
| `startGame()` | Opens a match and draws the encrypted round-1 seed (a running match is recorded as a forfeit) |
| `fire(slots, atSanta)` | Applies queued instant items, fires the encrypted snowball, prepares Santa's encrypted reply |
| `useGoggles(slots, slot)` | Grants the player `FHE.allow` on the next snowball |
| `useHairDryer(slots, slot)` | Marks the next snowball for public decryption (ejected, turn kept) |
| `resolve(player, nonce, clear, proof)` | Verifies the KMS proof with `FHE.checkSignatures`, applies outcomes, reloads rounds |
| `getGame`, `planReply`, `deriveRound`, `drawThreshold` | Views the client uses to predict and display state |

## Tech stack

| Layer | Technology |
|---|---|
| Smart contract | Solidity 0.8.27, [`@fhevm/solidity`](https://docs.zama.org/protocol) 0.11 (`ebool`, `euint8`, `euint64`, `FHE.randEuint*`, `FHE.select`, `FHE.checkSignatures`), `ZamaEthereumConfig` |
| Contract tooling | Hardhat 2, hardhat-deploy, `@fhevm/hardhat-plugin` (FHEVM mock), TypeChain, Mocha/Chai, solhint, ESLint, Prettier, Etherscan verify |
| Frontend | TypeScript, Vite 8, [three.js](https://threejs.org) 0.187, [viem](https://viem.sh) 2, [`@zama-fhe/sdk`](https://docs.zama.org/protocol/sdk) 3 (relayer + public decrypt), Vitest |
| 3D and art | Blender 5.1 Python build scripts, Meshy AI (Santa model, UI art), Kenney Holiday Kit (CC0), glTF-Transform (Meshopt, WebP) |
| Audio | ElevenLabs-generated music and SFX on Web Audio buses ([`client/AUDIO_SOURCES.md`](client/AUDIO_SOURCES.md)) |
| Hosting | Vercel (static build with `Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy` for multi-threaded FHE in the browser) |

## Screenshots

| | |
|---|---|
| <img src="docs/media/01-title.webp" alt="Title screen: wooden sign with the Winter Wish Me logo and the Play on Sepolia, Practice and How to play buttons; Santa waits at the table" width="420"> | <img src="docs/media/02-gameplay.webp" alt="Your turn: the HUD shows round, rock and snow counts, your items and the shoot buttons" width="420"> |
| **Title.** Santa idles at the table behind the menu. | **Your turn.** Counts are public; the order is not. |
| <img src="docs/media/03-items.webp" alt="How to play: the six items with their 3D icons and effects" width="420"> | <img src="docs/media/04-fair-play.webp" alt="How to play: fair play card explaining the encrypted snowball order" width="420"> |
| **Items.** Each explained with its own 3D model. | **Fair play.** The encryption, in one sentence. |
| <img src="docs/media/05-santas-turn.webp" alt="Santa's turn banner after a harmless snowball" width="420"> | <img src="docs/media/06-ledger.webp" alt="Fairness Ledger listing the round load and each shot with its result" width="420"> |
| **Santa's turn.** Every turn is announced. | **Fairness Ledger.** On Sepolia each row links to its transactions (shown here in Practice). |

## Repository layout

| Path | What |
|---|---|
| [`contracts/contracts/WinterWishMe.sol`](contracts/contracts/WinterWishMe.sol) | Game contract: encrypted draws, items, Santa AI, reveal and `resolve` |
| [`contracts/test/`](contracts/test) | Hardhat tests on the FHEVM mock, including random full-match invariants and worst-case gas |
| [`contracts/tasks/play.ts`](contracts/tasks/play.ts) | `task:play-match`: plays a full match on Sepolia and logs latency |
| [`contracts/DEVIATIONS.md`](contracts/DEVIATIONS.md) | Every place the contract differs from the design doc, and why |
| [`client/src/chain/`](client/src/chain) | Sepolia backend: sled wallet, tx queue, FHE decrypts, event reconciliation |
| [`client/src/game/`](client/src/game) | Shared rules (practice backend and on-chain prediction) |
| [`client/src/director.ts`](client/src/director.ts) | Turns game events into animations, banners and HUD updates |
| [`client/src/scene/`](client/src/scene) | three.js scene, characters, clips and audio cues |
| [`client/src/ui/`](client/src/ui) | HUD, menus, How to play, gingerbread health, Fairness Ledger |
| [`art/`](art) | Reproducible Blender build scripts (`art/blender/`) and the UI art cut-out script (`art/ui/`) |
| [`docs/GDD.md`](docs/GDD.md) | Game design document: rules, Santa AI, confidentiality and fairness design |
| [`docs/hackathon/DEPLOYMENTS.md`](docs/hackathon/DEPLOYMENTS.md) | Every Sepolia deployment with its live-match measurements |

## Run it yourself

Requirements: Node.js 20+ (even version), npm.

```bash
# client: http://localhost:5173 (Practice works offline; Play on Sepolia needs a wallet with test ETH)
cd client
npm install
npm run dev
npm test            # 193 tests

# contracts
cd contracts
npm install
npm test            # 72 tests on the FHEVM mock
npm run lint
```

Deploy and play a full match on Sepolia (needs `MNEMONIC` and `INFURA_API_KEY` via `npx hardhat vars set`):

```bash
cd contracts
npx hardhat deploy --network sepolia
npx hardhat run scripts/export-address.ts --network sepolia   # writes client/src/chain/address.json
npx hardhat --network sepolia task:play-match
```

The client reads Sepolia through `VITE_SEPOLIA_RPC_URL` (see `client/.env.example`) and falls back to
`https://ethereum-sepolia-rpc.publicnode.com`. Every `VITE_` variable is compiled into the public bundle, so a keyed RPC
URL put there is visible to anyone who opens the site: use a key restricted to your domain, or none.

## Testing and quality

| Suite | Count | Covers |
|---|---|---|
| Contract (Hardhat, FHEVM mock) | 72 | Every item, Santa's decision table, reveal proofs and replays, reloads, forfeits, random full-match invariants, worst-case gas |
| Client (Vitest) | 193 | Rules port (bit-for-bit with the contract), chain backend and reconciliation, director timing, store, UI, scene contracts |
| Live (Sepolia) | 1 full match per deployment | `task:play-match`: real FHE, real KMS, latency percentiles |

Static checks: `solhint` (no warnings), ESLint, Prettier, `tsc --noEmit`. Design changes made during the build are
logged with their reasons in [`contracts/DEVIATIONS.md`](contracts/DEVIATIONS.md).

## Deployments and measured latency

| | |
|---|---|
| Current contract | **v4** [`0xE65Ed197173f055776f7adace8C88259243e08f1`](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1#code), source verified |
| Live match (v4) | 5 rounds to game over, 305.7 s, no revert |
| Exchange wait (action tx + one public decrypt) | p50 **17.5 s**, p90 23.5 s (n = 11) |
| Public decryption (relayer + KMS) | p50 5.4 s |

History of every deployment: [`docs/hackathon/DEPLOYMENTS.md`](docs/hackathon/DEPLOYMENTS.md).

## Security notes

- The sled key lives in `localStorage` and is **for Sepolia test ETH only**. It is never logged or sent anywhere.
- Leftover sled ETH only ever goes back to the wallet that funded it.
- Reloading or leaving starts a fresh match: `startGame` records the old match as a forfeit on-chain.
- `resolve` accepts only KMS-signed cleartexts for the exact pending handles and nonce.

## Credits and license

- 3D: original Blender build scripts in [`art/blender/`](art/blender), Santa modelled and rigged with Meshy AI, CC0 props
  from Kenney's Holiday Kit. Details and licenses in [ASSETS.md](ASSETS.md).
- UI art: generated with Meshy AI and processed by [`art/ui/cutout.py`](art/ui/cutout.py).
- Audio: generated with ElevenLabs ([`client/AUDIO_SOURCES.md`](client/AUDIO_SOURCES.md)).
- Contracts start from Zama's [fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template)
  (BSD 3-Clause Clear, [`contracts/LICENSE`](contracts/LICENSE)).
- Project code: BSD 3-Clause Clear, see [`LICENSE`](LICENSE).
