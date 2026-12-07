# Contract decisions where GDD / plan were silent or contradictory

Smallest change that keeps GDD behavior. The client rules port must follow these.

1. **Last snowball is always known.** `remaining == 1` implies `r ∈ {0, 1}`, so it is plaintext (Revision 1 §4). Its reveal batch is `[seed]` only; the `(+ seed)` variants of GDD §9.2 never occur. Santa's PEEK / COIN / PEEK_CARROT only happen with `remaining >= 2`.
2. **Nonce** increments on every applied outcome, not only on `resolve`: also on `startGame` (monotonic across resets) and on known-snowball shots applied in the action tx. One `resolve` can therefore bump it more than once when Santa's follow-up shots are known. Always read `getGame().nonce` right before resolving.
3. **`resolve` check order:** `StaleNonce` first, then `NoPendingReveal`, then `checkSignatures`. A racing second resolve always gets `StaleNonce`.
4. **Known outcomes chain in one tx.** A known shot applies immediately; if the turn stays with or returns to Santa he acts again in the same tx (bounded by `remaining`, at most 8).
5. **Mitten while already armed** reverts `ItemNotUsable` (no stacking). An armed mitten survives Hair Dryer ejects, including a reload, and is consumed by the next fired shot.
6. **Goggles on a known snowball** reverts `ItemNotUsable` (nothing secret to see).
7. **Coin flip:** revealed `coin == true` → Santa aims at the player.
8. **PEEK_CARROT** has a public aim (`aimPublic = true`, `atSanta = false`). PEEK and COIN have `aimPublic = false`.
9. **Santa item events:** Goggles emit `ItemUsed` + `GogglesUsed(handle K)` at action time (K is never ACL-granted). The conditional Mitten (PEEK) and the Carrot (PEEK_CARROT) emit `ItemUsed` at resolve, only when actually consumed.
10. **Sleep skip** emits no event; the skipped side's `*Asleep` flag turns false and `turn` stays with the shooter. `Asleep(actor)` is emitted when a Music Box is used.
11. **Extra public pure helpers** beyond `IWinterWishMe`: `deriveRound(seed, round)` and `drawThreshold(r, n)` for client parity checks.
12. **Lint:** `solhint` reports `code-complexity` > 8 on `_santaTurn` and `_applyQueued`, and line length in the lead-owned `IWinterWishMe.sol`. Left as is: splitting them would only hide the GDD §7.2 / §6 order.
