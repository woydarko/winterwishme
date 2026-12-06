# Winter Wish Me Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a playable, provably fair 3D snowball-cannon duel vs a smart Santa, with all hidden state encrypted on Zama FHEVM (Sepolia), by 2026-12-15 18:29 +0700.

**Architecture:** One Solidity contract (`WinterWishMe.sol`, inherits `ZamaEthereumConfig`) is the game master. A Vite + TypeScript + three.js client renders it, signs with a burner wallet and decrypts through `@zama-fhe/sdk`. The client talks to a `GameBackend` interface with two implementations, `MockBackend` (pure TS rules port, for UI dev and an offline fallback) and `ChainBackend` (Sepolia). The 3D scene sits behind a `SceneAPI` interface owned by the scene workstream.

**Tech Stack:** Solidity 0.8.27 (cancun), `@fhevm/solidity ^0.11`, `@fhevm/hardhat-plugin`, Hardhat, hardhat-deploy, TypeScript, Vite, vitest, three, viem, `@zama-fhe/sdk`.

**Spec:** `docs/GDD.md` (v1.1). Bounty: `docs/ZAMA_S5_BRIEF.md`.

## Workstreams and ownership

| WS | Owner | Branch / worktree | Owns paths |
|---|---|---|---|
| K Contracts | Claude subagent | `feat/contracts` | `contracts/**` |
| C Client | Claude subagent | `feat/client` | `client/**` except scene paths |
| S Scene + 3D assets | Antigravity `agy`, model `gemini-pro-orchestrator`, must use every `threejs-*` skill | `feat/scene` | `client/src/scene/**`, `client/public/assets/**`, `client/scene-sandbox.html`, `ASSETS.md` |
| R Reviewer / advisor | Claude subagent (technical-director lens + superpowers code review) | read-only on all branches | `docs/reviews/**` |

The shared interface files below are created on `main` in Task 0. **Only the lead edits them.** A change request goes to the lead and gets merged to `main`, then rebased into each branch.

