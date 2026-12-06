# 00 Plan Review (advisor pass, before code lands)

- Reviewer: Workstream R (technical-director lens + code-review discipline)
- Date: 2026-12-07
- Inputs: `docs/ZAMA_S5_BRIEF.md`, `docs/GDD.md` v1.1, `docs/superpowers/plans/2026-12-07-winter-wish-me.md` (below: "plan"), `client/` scaffold on `main` @ `ac1195c`
- API check: verified against `@fhevm/solidity@0.11.1` `lib/FHE.sol` and `config/ZamaConfig.sol` (unpkg source), plus the docs pages `smart-contract/functions`, `operations/random` and `oracle`. Installed client SDK: `@zama-fhe/sdk@3.9.2` → `@fhevm/sdk@0.13.9`
- Branch state: `feat/contracts`, `feat/client` and `feat/scene` are all still at `ac1195c`, so no code has landed yet.
- Verdict: **CHANGES** (plan). The design is sound. The gaps are sequencing, the contract ABI, and resolve semantics.

---

## 0. FHEVM API verification (what checks out)

| Plan / GDD usage | Real API (0.11.1) | Status |
|---|---|---|
| `FHE.lt(FHE.randEuint8(), uint8(t))` | `lt(euint8 a, uint8 b) returns (ebool)`. The scalar must be the right operand. | OK |
| `FHE.randEuint8()` unbounded (0..255) | `randEuint8()` exists. The bounded `randEuint8(uint8 ub)` needs ub to be a power of 2, and 256 does not fit in a uint8, so the unbounded form is correct here. | OK |
| `t = ceil(r*256/n)` cast to uint8 | When r < n, t ≤ 256 − 256/n ≤ 224, so it never truncates. Compute it in `uint256` (GDD §8.3 already does). `r*256` in uint8 fails to compile. | OK |
| `FHE.randEuint64()` for the seed | Exists | OK |
| `FHE.randEbool()` for the coin | Exists | OK |
| `FHE.not(ebool)`, `FHE.or(ebool,bool)`, `FHE.asEbool(bool)`, `FHE.xor` | All exist | OK |
| `FHE.makePubliclyDecryptable(ebool / euint64)` | Exists. The contract must already be allowed on the handle (`allowThis` first). | OK |
| `FHE.checkSignatures(bytes32[] handles, bytes abiEncodedCleartexts, bytes proof)` | Argument order is handles, cleartexts, proof. It is `internal`, returns nothing, reverts `InvalidKMSSignatures()` (or a verifier error), and emits `PublicDecryptionVerified(handles, cleartexts)`. | OK |
| `abi.decode(clear, (bool,uint64))` and similar | The SDK returns `abiEncodedClearValues` in handle order (`checkSignaturesArgs.handlesList`). This is standard `abi.encode`, one 32-byte word per static value, so mixed bool/uint64 tuples decode. **Not yet proven on Sepolia.** | Verify (I-4) |
| Sepolia addresses in `ZamaEthereumConfig` | The ACL, coprocessor and KMSVerifier addresses are identical in 0.11.1 and 0.13.4 and match the brief §9.1. | OK |

---

## Critical

**CR-1. The Sepolia path is validated last, and the deploy secrets are still open.** (plan K6, GDD §19 D1, `STATE.md` "Unresolved")
- GDD §19 D1 and §20 require a **day-1 Sepolia latency/compatibility spike**. The plan has no such task. Sepolia only appears at K6, after K2–K5, and K6 is "blocked until owner sets MNEMONIC…".
- Every clip duration (S4), the burner funding amount (§11.1) and the "seamless" pillar all depend on numbers nobody has measured. The Functionality criterion (brief §1.4 d) is pass/fail.
- Version skew: the contracts template pins `@fhevm/solidity ^0.11.1` (which cannot reach 0.13), while the client SDK pulls `@fhevm/sdk 0.13.9` and npm `latest` is 0.13.4. The addresses match, but the relayer/proof format between these versions has not been tested end to end.
- **Fix:** add **K1b** today. Deploy the template's `FHECounter` to Sepolia **before deleting it**, then run one public-decrypt round trip with `@zama-fhe/sdk@3.9.2` (`decryptPublicValues` → `checkSignatures`). Record p50/p90 for inclusion and decrypt in `docs/hackathon/DEPLOYMENTS.md`. The owner sets `MNEMONIC`/`INFURA_API_KEY`/`ETHERSCAN_API_KEY` and funds the deployer now. Gate: a "walking skeleton" (`startGame` + SETUP `resolve` on Sepolia, driven from the browser) by **Dec 9**.

