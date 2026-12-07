# Review: feat/contracts K1–K6

- Reviewer: Workstream R
- Date: 2026-12-07
- Branch: `feat/contracts` @ `1eb023d` (worktree `winterwishme-wt/contracts`, folder `contracts/`)
- Checked against: plan (incl. Revision 1 and 2), GDD §5–§9 and §17, `shared/IWinterWishMe.sol`, `contracts/DEVIATIONS.md`
- **Verdict: CHANGES (small, about 30 min).**
  - Fix I-1 (one line plus one test) and add I-2 (one test), then merge.
  - Nothing is Critical.
  - The FHE/ACL design is correct, and I found no game-logic bug against the GDD.

## Evidence (real runs)

| Check | Result |
|---|---|
| `npx hardhat test` | **54 passing** (4 s). Heaviest path (resolve + Santa PEEK_CARROT): **gas 406,396, HCU 97,002, depth 97,000**. The limits are 20M HCU per tx and 5M depth. |
| `npm run coverage` | `WinterWishMe.sol`: **100% lines, 100% statements, 95.8% branches, 100% functions**. Plain `npx hardhat coverage` fails with `HardhatFhevmError: Wrong hardhat network config`, so the `SOLIDITY_COVERAGE=true` script is required. |
| Interface | `contracts/contracts/IWinterWishMe.sol` is byte-identical to `shared/IWinterWishMe.sol` ✓ |
| Ownership | The branch touches only `contracts/**`. `export-address.ts` writes only `client/src/chain/address.json`, as Revision 1 §1 requires ✓ |
| x-ray (lite) | nSLOC 532 (`WinterWishMe.sol` 416). 6 test files with 54 tests. 0 fuzz/invariant tests. 1 author. 0 tech-debt markers. The local x-ray is v2 and v2.1 is released. Report files were not written into the worktree, because R is read-only. |
| solidity-auditor (1 pass, default mode) | Run on a scratchpad copy of the in-scope `.sol` files. **Degraded:** 3 of 12 agents returned. 9 died on the API usage limit, and the skill forbids respawning. Result: 1 finding (3/3 agents converged), 1 lead. Report: `C:\Users\nabil\AppData\Local\Temp\claude\s\513971655647\scratchpad\audit\winterwishme-contracts\.solidity-auditor\runs\20261207-034914\full-report.md` |
| Sepolia (K1b / K6) | No `docs/hackathon/DEPLOYMENTS.md` on any branch, so there is no Sepolia deploy or latency data yet. The Revision 1 §5 gate (browser SETUP on Sepolia by 12-09) is still open. I did not re-run `task:play-match` on localhost. |
| Worktree state | There is an uncommitted prettier-only diff in `contracts/test/WinterWishMe.santa.ts` (whitespace, timestamp 03:44, after HEAD). It was not made by me. Commit it or drop it. |

## Focus answers

**(1) FHE correctness and ACL: clean.**
- Every stored handle gets `FHE.allowThis`:
  - `next` in `_drawValue`
  - the flipped `next` in `_flip`
  - `flip` and `rock` in `_santaPeek`
  - `coin`
  - `seed` (allowed before `makePubliclyDecryptable`)
- `FHE.allow` appears once, in `useGoggles`, for `msg.sender` on the current `g.next`. Santa's Goggles grant nothing; they only emit the handle. A peeked handle is always spent (by fire or eject) before the turn can pass, and a later Carrot creates a new handle the player cannot read.
- `makePubliclyDecryptable` is called only inside `_openReveal`, which only `_shoot` (fire/eject), `_santaSecretShot` (fire) and `startGame`/last-snowball (seed) reach.
- **`ebool.wrap(handles[i])` is safe.** Every handle in a reveal batch comes from an internal ebool (`next`, `coin`, `flip`, `rock`) via `FHE.toBytes32`, never from calldata.
- One edge would break this: in 0.11.1, `makePubliclyDecryptable` swaps a zero handle for `asEbool(false)`, which would push a handle that does not match the one revealed. That cannot happen here, because `g.next` is always drawn before the phase becomes `AWAIT_PLAYER` (`_loadRound` and `_apply` both call `_drawNext`).
- Reveal layouts match `_decode`. An encrypted `next` implies `remaining ≥ 2`, because `remaining == 1` forces `r ∈ {0,1}`, which is known. So no encrypted batch carries a seed, and every known pending batch is exactly `[seed]`.

**(2) Game logic vs GDD: no bugs found.** I traced each rule:
- Turn passing: a self-shot plain keeps the turn.
- Sleep skip and wake: `_passTurn` consumes the sleep, and a sleeping player hands Santa another action-set in the same tx.
- Sleep is cleared at reload.
- Mitten: consumed only by FIRE, survives eject and reload, gives ×2 on rock. Santa's conditional mitten is applied in `_settleSantaItems` before the damage calculation.
- Carrot pool accounting uses `original = isRock != flipped` for the player (plaintext and FHE) and for PEEK_CARROT (`flipped = flipEnc`, so the original is K).
- Reload happens only after the last-snowball `[seed]` batch.
- KO is clamped to 4 and returns before turn/draw logic, including inside the in-tx chain, because `_startTurn` sets `AWAIT_PLAYER` before calling Santa and nothing overwrites `OVER`.
- Santa follows §7.2 in order: heal → lullaby → certain → peek (with or without carrot) → dryer band → blind / coin. The integer thresholds match plan review M-2.

