# Contract decisions where GDD / plan were silent or contradictory

Smallest change that keeps GDD behavior. The client rules port must follow these.

1. **Last snowball is always known.** `remaining == 1` implies `r ∈ {0, 1}`, so it is plaintext (Revision 1 §4). Its
   reveal batch is `[seed]` only; the `(+ seed)` variants of GDD §9.2 never occur. Santa's PEEK / COIN / PEEK_CARROT
   only happen with `remaining >= 2`.
2. **Nonce** increments on every applied outcome, not only on `resolve`: also on `startGame` (monotonic across resets)
   and on known-snowball shots applied in the action tx. One `resolve` can therefore bump it more than once when Santa's
   follow-up shots are known. Always read `getGame().nonce` right before resolving.
3. **`resolve` check order:** `StaleNonce` first, then `NoPendingReveal`, then `checkSignatures`. A racing second
   resolve always gets `StaleNonce`.
4. **Known outcomes chain in one tx.** A known shot applies immediately; if the turn stays with or returns to Santa he
   acts again in the same tx (bounded by `remaining`, at most 8).
5. **Mitten while already armed** reverts `ItemNotUsable` (no stacking). An armed mitten survives Hair Dryer ejects,
   including a reload, and is consumed by the next fired shot.
6. **Goggles on a known snowball** reverts `ItemNotUsable` (nothing secret to see).
7. **Coin flip:** revealed `coin == true` → Santa aims at the player.
8. **PEEK_CARROT** has a public aim (`aimPublic = true`, `atSanta = false`). PEEK and COIN have `aimPublic = false`.
9. **Santa item events:** Goggles emit `ItemUsed` + `GogglesUsed(handle K)` at action time (K is never ACL-granted). The
   conditional Mitten (PEEK) and the Carrot (PEEK_CARROT) emit `ItemUsed` at resolve, only when actually consumed.
10. **Sleep skip** emits no event; the skipped side's `*Asleep` flag turns false and `turn` stays with the shooter.
    `Asleep(actor)` is emitted when a Music Box is used.
11. **Extra public pure helpers** beyond `IWinterWishMe`: `deriveRound(seed, round)` and `drawThreshold(r, n)` for
    client parity checks.
12. **Lint:** `.solhint.json` allows `code-complexity` 10 (`_santaTurn`, `_santaReply`, `_applyQueued` follow the GDD
    §7.2 / §6 order; splitting them would hide it) and lines up to 160 (`IWinterWishMe.sol`), and turns off the
    `use-natspec` and `gas-*` advice rules. `WinterWishMe.sol` and `IWinterWishMe.sol` are frozen as deployed on Sepolia
    v2 (any edit changes the metadata hash and breaks Etherscan verification), so they are also in `.prettierignore`.

## v2: one wait per exchange (`PendingKind.EXCHANGE`)

When the player fires an **encrypted** snowball and Santa could get the turn, `fire` also computes Santa's reply for
both possible outcomes of that shot, and one public-decrypt batch reveals both. `resolve` applies the player's shot,
then Santa's reply, then draws the player's next snowball.

13. **Branches are public functions of the player's shot.** Pool, bumps (incl. Mitten), KO and turn after the shot
    depend only on the revealed `playerShell`, so Santa's item/aim decisions per branch are plaintext
    (`planReply(player, rock)`, the same `_plan` that `resolve` re-runs on the real state). Only Santa's own secrets are
    encrypted and merged with `FHE.select(playerShell, branchR, branchS)`:
    - `K` = Santa's snowball: `lt(uint16(randEuint8()), select(playerShell, thrR, thrS))`, `thr = ceil(r*256/n)` on 16
      bits so certain pools (0 / 256) need no plaintext case. One random byte serves both branches.
    - `santaShell` (as fired) = `K`, or `K or true` for PEEK_CARROT.
    - `aux` = `coin` (COIN) or `not K` (PEEK_CARROT flipEnc).
14. **Reveal layout** `[playerShell, santaShell, aux?, seed?]`, all distinct, non-trivial handles. `aux` is present iff
    an acting branch's plan is COIN or PEEK_CARROT; `seed` iff `remaining == 2` when the exchange opened (Santa would
    fire the last snowball). No separate "Santa acts" handle: it is `acts` of the revealed branch.
15. **Santa never uses the Hair Dryer in an exchange reply** (it would need its own reveal mid-reply). Where v1 would
    dry (0.4 ≤ p ≤ 0.6, no Goggles) he plays blind instead. v1 `_santaTurn` (with the dryer) still runs for Santa's
    extra turns (self-shot snow, sleeping player) and after the player's certain (plaintext) shots.
16. **Unused reply samples are discarded.** If the revealed branch has no reply (self-shot snow, KO), `santaShell` was
    never part of the pool; the player's next snowball is drawn fresh. Revealing it leaks nothing about it.
17. **Santa's Goggles in a reply** emit `ItemUsed` only, at resolve (no `GogglesUsed`; its handle is the merged `K`).
    All reply item uses are emitted at resolve, in order: compresses, music box, goggles, mitten, then the shot
    (conditional mitten / carrot just before the shot, only when consumed).
18. **Plain FIRE reveal remains** when Santa cannot reply in either branch (Santa asleep; self-shot with a KO-ing rock).
    Certain player shots still apply in the action tx (v1 rules 1, 4).

## v3: no free re-roll of round 1 (`SETUP_REROLL_DELAY`)

19. **`startGame` reverts `WrongPhase` while the caller's SETUP reveal is pending**, until `SETUP_REROLL_DELAY` (10
    minutes) has passed since it opened (`Game.setupSince`). The SETUP seed is public before `resolve` and `deriveRound`
    is `pure`, so a free restart let a player read the round-1 deal and re-roll it (audit 2026-12-09, 9 of 12 agents).
    After the delay the restart is allowed again, so a relayer stall cannot lock a player out. A pending shot or eject
    reveal can still be abandoned at once: that is a recorded forfeit, not a re-roll. The client finishes a pending
    SETUP instead of restarting it.