**CR-2. The Solidity ABI is not frozen, and the ABI handoff crosses ownership.** (plan "Workstreams" table, K2 "Interfaces produced", K6, C3)
- Appendix A freezes the TS interfaces, but the contract side is not frozen: the `GameView` struct fields and their order, event signatures, enum ordinals and the `getPendingHandles` layout. C3 (ChainBackend) is being built in parallel against an ABI that only exists after K6. That guarantees rework at I1.
- K6 `export-abi.ts` writes `client/src/chain/abi.ts`, which is a path owned by Workstream C. Two branches writing one file causes a merge conflict and breaks the rule that only the lead edits shared files.
- **Fix:** the lead adds `contracts/contracts/IWinterWishMe.sol` (functions, events, errors, the `GameView` struct, enum order) to `main` now, plus a hand-written `client/src/chain/abi.ts` generated from it. K implements the interface, and C3 codes against it. K6 export then only regenerates the file and the lead merges it. Name mapping to freeze: Solidity `Actor{PLAYER,SANTA}` ↔ TS `Side`, `Phase` ordinals ↔ TS string union, `uint8[4]` items ↔ `ItemId[]`.

---

## Important

**I-1. Replay test and race handling are wrong once a resolve opens a new reveal.** (plan Review Focus #2, K3 test `second resolve with same proof reverts NoPendingReveal`, C3/C5 `ignores NoPendingReveal revert`, GDD §17 rows "Someone else calls resolve first" and "Proof replay")
- Nearly every player resolve hands the turn to Santa. Santa's action-set then sets a **new** `pendingHandles` in the same tx. A second `resolve` carrying the old proof will not hit `NoPendingReveal`. It runs `checkSignatures` against the new handles and reverts with `InvalidKMSSignatures` (or a verifier error). The client would then show a real error.
- **Fix (cheap and deterministic):** `resolve(address player, uint64 expectedNonce, bytes clear, bytes proof)` reverts `StaleNonce()` when `expectedNonce != game.nonce`, and this check runs before `checkSignatures`. The client treats `StaleNonce`/`NoPendingReveal` as "refresh". Add a K3 test where a Santa-turn resolve is replayed.

**I-2. The next tx after a reveal fails gas estimation while resolve is still pending.** (GDD §10.2.4, plan C3 "nonce sequencing")
- "Show results at decrypt time, resolve in background" means a player can click Fire while the phase is still `PENDING_REVEAL` on-chain. viem's `estimateGas` simulates against latest state and reverts `WrongPhase`.
- **Fix:** ChainBackend sends `resolve` (nonce n) and then the action (nonce n+1) with an **explicit `gas` limit** per function, measured in K6, so the action does not depend on the estimate. Otherwise it awaits the resolve receipt (slower). Add this as a C3 test.

**I-3. The per-exchange latency budget is not in the plan, and it sets match length and demo pacing.** (GDD §1.6 "6–12 min", §10.3)
- One player shot plus Santa's reply means 3–4 serial transactions: fire, resolve (Santa acts inside it), and resolve again before the player's next fire, plus two KMS decrypts. On a 12 s block chain that is roughly 40–60 s per exchange. With 15–25 shots per match, a match takes about 12–20 min, which is over the GDD target. A judge may quit.
- **Fix:** (a) I-2 pipelining. (b) Have the lead decide the match length after CR-1 numbers exist (for example `MAX_BUMPS` 3 or N∈[2,6]; constants are tunable per GDD §5.1). (c) Make sure the video storyboard (§21.2) can cut out waits.

**I-4. The certain-outcome reveal path is untested on the real relayer, and every round's last snowball uses it.** (GDD §8.3 `FHE.asEbool(true/false)` when `r==n` or `r==0`)
- When `n==1` the outcome is always certain, so **every reload** goes through a trivially-encrypted `next` that is `makePubliclyDecryptable`'d in a batch with the seed (`(bool,uint64)` decode). Mock mode will pass. Sepolia KMS handling of trivial ciphertexts and mixed-type batches is not proven.
- **Fix:** include both in the CR-1 spike (decrypt `[asEbool(true), randEuint64()]` and decode `(bool,uint64)` on-chain). Fallback if it fails: when the outcome is certain, skip the draw and the reveal of `next` and apply it in plaintext, revealing only the seed.

**I-5. SceneAPI is missing clips the director needs.** (plan Appendix A `ClipId`/`LoopId`, GDD §13, §6 row 4, §7.3)
- The **Hair Dryer eject reveal** has no clip. `C08_hairDryer` is a loop, and `B03`/`B04` are fire-only. Add a `C09_ejectReveal` one-shot with `{isRock, side}`.
- **Goggles result** has no clip for "focus shows rock/plain" (C07 is only the fog loop). Either add `C07b_gogglesFocus {isRock}`, or decide that the HUD shows the peek, and write that down.
- **Wild spin stopping on a target:** `loop('B01b_wildSpin')` returns `stop()` with no target. Specify that the director calls `stop()` and then `play('B01_aim', {target})` as a short snap.
- **B05 reload** needs n/r, but `ClipOpts` carries neither. Specify that `setTable` runs before `B05`, and that B05 reads counts from the last `TableState`.
- **The factory is not frozen:** `main.ts` imports `createScene()` from `scene/index.ts`, which agy owns. Freeze `export function createScene(): SceneAPI` in `scene/types.ts` comments.
- These are interface changes, so the lead should batch them into one `main` commit **before S4 starts**.

**I-6. GameView and GameEvent cannot feed the Fairness Ledger or resume.** (GDD §15.1 ledger columns, §6 Mitten note, §11.3)
- `reveal` has a single `txHash`. The ledger needs round, actor, target, result, the **fire tx and the resolve tx**, the handle(s) and the nonce.
- There is no ledger row for SETUP/seed reveals, yet N/R/items come from the seed, which is part of the fairness story.
- `GameView` lacks `mittenArmed` (needed to show an armed mitten after a Hair Dryer), `flippedPublic`, `pendingKind` and `santaMode`.
- Goggles knowledge is lost on reload. `resume()` must re-run user-decrypt, since the ACL persists.
- **Fix:** add fields `reveal.{round, handles, actionTx, resolveTx, nonce}`, add `{type:'seed', round, seed, handles, resolveTx}`, and add `GameView.{mittenArmed, flipped, pendingKind}`.

**I-7. The confidentiality story is weaker than the pitch claims under lazy draw.** (GDD §1.5.1, §8.2, §8.3; brief §1.4 b/c)
- The snowball is created in the **same tx** as the decision that fires it, and it is public about a block later. "The next snowball would be readable on an explorer" is therefore not literally true. A judge can ask "why not VRF?".
- The real FHE-only value is: Goggles (one side knows, the other does not), Carrot flipping a value nobody can see, and Santa acting on a ciphertext.
- **Options (lead):** (a) keep lazy draw and lead the README/video with those three points; (b) **eager draw**: draw `next` at round load and at the end of every resolve, so the chambered ball exists encrypted on-chain **before** the actor chooses. That gives "committed before you chose" and lets the UI show the handle with "try to decrypt it". Cost is the same number of draws (one is wasted at KO) and a moderate K3 change, and K3 has not started.
- Recommendation: (b) if K3 has not begun, otherwise (a).

**I-8. Submission deliverables are not scheduled in the plan.** (brief §1.3, GDD §21.1, plan "Integration")
- I3 covers the README, DEPLOYMENTS and rehearsals. Missing: the **real-person 3-min video** (only the owner can record it), the X thread, a `docs/FAIRNESS.md` (bias ≤1/256, seed derivation, how to verify), LICENSE (the template is BSD-3-Clause-Clear), and reading **form pages 2–6** (still unread per `STATE.md`).
- **Fix:** add **I4**: read the form today. Add **I5**: owner records the video Dec 13, with a backup take recorded right after the first Sepolia full match (relayer outage insurance, GDD §20). Add **I6**: X thread and form, submitted by 12-15 18:29 +0700.

**I-9. Builders are told to read files that are not in their worktrees.** (`AGENTS.md`, `.gitignore`)
- `AGENTS.md` says to read `docs/hackathon/STATE.md` and `TEAM.md`. `STATE.md` is gitignored, so it is absent from all three worktrees, and `TEAM.md` does not exist. Builders will either stall or improvise phase and cut decisions.
- **Fix:** commit a non-secret STATE.md or point AGENTS.md at the plan, and drop the TEAM.md reference.

---

## Minor

- **M-1** Seed derivation is ambiguous on which `round` value goes into `keccak256(abi.encode(seed, round))`. Specify **the round being loaded** (1 for SETUP, k+1 for a seed drawn at the end of round k). GDD §8.5 says "items from successive bytes of h", but the plan's formula takes `% 6` of the whole shifted `h`, not of a byte. The plan formula is authoritative; fix GDD §8.5 so C1 does not port the wrong one. TS: `(h >> BigInt(16+8*i)) % 6n + 1n`.
- **M-2** Santa thresholds should be specified in integer form for both K5 and C1: `p==0.5` ⇔ `2r==n`, `0.4≤p≤0.6` ⇔ `5r≥2n && 5r≤3n`, `p>0.5` ⇔ `2r>n`. No floats.
- **M-3** PEEK_CARROT reveals `[next', flipEnc]`, but `next' = FHE.or(K,true)` is always true (GDD §7.2 4a). Reveal `[K]` only: rock = always, carrot consumed iff `!K`, pool original = `K`. That is one handle fewer and one fewer decode shape.
- **M-4** The K2 test `resolve with forged proof reverts` should assert a revert (any reason), not `KMSInvalidSigner` (brief §6.1). 0.11.1 throws `InvalidKMSSignatures()` or verifier errors.
- **M-5** Santa's conditional Mitten/Carrot: `ItemUsed(SANTA, MITTEN)` must be emitted at **resolve** (after the reveal) and never at action time, or it leaks K. Add a K5 assertion. GameEvent also has no "Santa pockets the carrot back" signal for §7.2 4a. The director can diff `santaItems`, so document that.
- **M-6** `startGame()` mid-game reset (K2) lets a player see a decrypted bad shot, or a Goggles peek, and reroll before `resolve`. There are no stakes, so this is harmless, but restrict it to `IDLE/OVER/AWAIT_PLAYER` or emit `Forfeit` so "Verify this match" stays honest.
- **M-7** The K5 gas test `gasUsed < 15M` measures nothing meaningful in mock mode. Use the plugin's HCU check, or measure on Sepolia in K6. Use the result to set the per-function `gas` (I-2) and the burner funding amount (§11.1, "~0.02 ETH TBD").
- **M-8** Code-quality criterion: the GDD's ≥85% coverage (§18.1), lint and NatSpec appear in no plan task. Add them to K6's done-criteria.
- **M-9** COOP/COEP: the client never *encrypts* (there are no `externalE*` inputs), so multi-threading is not needed. Keep the headers since they are already in `vite.config.ts`, but if COEP blocks anything on the host, dropping COEP is safe.
- **M-10** Judges without Sepolia ETH or a wallet: expose MockBackend as a clearly labeled **"Practice (off-chain)"** mode from the title screen, cheaper than a Quick Play faucet. Never present it as the on-chain game.
- **M-11** The deadline is consistent: the internal target 12-15 18:29 +0700 is 30 min before the true cutoff of 18:59 +0700 (brief §0, GDD header). Keep it.

---

## (a) Bounty criteria coverage (brief §1.4)

| Criterion | Coverage | Gap / action |
|---|---|---|
| a Gameplay & UX | Strong design (GDD §10, §15) | Latency per exchange (I-3); practice mode (M-10) |
| b Confidentiality design | Good | Pitch framing or eager draw (I-7) |
| c Fairness | Good (on-chain rand, `checkSignatures`, ledger) | Ledger needs both txs + seed rows (I-6); FAIRNESS.md (I-8); "Verify" could re-run `decryptPublicValues` on the handle client-side and match it |
| d Functionality on Sepolia | Planned late | CR-1 |
| e Demo video | Storyboard only | I-8 |
| f Code quality | Tests planned | Coverage/lint/NatSpec (M-8); audit gate already in R |

## (d) Top 5 risks to 2026-12-15 18:29 +0700

| # | Risk | Mitigation (concrete) |
|---|---|---|
| 1 | The Sepolia/relayer path fails or is slow, and this is discovered on Dec 11+ | CR-1: K1b FHECounter spike today, walking skeleton by Dec 9, owner sets keys now |
| 2 | Contract and client ABI drift breaks I1 | CR-2: `IWinterWishMe.sol` + `abi.ts` frozen on `main` today. Lead-only regeneration |
| 3 | 3D scene (agy, external model) is late or off-interface | The stub scene already satisfies SceneAPI. Hard checkpoint: S1+sandbox by Dec 10, S4 by Dec 12. Director must tolerate `play()` resolving instantly. Cut list per GDD §19 |
| 4 | A match is too slow to be fun or demoable | I-2 pipelining, I-3 length tuning after CR-1 numbers, a video cut that skips waits |
| 5 | Relayer/KMS outage or burner gas drain during judging or recording | Record the backup video take early (I-8), M-7 gas profiling sets the funding amount, practice mode (M-10), status link toast (GDD §15.4) |

## (e) Decisions for the lead

1. **Eager vs lazy draw** (I-7). Recommend eager if K3 has not started.
2. **`resolve` with `expectedNonce`** (I-1). Recommend yes.
3. **Freeze `IWinterWishMe.sol` + `abi.ts` on main** and the ABI ownership rule (CR-2). Recommend yes, today.
4. **SceneAPI amendments** (I-5) and **GameEvent/GameView amendments** (I-6), as one lead commit before C2/S4.
5. **Match-length constants** after the latency numbers (I-3).
6. **Practice mode** visibility (M-10), and **startGame mid-game** policy (M-6).
7. Owner actions today: Sepolia keys and ETH, read the form pages 2–6, fix the STATE.md/TEAM.md references (I-9).