## Global Constraints
- Network: Ethereum Sepolia, chainId `11155111`. Testnet deploys are pre-approved. Mainnet: never.
- Every FHE contract inherits `ZamaEthereumConfig` from `@fhevm/solidity/config/ZamaConfig.sol`.
- `MAX_BUMPS = 4`, shells per load `N ∈ [2,8]`, rocks `R ∈ [1, N-1]`, `ITEMS_PER_ROUND = 2` per side, `MAX_ITEM_SLOTS = 4`, rock damage `1` (`2` with Mitten).
- Item ids: `0 NONE, 1 GOGGLES, 2 COMPRESS, 3 CARROT, 4 HAIR_DRYER, 5 MUSIC_BOX, 6 MITTEN`.
- Player acts first every round. Sleep clears at reload. Items are usable on the owner's own turn only.
- Seed derivation (contract and TS must match bit-for-bit): `h = uint256(keccak256(abi.encode(uint64 seed, uint8 round)))`. `N = 2 + h % 7`. `R = 1 + (h >> 8) % (N - 1)`. Player deal `i∈{0,1}`: `uint8((h >> (16 + 8*i)) % 6) + 1`. Santa deal `i∈{0,1}`: `uint8((h >> (32 + 8*i)) % 6) + 1`. Dealt into the first empty slots; overflow discarded.
- Draw rule: if `r == n` → rock. If `r == 0` → plain. Else `isRock = FHE.lt(FHE.randEuint8(), uint8(ceil(r*256/n)))`, where a threshold of 256 cannot occur because `r < n`.
- Reveal batches contain distinct handles only. Layouts per GDD §9.2 table.
- Secrets: private keys only via `npx hardhat vars set` (contracts) or `localStorage` burner (client, testnet-only label). Nothing in git.
- Hosting headers: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`. All assets same-origin.
- Naming/copy: game name "Winter Wish Me". Never mention the reference game anywhere in repo or UI.
- Commits: small, conventional (`feat:`, `test:`, `fix:`), ending with the co-author line from the session.

## Review Focus
1. Page refresh while `phase == PENDING_REVEAL`: client must re-decrypt and `resolve`, not hang. Owner: C5 test `resumes pending reveal after reload`.
2. Two `resolve` calls racing (our burner + anyone): second must revert cleanly and the client must refresh, not show an error. Owner: K3 test `second resolve with same proof reverts`, C5 test `ignores NoPendingReveal revert`.
3. Burner balance runs out mid-match: tx fails with insufficient funds. Client shows the top-up toast and the game resumes after top-up. Owner: C6 test `insufficient funds triggers top-up toast`.
4. Mitten armed then Hair Dryer then plain fire: Mitten consumed with no damage, no leftover arm into Santa's turn. Owner: K4 test `mitten survives eject and is consumed by next fire`.
5. Player KO from own self-shot with Mitten at 3 bumps: clamp to 4, game over, no Santa turn executed. Owner: K3/K4 test `self rock with mitten at 3 bumps ends game`.

---

### Task 0 (lead, on `main`): Shared interfaces + client skeleton

**Files:**
- Create: `client/package.json`, `client/vite.config.ts`, `client/tsconfig.json`, `client/index.html`, `client/src/main.ts`
- Create: `client/src/game/types.ts` (GameView, GameEvent, GameBackend, ItemId), `client/src/scene/types.ts` (SceneAPI, ClipId, LoopId), `client/src/scene/index.ts` (stub implementing SceneAPI with no-ops)
- Create: `.gitignore`, `README.md` (stub)

- [ ] Write the files with the exact interfaces in Appendix A.
- [ ] `cd client && npm i && npx tsc --noEmit && npx vite build` → exit 0.
- [ ] Commit `chore: scaffold client and shared interfaces`, push `main`, create branches `feat/contracts`, `feat/client`, `feat/scene`.

---

## Workstream K: Contracts (`contracts/`)

### Task K1: Template scaffold
**Files:** `contracts/**` from `zama-ai/fhevm-hardhat-template` (copy the files, not the git history). Delete `FHECounter` contract/test/deploy/task.
- [ ] `cd contracts && npm i && npm run compile && npm test` → template test passes before deletion, compile passes after.
- [ ] Commit `chore(contracts): scaffold from fhevm hardhat template`.

### Task K2: Game state, startGame, SETUP resolve, round load
**Files:** Create `contracts/contracts/WinterWishMe.sol`, `contracts/test/WinterWishMe.setup.ts`, `contracts/test/helpers.ts` (decrypt+resolve helper using `fhevm.publicDecrypt`).
**Interfaces produced:** enums `Item`, `Phase {IDLE, AWAIT_PLAYER, PENDING_REVEAL, OVER}`, `PendingKind {NONE, SETUP, FIRE, EJECT}`, `Actor {PLAYER, SANTA}`, `SantaMode {NONE, BLIND, COIN, PEEK, PEEK_CARROT}`. `function startGame() external`, `function resolve(address player, bytes calldata clear, bytes calldata proof) external`, `function getGame(address) external view returns (GameView memory)`, `function getPendingHandles(address) external view returns (bytes32[] memory)`, `function getNextHandle(address) external view returns (bytes32)`. Custom errors: `WrongPhase()`, `NotYourTurn()`, `BadSlot()`, `NoPendingReveal()`, `ItemNotUsable()`. Events per GDD §9.2.
- [ ] Tests: `startGame sets PENDING_REVEAL with one handle`; `resolve SETUP loads round 1 with N in [2,8], R in [1,N-1], 2 items each side, player turn`; `round values match TS derivation for seed 42` (hardcode the expected N/R/items computed with viem in the test); `resolve with forged proof reverts`; `startGame mid-game resets`.
- [ ] Implement. Seed: `euint64 seed = FHE.randEuint64(); FHE.allowThis(seed); FHE.makePubliclyDecryptable(seed);`.
- [ ] `npx hardhat test` green. Commit.

### Task K3: Lazy draw, player fire, turn rules, reload, KO
**Files:** Modify `WinterWishMe.sol`. Test `contracts/test/WinterWishMe.fire.ts`.
- [ ] Tests: `fire at santa with rock adds santa bump and passes turn`; `self plain grants extra turn`; `self rock adds own bump and passes turn`; `pool counts decrement by revealed value`; `last snowball reveal batch includes seed and reload happens in resolve`; `4th bump ends game OVER, no further actions`; `second resolve with same proof reverts NoPendingReveal`; `draw distribution: r=1,n=2 over 200 draws in mock is between 35% and 65% rock`; `r==n always rock, r==0 never`.
- [ ] Implement `fire(uint8[] calldata slots, bool atSanta)` with slots empty for now and `_draw()` per Global Constraints.
- [ ] Green. Commit.

### Task K4: Items
**Files:** Modify contract. Test `contracts/test/WinterWishMe.items.ts`.
- [ ] Tests: `goggles lets player userDecrypt next, without goggles userDecrypt fails`; `compress removes bump, at 0 is consumed with no effect`; `carrot flips next (peek then carrot: fire reveals flipped)`; `pool accounting uses original after carrot`; `music box makes santa skip next turn; cannot use if santa asleep (ItemNotUsable)`; `mitten doubles rock damage, wasted on plain`; `mitten survives eject and is consumed by next fire`; `hair dryer ejects next, reveals, turn stays with player, counts update`; `hair dryer on last snowball reloads`; `queued slots apply in order before goggles/dryer/fire`; `self rock with mitten at 3 bumps ends game`; `using a slot that is empty reverts BadSlot`.
- [ ] Implement `useGoggles(uint8[] slots, uint8 gogglesSlot)`, `useHairDryer(uint8[] slots, uint8 dryerSlot)`, queued-slot application in `fire`.
- [ ] Green. Commit.

### Task K5: Santa AI inside resolve
**Files:** Modify contract (Santa logic may live in an internal library `contracts/contracts/SantaBrain.sol`). Test `contracts/test/WinterWishMe.santa.ts`.
- [ ] Table-driven tests, one per GDD §7.2 branch: heal when bumped; music box when player awake; p==1 aims player (+mitten); p==0 aims self; PEEK reveal layout `[K]` and aim = rock?player:self; PEEK_CARROT reveal `[next', flip]`, always rock, target player, carrot consumed iff flip; conditional mitten consumed iff rock; hair dryer branch when 0.4≤p≤0.6 and no goggles; blind p>0.5 player, p<0.5 self; COIN at p==0.5 reveals `[next, coin]`; asleep Santa skips and clears sleep; Santa self-plain gets another action-set in the next resolve.
- [ ] Gas/HCU: test `santa resolve stays under HCU limit` (measure via plugin if available, else assert gasUsed < 15M).
- [ ] Green. Commit.

### Task K6: Tasks, ABI export, Sepolia
**Files:** `contracts/deploy/01_winterwishme.ts`, `contracts/tasks/play.ts` (`task:play-match` full auto match with latency log), `contracts/scripts/export-abi.ts` → writes `client/src/chain/abi.ts` (ABI + `export const WWM_ADDRESS_SEPOLIA`).
- [ ] Local: `npx hardhat node` + `npx hardhat deploy --network localhost` + `npx hardhat --network localhost task:play-match` completes to OVER.
- [ ] Sepolia (blocked until owner sets `MNEMONIC`, `INFURA_API_KEY`, `ETHERSCAN_API_KEY`): deploy, verify, `check-fhevm-compatibility`, `task:play-match --network sepolia`. Record p50/p90 of tx inclusion and public-decrypt latency in `docs/hackathon/DEPLOYMENTS.md`.
- [ ] Commit.

---

## Workstream C: Client (`client/`, not scene paths)

### Task C1: Rules port + MockBackend
**Files:** `client/src/game/rules.ts` (pure functions: `deriveRound(seed: bigint, round: number)`, `drawThreshold(r, n)`, `santaDecide(state, peek?: boolean)`, `applyReveal(...)`), `client/src/game/mockBackend.ts` (implements `GameBackend`, uses `crypto.getRandomValues`, simulates latency with a configurable delay, default 0 in tests, 2000 ms in dev), tests `client/src/game/*.test.ts` (vitest).
- [ ] Tests: `deriveRound(42n,1)` equals the K2 hardcoded vector; Santa branch table identical to K5; full mock match reaches gameOver; event order for a fire is `waiting → reveal → state`.
- [ ] Green `npx vitest run`. Commit.

### Task C2: Store + Director + HUD on the stub scene
**Files:** `client/src/store.ts`, `client/src/director.ts` (consumes GameEvents, calls SceneAPI clips/loops, runs suspense loops until a promise settles), `client/src/ui/*` (title, how-to-play, HUD, item tooltips, target buttons, status ticker, game-over), `client/src/ui/styles.css`.
- [ ] Tests: director plays `B02` loop until reveal then `B03`/`B04`; queued item clicks play clips immediately and are passed to the next action as `slots`; keyboard `1-4/S/M/L/Esc`.
- [ ] Manual: `npm run dev` with MockBackend, play a full match on the stub scene. Commit.

### Task C3: ChainBackend
**Files:** `client/src/chain/burner.ts`, `client/src/chain/fhe.ts` (`@zama-fhe/sdk`: `createConfig`, `sepolia`, `relayers: {[sepolia.id]: web()}`), `client/src/chain/chainBackend.ts` (implements `GameBackend`: send tx → read pending handles → `decryptPublicValues` → emit reveal → send `resolve` in background → refresh; Goggles via `decryption.decryptValues`).
- [ ] Tests (vitest, mocked viem/sdk): reveal emitted before resolve receipt; nonce sequencing; `ignores NoPendingReveal revert`; `resumes pending reveal after reload`.
- [ ] Commit. Live test once K6 Sepolia address exists.

### Task C4: Wallet onboarding + Fairness Ledger + error UX
**Files:** `client/src/ui/wallet.ts` (connect via injected EIP-1193, switch to Sepolia, fund burner 1 popup, cash out), `client/src/ui/ledger.ts` (table of reveals with Sepolia Etherscan links), toasts.
- [ ] Tests: `insufficient funds triggers top-up toast`; ledger renders rows from events. Commit.

### Task C5: Resume + polish
- [ ] Test `resumes pending reveal after reload` end-to-end against MockBackend persistence. Reduced-motion toggle. Commit.

### Task C6: Audio + deploy
**Files:** `client/src/audio.ts`, `client/public/audio/**` (original or CC0, logged in `ASSETS.md` via lead), `client/vercel.json` (COOP/COEP headers).
- [ ] Deploy preview. Verify headers with `curl -I`. Commit.

---

## Workstream S: Scene + 3D assets (agy, `client/src/scene/**`)

Every task uses all ten skills: `threejs-fundamentals, threejs-geometry, threejs-materials, threejs-lighting, threejs-textures, threejs-loaders, threejs-animation, threejs-interaction, threejs-shaders, threejs-postprocessing`.

### Task S1: Scene shell + environment
- [ ] `client/src/scene/index.ts` implements `SceneAPI` from Appendix A (do not change `types.ts`). Snowy clearing at dusk, instanced pines, snow particles, fog, string lights, picnic table with 4 tray slots per side, toon materials, bloom + vignette. First-person camera at the player's seat.
- [ ] `client/scene-sandbox.html` + `client/src/scene/sandbox.ts`: buttons to trigger every ClipId/LoopId and `setTable` presets.
- [ ] Budget: ≤150k tris, ≤60 draw calls, ≤15 MB assets. Log CC0 sources in `ASSETS.md`.

### Task S2: Props
- [ ] Brass snowball cannon with ribbon + hopper on a lazy-susan cake stand that rotates to `player`/`santa`. Snowballs (plain, rock reveal burst). Six item models per GDD §12.5. Chalk slate showing remaining rock/snow icons. Behind Santa: Christmas tree, presents, crooked sleigh, "NORTH POLE 2 km" sign.

### Task S3: Santa + player hands
- [ ] Santa: round belly, red nose, droopy hat, eggnog mug, bump domes on head (0-4, wobble), skeletal or transform-based animation. Player mittened hands in first person.

### Task S4: Clips
- [ ] Implement every `ClipId` and `LoopId` in Appendix A with durations: one-shots 0.6–2.5 s, loops seamless. `play()` resolves when the clip ends. `loop()` returns a stop function that blends out within 300 ms.

### Task S5: Interaction + perf
- [ ] Raycast hover/click → `onItemClick(side, slot)`, `onTargetClick(target)`. Look-around ±30° yaw / ±15° pitch. Reduced-motion flag disables shakes. Verify 60 fps on a mid laptop and a production build size report.

---

## Workstream R: Reviewer / advisor
- [ ] After each workstream task commit: review the diff against `docs/GDD.md` and this plan. Write `docs/reviews/<branch>-<task>.md` with Critical/Important/Minor findings and a PASS/CHANGES verdict. Never edits code.
- [ ] At milestones (contracts K3, client C2, scene S4, integration): cross-workstream consistency (rules port vs contract, SceneAPI usage, GDD coverage, bounty criteria).
- [ ] Before submission: run the web3 audit gate (`x-ray`, then `solidity-auditor`) on `contracts/` and report.

## Integration (lead)
- [ ] I1: Merge `feat/contracts` ABI export + `feat/client` + `feat/scene` into `main`. `npm run build` in client, full match on MockBackend with the real scene.
- [ ] I2: Sepolia live match via ChainBackend. Latency table filled. Tune clip lengths.
- [ ] I3: Deploy site, README, DEPLOYMENTS.md, demo rehearsals ×5.

---

## Appendix A: Shared interfaces (verbatim, created in Task 0)

```ts
// client/src/game/types.ts
export type ItemId = 0 | 1 | 2 | 3 | 4 | 5 | 6; // NONE GOGGLES COMPRESS CARROT HAIR_DRYER MUSIC_BOX MITTEN
export type Side = 'player' | 'santa';
export type Phase = 'IDLE' | 'AWAIT_PLAYER' | 'PENDING_REVEAL' | 'OVER';

export interface GameView {
  playerBumps: number; santaBumps: number;
  remaining: number; remainingRocks: number; round: number;
  playerItems: ItemId[]; santaItems: ItemId[]; // length 4, 0 = empty
  playerAsleep: boolean; santaAsleep: boolean;
  turn: Side; phase: Phase; nonce: number;
}

export type GameEvent =
  | { type: 'state'; view: GameView }
  | { type: 'roundLoaded'; round: number; n: number; r: number; playerItems: ItemId[]; santaItems: ItemId[] }
  | { type: 'itemUsed'; side: Side; item: ItemId; slot: number }
  | { type: 'waiting'; kind: 'setup' | 'fire' | 'eject' | 'goggles' | 'santa'; secretAim: boolean }
  | { type: 'aim'; side: Side; target: Side } // only when the aim is public before the reveal
  | { type: 'reveal'; kind: 'fire' | 'eject'; shooter: Side; target: Side | null; isRock: boolean; damage: number; txHash?: string }
  | { type: 'peek'; isRock: boolean } // private to the player
  | { type: 'asleep'; side: Side }
  | { type: 'gameOver'; playerWon: boolean }
  | { type: 'error'; code: 'insufficientFunds' | 'relayer' | 'tx' | 'unknown'; message: string };

export interface GameBackend {
  start(): Promise<void>;
  useGoggles(queued: number[], slot: number): Promise<void>;
  useHairDryer(queued: number[], slot: number): Promise<void>;
  fire(queued: number[], atSanta: boolean): Promise<void>;
  resume(): Promise<void>;                     // finishes any pending reveal after a reload
  onEvent(cb: (e: GameEvent) => void): () => void;
}
```

```ts
// client/src/scene/types.ts
import type { ItemId, Side } from '../game/types';

export type ClipId =
  | 'A03_santaUseItem' | 'A04_santaHitRock' | 'A05_santaHitPlain' | 'A07_santaKO' | 'A08_santaVictory' | 'A09_santaIntro'
  | 'B01_aim' | 'B03_fire' | 'B04_flight' | 'B05_reload'
  | 'C_playerUseItem' | 'D01_playerHitRock' | 'D02_playerHitPlain' | 'D04_playerKO';
export type LoopId =
  | 'A01_santaIdle' | 'A02_santaThinking' | 'A06_santaAsleep'
  | 'B01b_wildSpin' | 'B02_fuse' | 'C07_gogglesFog' | 'C08_hairDryer' | 'D03_playerAsleep';

export interface TableState {
  playerItems: ItemId[]; santaItems: ItemId[];
  remaining: number; remainingRocks: number;
  playerBumps: number; santaBumps: number;
}

export interface ClipOpts { target?: Side; item?: ItemId; isRock?: boolean; slot?: number; side?: Side }

export interface SceneAPI {
  mount(canvas: HTMLCanvasElement): Promise<void>;
  setTable(state: TableState): void;
  play(clip: ClipId, opts?: ClipOpts): Promise<void>;
  loop(id: LoopId, opts?: ClipOpts): () => void; // returns stop()
  onItemClick(cb: (side: Side, slot: number) => void): void;
  onTargetClick(cb: (target: Side) => void): void;
  setReducedMotion(on: boolean): void;
  dispose(): void;
}
```

---

## Revision 1 (2026-12-07, lead, after docs/reviews/00-plan-review.md) — overrides earlier text where they conflict

1. **Frozen contract interface:** `shared/IWinterWishMe.sol` (lead-owned). K copies it to `contracts/contracts/IWinterWishMe.sol` and `WinterWishMe is IWinterWishMe, ZamaEthereumConfig`. `client/src/chain/abi.ts` is lead-owned (viem `parseAbi` mirror). K6's export script must NOT write `abi.ts`; it writes only `client/src/chain/address.json` `{ "sepolia": "0x..." }` and a test that the compiled ABI matches `parseAbi` signatures.
2. **`resolve(address player, uint64 expectedNonce, bytes clear, bytes proof)`:** reverts `StaleNonce()` before `checkSignatures` when the nonce moved. Replace K3 test "second resolve reverts NoPendingReveal" with `second resolve with stale nonce reverts StaleNonce`. Client treats `StaleNonce` as "someone else resolved": refresh, no error UI.
3. **Eager draw (replaces lazy draw):** the chambered snowball is drawn **at the start of every turn** — at the end of SETUP resolve and of every resolve that leaves `remaining > 0` — so it already exists encrypted on-chain while the player decides. Goggles/Carrot/Hair Dryer/fire act on that existing handle. Draw rule unchanged.
4. **Certain outcomes are plaintext:** when `r == 0` or `r == n`, set `nextKnown = true`, `nextKnownIsRock = (r == n)`, no FHE handle, and a fire/eject of it reveals only `[seed]` (if last) or nothing (resolve immediately in the same tx, no PENDING_REVEAL). Avoids publicly decrypting trivial ciphertexts.
5. **New task K1b (today, before K2):** deploy the template's `FHECounter` to Sepolia, run one encrypt→tx→publicDecrypt/userDecrypt round trip with `@zama-fhe/sdk` from a Node script, record p50/p90 tx inclusion and decrypt latency in `docs/hackathon/DEPLOYMENTS.md`. Blocked only on owner keys (`npx hardhat vars set MNEMONIC`, `INFURA_API_KEY`). Gate: `startGame` + SETUP `resolve` from the browser on Sepolia by **2026-12-09**.
6. **Client tx queue:** all txs from the burner go through one FIFO queue with explicit nonce. A tx queued behind a pending `resolve` uses an explicit `gas` limit (skip estimation, which would revert with `WrongPhase`). Goggles peek result persisted in `localStorage` keyed by `(player, nonce)` so it survives reload.
7. **Shared types extended (additive):** `GameView` + `mittenArmed`, `flipped`, `pendingKind`; `roundLoaded.txHash`; `reveal.actionTx`/`resolveTx` (Fairness Ledger shows both). `SceneAPI`: `B06_eject`, `C09_gogglesReveal`, `ClipOpts.n/r`, frozen `CreateScene` factory.
8. **Lead tasks added (Phase 6):** L1 `docs/FAIRNESS.md`; L2 `LICENSE` (MIT) + `ASSETS.md` merge; L3 read submission form pages 2–6 into `docs/hackathon/SUBMISSION.md`; L4 3-min real-person video script + recording checklist (`docs/DEMO.md`); L5 X thread draft.
9. **Match length:** tune after K1b numbers (target ≤ 12 min). Levers: `ITEMS_PER_ROUND`, `N` range, `MAX_BUMPS`.

## Revision 2 (2026-12-07, lead, after docs/reviews/feat-scene-S1-S5.md)
1. **Perf budget (replaces "≤60 draw calls"):** 60 fps on a mid laptop at 1920×1080 is the gate; ≤120 total GPU draw calls per frame including shadow and post passes; ≤150k tris; ≤15 MB assets. The sandbox HUD must reset `renderer.info` once per frame (`renderer.info.autoReset = false` + `reset()` at frame start) so it reports real numbers.
2. **Clips never hang:** every `play()` also resolves on a timer at nominal duration + 250 ms (hidden tabs, low fps). The client director never blocks a chain transaction on a scene promise; it fires txs immediately and lets clips catch up.
3. **`SceneAPI.onItemHover?`** (optional, additive) for item tooltips (GDD §15.1). Client must guard with `scene.onItemHover?.(...)`.
4. Sandbox page is excluded from production builds (vite `mode`).