**(3) Security: clean for third parties.**
- `resolve` is permissionless, but the outcome is deterministic: KMS signs (handles, cleartexts), `StaleNonce` is checked first, `pendingHandles` is deleted, and the nonce survives `startGame`, so a proof from an old game always fails.
- A third party can only front-run a resolve. That costs the player one reverted tx, and the client treats it as "refresh" (Revision 1 §2).
- No third party can call `fire`, `useGoggles`, `useHairDryer` or `startGame` for someone else.
- No reentrancy (the only external calls go to the FHEVM host contracts).
- Loops are bounded: `_applyQueued` is bounded by calldata, but each slot can be consumed once, so effectively ≤4. The Santa heal loop is ≤4. The in-tx known chain is ≤7, with at most one encrypted draw at the end.
- The only abuse found is the player against their own record (I-1).

**(4) Deviations: all acceptable.** Lead actions:
- Fix the `IWinterWishMe.sol` comment on `nonce` ("increments on every successful resolve"). D2 makes it more frequent, so the client must use `RevealPending.nonce` or the `getGame().nonce` read just before resolving.
- Add D5 (mitten while armed reverts) and D6 (Goggles on a known snowball reverts) to GDD §17. The client must disable those buttons.
- The client rules port (C1) and ChainBackend (C3) must mirror D1, D4, D7 and D10:
  - **D4:** a known shot resolves inside the *action* tx, and Santa's whole action-set can run there. So C3 parses `Resolved`, `ItemUsed`, `RevealPending` and `GameOver` from action-tx receipts too, and the explicit `gas` limit for `fire`/`useHairDryer` (Revision 1 §6) must cover Santa's in-tx chain. Measure the worst case (r=0, n=8 self-plain chain followed by a PEEK_CARROT); suggested ≥1.5M until measured.
  - **D10:** a sleep skip has no event. The director derives "Santa snores through his turn" by diffing `santaAsleep: true→false` with `turn` unchanged. That is acceptable. An event would need an interface change, which is not worth it.

## Critical
None.

## Important

**I-1. A player can reset after a pending result is public: rerolled losses and rerolled deals.** (`WinterWishMe.startGame`; auditor finding [75], 3/3 agents; this is plan review M-6, still open)
- A pending FIRE (the player's shot, or Santa's KO shot) is publicly decryptable before `resolve`. `startGame` has no phase check, so the player can read a losing result and reset. `GameOver(player,false)` is never emitted, and "Verify this match" shows only wins.
- The same applies to the SETUP seed. `deriveRound` is public, so the player can reroll the round-1 deal. For example, n=2 with Goggles gives a guaranteed opening hit, at about 7–20 tries.
- This goes against GDD §8.5 ("must not be predictable or grindable").
- There are no stakes, but fairness is a judging criterion and a judge can find this.
- **Fix (recommended, Option B):** in `startGame`, emit `GameOver(msg.sender, false)` when the old phase is `AWAIT_PLAYER` or `PENDING_REVEAL`. A reset becomes a recorded forfeit.
- **Do not use Option A alone** (revert `WrongPhase` while `PENDING_REVEAL`). If the relayer is down or a decode ever fails, the player's burner game is bricked with no way out. GDD §17 ("Player abandons → startGame resets") needs that escape hatch.
- Add a test: reset during `PENDING_REVEAL` emits `GameOver(false)`, and the old proof then reverts `StaleNonce`.

**I-2. No full-match property test.** (x-ray: stateless_fuzz 0, invariant 0)
- The unit tests cover every branch (95.8%), but none plays random matches to the end. A stuck state, such as a `remainingRocks` underflow or a reveal batch that does not match its decode shape, would only show up on Sepolia.
- **Fix:** one mocha test that plays about 20 seeded random matches with `resolvePending`, using random legal actions and items, until `OVER` (with a step cap). After every step, assert:
  - `remainingRocks ≤ remaining`
  - both bump counts ≤ 4
  - `phase ∈ {AWAIT_PLAYER, PENDING_REVEAL, OVER}`
  - when `PENDING_REVEAL`, `getPendingHandles` is non-empty
- This is mostly the code already in `tasks/play.ts`, moved into the suite.

**I-3. The Sepolia half of K6 is not done** (status, not code). There is no deploy, no `check-fhevm-compatibility` and no latency table. The mixed decode shapes (`(bool,bool)` and `(uint64)` from the real relayer) are still unproven on-chain (plan review I-4). This is blocked on owner keys. It is the Revision 1 §5 gate for 12-09.

## Minor

- **M-1 (lead from the auditor):** a pending reveal has no deadline. Even with I-1 fixed, a player can leave a losing reveal open and move to a new burner. Accept this: no stakes, and the client always resolves. No action.
- **M-2** There are no explicit tests for:
  - the player being unable to user-decrypt Santa's peeked `K` (negative ACL on the Santa Goggles path)
  - the gas of the worst-case in-tx known chain (r=0, n=8)
  - `startGame` during `PENDING_REVEAL` followed by the old proof reverting (covered by I-1's test)
- **M-3** `solhint` code-complexity warnings on `_santaTurn`/`_applyQueued` (D12) are acceptable. The template's `lint` script uses `--max-warnings 0`, so `npm run lint` fails. Either add `// solhint-disable-next-line code-complexity` with the reason, or relax the rule in `.solhint.json`.
- **M-4** The coverage instructions in `contracts/README.md` should say `npm run coverage`, not `npx hardhat coverage` (see Evidence).
- **M-5** Re-run solidity-auditor at full strength (12/12 agents, ideally `--loop 3`) at the pre-submission audit gate. This pass was degraded to 3/12.
