# WINTER WISH ME — Game Design Document

| Field | Value |
|---|---|
| Document | Game Design Document (GDD) |
| Project | Winter Wish Me (working title) |
| Version | 1.1 (post builder-check) |
| Date | 2026-12-07 |
| Status | Draft for approval |
| Target event | Zama Developer Program, Mainnet Season 5, Confidential Gaming bounty |
| Submission deadline | 2026-12-14 23:59 AOE (= 2026-12-15 11:59 UTC = 2026-12-15 18:59 WIB) |
| Platform | Web (desktop browser first), Ethereum Sepolia testnet |
| Engine / stack | three.js + TypeScript + Vite (client), Solidity + Zama FHEVM (on-chain) |
| Reference doc | `ZAMA_S5_BRIEF.md` (bounty brief, criteria, resources) |

---

## Table of Contents
1. Executive Summary
2. Bounty Alignment
3. Design Pillars
4. Game Overview and Core Loop
5. Rules and Mechanics
6. Items
7. Santa AI
8. Confidentiality and Fairness Design
9. Technical Architecture
10. Latency and "Seamless" Strategy
11. Wallet and Onboarding Flow
12. Art Direction (3D)
13. Animation List
14. Audio Design
15. UI / UX
16. Narrative, Tone and Copy
17. Edge Cases and Rule Clarifications
18. Testing and QA
19. Production Schedule
20. Risks and Mitigations
21. Submission Deliverables
22. Approaches Considered
23. Decisions Log and Builder Latitude
24. Glossary

---

## 1. Executive Summary

### 1.1 High concept
A turn-based, first-person "snowball cannon roulette" duel against a lazy, tipsy Santa, played at a snowy picnic table. The cannon is loaded with a known number of plain snowballs and rock-filled snowballs. The order is secret, and the secret lives encrypted on-chain, where nobody can see it: not the player, not Santa, not the developer.

### 1.2 Elevator pitch
> Santa is fat, lazy, and three eggnogs deep. You both sit at a table in the snow with a cannon full of snowballs, and some of them have rocks inside. Point it at Santa or at yourself. Every rock gives someone a bump on the head. Four bumps and you're out cold. The rocks are encrypted with FHE, so no blockchain explorer can save you.

### 1.3 Genre and references
- Genre: turn-based push-your-luck / bluffing duel (shell-roulette genre), slapstick comedy.
- Mechanical lineage: the shell-roulette genre (known live/blank counts, hidden order, shoot-self-or-opponent, table items). **We borrow mechanics only.** Name, characters, items, setting, art and audio are original. The submission never names the reference game.

### 1.4 Target audience
- Bounty judges (crypto-native devs evaluating FHE use, fairness and fun).
- Web3 players and casual browser players who enjoy short, funny, tense games.

### 1.5 Unique selling points
1. **A game that only works because state is encrypted.** On a transparent chain the next snowball would be readable on an explorer and the game would be dead.
2. **An AI opponent that reasons over secrets it cannot see.** Santa's peek-based decisions are computed homomorphically (`FHE.select`), so even the bot never "sees" the plaintext.
3. **Provable fairness.** Every snowball is generated on-chain with `FHE.randEuint8` and revealed with a KMS decryption proof verified on-chain (`FHE.checkSignatures`).
4. **Absurd slapstick tone**: cartoon bumps, a hiccuping Santa, a cannon on a spinning cake stand.

### 1.6 Session length
One match ≈ 6–12 minutes (2–5 rounds). The exact time depends on chain latency (see §10).

---

## 2. Bounty Alignment

| Bounty requirement / criterion | How Winter Wish Me satisfies it | Section |
|---|---|---|
| Game built on Zama Protocol, deployed on Sepolia | `WinterWishMe.sol` inherits `ZamaEthereumConfig` and is deployed and verified on Sepolia | §9 |
| Smart contract + frontend + working demo website | Contract + three.js web client hosted on Vercel/Netlify | §9, §21 |
| Clear documentation | README, architecture doc, fairness doc, how-to-play | §21 |
| 3-min video pitch, real person, no AI video/voice | Team member on camera + gameplay capture | §21 |
| X post / thread | Launch thread with GIFs | §21 |
| **Gameplay & UX**: fun, intuitive, encrypted state feels simple | One-click actions, zero wallet popups during play, diegetic table UI, slapstick feedback | §5, §10, §11, §15 |
| **Confidentiality design**: what is encrypted, does it matter, would it break if public | The next snowball, peek results and Santa's secret-informed choices are encrypted. If public, every turn would be trivially optimal and the game collapses | §8 |
| **Fairness**: on-chain randomness, verifiable outcomes | `FHE.randEuint8` CSPRNG. Every reveal is proof-checked on-chain. In-game Fairness Ledger links each snowball to its tx | §8.4 |
| **Functionality**: full round playable and verifiable end-to-end on Sepolia | Entire game logic on-chain, client only renders. E2E script plays a full match on Sepolia | §9, §18 |
| **Demo quality** | Scripted 3-min storyboard | §21.2 |
| **Code quality**: clean, tested, documented | Hardhat unit tests (mock FHE), Sepolia E2E script, NatSpec, lint | §18 |

---

## 3. Design Pillars
1. **Secret drives every decision.** Each mechanic either creates hidden information, uses it, or reveals it.
2. **Slapstick, never gore.** Damage is cartoon bumps and dizzy stars. Santa's tipsiness is visual comedy only and never a game mechanic.
3. **Seamless feel.** The player never stares at a spinner. Every chain wait is covered by an in-world animation that belongs to the moment.
4. **Readable in one glance.** Counts, bumps and items are physical objects on the table.
5. **Provably fair.** Anyone can audit any snowball.

Anti-goals (failure even if it "works"):
- Wallet popup per action.
- A loading bar between turns.
- Any mechanic where the secret could be read from chain state or calldata.
- Visual or naming overlap with the reference game.

---

## 4. Game Overview and Core Loop

### 4.1 Setting
A snowy forest clearing at dusk. A wooden picnic table covered in snow sits between the player (first person) and Santa. Behind Santa: a decorated Christmas tree, a pile of presents, and a sleigh parked crooked in a snowbank. String lights hang between pine trees. On the table, a small brass snowball cannon with a ribbon sits on a rotating cake stand (lazy susan) that spins to aim.

### 4.2 Core loop (per turn)
```
Look at the table (counts, items, bumps)
  -> optionally use items (instant, or info-gathering)
  -> choose a target: SANTA or MYSELF
  -> cannon fires
  -> snowball revealed: PLAIN SNOW (fwump) or ROCK (BONK + bump)
  -> turn passes, or continues (self-shot with snow = extra turn)
```

### 4.3 Match loop
```
Start match (both 0 bumps)
  -> Round: load cannon (N snowballs, R rocks announced), deal items
     -> alternate turns until cannon empty or someone KO'd
  -> cannon empty and nobody KO'd -> reload (new N/R, new items), bumps persist
  -> someone reaches 4 bumps -> KO -> match over
```

### 4.4 Win / lose
- Win: Santa reaches 4 bumps (KO).
- Lose: the player reaches 4 bumps (KO).
- No draws: at most one bump-dealing shot resolves at a time.

---

## 5. Rules and Mechanics

### 5.1 Constants (tunable, defaults)
| Name | Default | Notes |
|---|---|---|
| `MAX_BUMPS` | 4 | KO at 4 |
| `MIN_SHELLS` / `MAX_SHELLS` | 2 / 6 | Snowballs per load (2..8 until 2026-12-11) |
| Rocks per load | 1 … N-1 | At least one rock and one plain snowball |
| `ITEMS_PER_ROUND` | 2 per side | Dealt at every load |
| `MAX_ITEM_SLOTS` | 4 per side | Overflow items are discarded |
| `ROCK_DAMAGE` | 1 bump | 2 with One-Ton Weight |

### 5.2 Round setup (reload)
1. N ∈ [2, 6] (was [2, 8] until 2026-12-11: shorter rounds) and R ∈ [1, N-1] are derived from the round's revealed FHE seed (§8.5). Both are **public** once revealed.
2. Show the lineup animation: R rock-balls and N-R plain balls on the table, then they're dumped into the cannon's hopper (order hidden).
3. Deal `ITEMS_PER_ROUND` random items to each side's table slots, derived from the same seed and capped at `MAX_ITEM_SLOTS`.
4. Sleep status is **cleared** for both sides at reload.
5. The **player always acts first** in every round.

### 5.3 Turn structure
On their turn, the active side may do these in any order:
- Use any number of items it owns (see §6 for which items need their own transaction).
- Then **fire** exactly once, at itself or at the opponent.

### 5.4 Resolving a shot
| Target | Snowball | Result |
|---|---|---|
| Opponent | Plain | Nothing. Turn passes. |
| Opponent | Rock | Opponent +1 bump (+2 with Weight). Turn passes. |
| Self | Plain | Nothing. **Shooter takes another turn.** |
| Self | Rock | Shooter +1 bump (+2 with Weight). Turn passes. |

- "Turn passes" is overridden by **Lullaby Music Box**: if the opponent is asleep, they skip that turn and the shooter acts again (§6).
- After each shot, the remaining-count display updates (one fewer rock or one fewer plain).
- When the cannon is empty and both sides are below 4 bumps, the next round loads (§5.2).

### 5.5 Knowledge model (who knows what)
| Information | Player | Santa (contract logic) | Public / explorer |
|---|---|---|---|
| N, R, remaining counts | yes | yes | yes |
| Items on table | yes | yes | yes |
| Bumps | yes | yes | yes |
| Next snowball (undrawn) | — (doesn't exist yet) | — | — |
| Next snowball (drawn, unrevealed) | only if the player used Goggles | only inside encrypted computation, if Santa used Goggles | no |
| Revealed snowballs | yes | yes | yes (with proof) |

---

## 6. Items

All items sit visibly on each side's half of the table. Using one plays a short animation that both sides see. Items are consumed on use.

| # | Item | Effect | Tx needs | FHE technique |
|---|---|---|---|---|
| 1 | **Rudolph Goggles** | Privately peek at the next snowball. Only the user learns it. | Own tx + private decrypt | `FHE.allow(next, player)`, then user decryption (EIP-712) |
| 2 | **Snow Compress** | Remove 1 bump. Can be used anytime, has no effect at 0 bumps. | Bundled into fire tx | — |
| 3 | **Magic Carrot** | Swap the next snowball's content (rock ↔ plain) without revealing it. | Bundled into fire tx | `FHE.not` on encrypted ebool |
| 4 | **Hair Dryer** | Melt the next snowball out of the cannon. Its content is revealed publicly and it doesn't count as a shot. Turn continues. | Own tx + public decrypt | `FHE.makePubliclyDecryptable` + `FHE.checkSignatures` |
| 5 | **Lullaby Music Box** | The opponent dozes off and skips their next turn. Can't be used while the opponent is already asleep. | Bundled into fire tx | — |
| 6 | **One-Ton Weight** | A cartoon "1T" weight packed into the next snowball. If that snowball is a rock, it deals 2 bumps. A plain snowball wastes it. | Bundled into fire tx | Damage applied after reveal |

Notes:
- All items are used **on the owner's own turn only**. "Anytime" for Snow Compress means it can be used at any bump count, including 0, where it does nothing.
- Goggles and Hair Dryer produce information the actor wants **before** deciding, so each gets its own transaction.
- Compress, Carrot, Music Box and Weight are **queued locally**: their animations play instantly when clicked (optimistic). The queue is **flushed on-chain, in click order, with the next chain action**, whether that's `fire`, `useGoggles` or `useHairDryer` (§9.2). Effects therefore always apply in the order the player saw them.
- Carrot flips the **chambered** snowball. If that snowball is then Hair-Dryered, the flip applied to the ejected one.
- The Weight arms the **next fired shot** (contract/code name: `MITTEN`, `mittenArmed`; item id 6 unchanged). It survives a Hair Dryer ejection and applies to whatever is fired next this turn. It's wasted if that snowball is plain.
- Carrot after Goggles (player): the client flips the known value locally, so the player still knows the content.
- Hair Dryer on the last snowball empties the cannon and triggers reload.
- Item drop weights (default, equal): each item 1/6. Builder may tune.

Flavor text (UI tooltips):
- Rudolph Goggles: "Red-nose vision. Sees through snow, not through your bad choices."
- Snow Compress: "Cold. Wet. Medically questionable."
- Magic Carrot: "Wave it at the cannon. Things get… swapped."
- Hair Dryer: "Plugged into what, exactly? Don't ask."
- Lullaby Music Box: "Plays the most boring song ever written."
- One-Ton Weight: "Borrowed from a cartoon. Do not drop on toes."

---

## 7. Santa AI

Santa is a **smart** opponent: he reasons with probabilities like a real player. His "drunk" look (red nose, hiccups, wobble, eggnog mug) is **cosmetic only** and never affects his decisions.

### 7.1 Information available to Santa
- Public: remaining rocks `r`, remaining total `n`, both sides' bumps and items, whether the player is asleep.
- Private (encrypted): the next snowball's value `K`, only if Santa used Goggles this turn. `K` is never decrypted for Santa. Decisions that depend on it are computed with `FHE.select`, and the result becomes public only when the shot is revealed.

### 7.2 Decision procedure (executed in one transaction per Santa action-set)
Let `p = r / n` (public).

1. **Heal:** if Santa has ≥1 bump and owns Snow Compress, use it (repeat while useful).
2. **Lullaby:** if Santa owns Music Box and the player is awake, use it.
3. **Certain outcomes:**
   - `p == 1` (all rocks): use the One-Ton Weight if owned. Target = PLAYER.
   - `p == 0` (all plain): target = SELF (free extra turn).
4. **Uncertain (0 < p < 1):**
   - a. If Santa owns **Goggles**, use them. `K` = encrypted next value (true = rock). His policy is "aim at the player iff rock", so his aim **is** `K` and stays encrypted until the shot reveals.
     - If Santa also owns **Carrot**: `next' = FHE.or(K, true)` (a plain snowball is flipped to rock, a rock stays rock), with `flipEnc = FHE.not(K)`. Target = PLAYER (public). Weight used if owned (public). Reveal `[next', flipEnc]`. Carrot is consumed only if `flipEnc` is revealed true (otherwise Santa "pockets it back").
     - Else: aim = `K`. If Santa owns the Weight, it's armed conditionally: it's consumed and doubles damage only if `K` is revealed true. Reveal `[K]`.
   - b. Else if Santa owns **Hair Dryer** and `0.4 ≤ p ≤ 0.6`: use the Hair Dryer (own reveal cycle), then re-run the procedure on the new state.
   - c. Else (blind):
     - `p > 0.5` → target PLAYER (use the Weight if owned).
     - `p < 0.5` → target SELF.
     - `p == 0.5` → coin flip `c = FHE.randEbool()`, revealed with the shot. Reveal `[next, c]`.
5. Fire.

Implementation rule: every reveal batch contains **distinct handles only**. Santa's policy collapses `select(K, PLAYER, SELF)` to `K` itself, so the contract reveals `K` and applies the policy in plaintext inside `resolve`. Same result, fewer handles, no duplicate-handle risk.

### 7.3 Behavior notes
- Santa's item use is visible before the shot, so it becomes a "tell". If Santa puts on the Goggles, the player knows he knows. If he then uses the Carrot, the player knows the snowball is now a rock, and it's coming for them.
- When Santa's aim depends on a secret (peek or coin flip), the aim itself is **not** shown before the outcome. Instead the cake stand spins wildly (Santa gives it a drunk shove) during the suspense loop and stops on the target exactly when the decrypt arrives. A constraint becomes a gag.
- Blind shots (no secret involved) show the aim immediately, before the suspense loop.
- Santa never cheats: he can't read the plaintext and he has no access the player lacks, except running the contract's encrypted logic.
- Personality barks are cosmetic. Examples: "Ho ho… hic!", "Numbers don't lie, kid. Neither do rocks.", "Five more minutes…" (when asleep).
- Difficulty: a single difficulty level. Builder may add small blind-play randomness if playtests show Santa too strong.

---

## 8. Confidentiality and Fairness Design

### 8.1 What is encrypted
| Value | Type | Who can decrypt | Becomes public when |
|---|---|---|---|
| Next snowball (drawn) | `ebool` (true = rock) | Contract (`allowThis`). Player only after Goggles (`allow`) | Fired or Hair-Dryered (`makePubliclyDecryptable`) |
| Santa's peek knowledge / secret-informed aim | same handle as next snowball (`K`) | Nobody (contract computes on it) | With the shot |
| Santa's conditional Carrot flip | `ebool` (`FHE.not(K)`) | Nobody | With the shot |
| Coin flip at p = 0.5 | `ebool` | Nobody | With the shot |
| Next round's seed (N, R, item deals) | `euint64` | Nobody | With the last snowball of the current round (or at match start) |

Everything else (counts, bumps, items, turn, revealed history) is plaintext public state.

### 8.2 "Would it break if public?"
Yes, completely:
- If the next snowball were visible on-chain, every turn would have one obviously correct move. No risk, no bluff, no game.
- Goggles would be worthless (everyone could peek for free).
- Santa's peek-based choices would let the player read the snowball from his decision before the shot.
Encryption is the game.

### 8.3 Snowball generation (lazy draw)
The order is never pre-shuffled. Each snowball is drawn **on demand**: the first time the next snowball is needed (Goggles, Carrot, Hair Dryer, or fire). Since at most one drawn snowball is ever unrevealed, the remaining counts `r`, `n` are always public plaintext.

```solidity
// p(rock) = r / n, approximated on a 256-step scale
uint16 threshold = uint16((uint256(r) * 256 + n - 1) / n); // ceil, public
if (r == n)      next = FHE.asEbool(true);
else if (r == 0) next = FHE.asEbool(false);
else             next = FHE.lt(FHE.randEuint8(), uint8(threshold)); // rand in [0,255]
FHE.allowThis(next);
```
- Distribution: equivalent to drawing from a shuffled sack. Bias ≤ 1/256 per draw from the 8-bit scale. This is documented in the fairness doc.
- Pool accounting after reveal uses the **original** value: `original = revealed XOR flipped`. A Carrot changes the chambered snowball, never the remaining pool.
- HCU per draw ≈ 23,000 (rand) + ~52,000–59,000 (lt) ≪ 5,000,000 depth / 20,000,000 global per tx.

### 8.4 Reveal and verification
1. The actor's tx marks the needed handles with `FHE.makePubliclyDecryptable` and stores them as `pendingHandles` with a `pendingKind` (FIRE or EJECT).
2. The client calls `sdk.decryption.decryptPublicValues(pendingHandles)` and gets `clearValues`, `abiEncodedClearValues`, `decryptionProof`.
3. Anyone calls `resolve(abiEncodedClearValues, decryptionProof)`. The contract runs `FHE.checkSignatures(pendingHandles, abiEncodedClearValues, decryptionProof)` (reverts if invalid), decodes, applies results, clears `pendingHandles` (replay protection), advances the game, and runs Santa's next action-set if it's his turn.
4. Every resolution emits an event with the handle(s), clear value(s) and tx hash. These feed the **Fairness Ledger** (§15).

### 8.5 Round seed (N, R, items)
N, R and the item deals are public once a round starts, but they must not be predictable or grindable beforehand. `block.prevrandao` is rejected: a player who learns a shot's result at decrypt time could delay the reload-triggering `resolve` until a block with a favorable value.

Instead:
- When a tx consumes the **last** snowball of a round (fire or Hair Dryer with `remaining == 1`), the same tx also draws `seed = FHE.randEuint64()` and adds it to that reveal batch. The reload values arrive with the last shot. No extra round-trip.
- `startGame()` draws the round-1 seed and opens a SETUP reveal (one cycle, covered by the intro animation).
- `resolve` derives everything in plaintext from the revealed seed: `h = keccak256(abi.encode(seed, round))`, `N = 2 + h % 5`, `R = 1 + (h >> 8) % (N - 1)`, items from successive bytes of `h` (`% 6 + 1`). The modulo bias is negligible and documented.
- The seed is committed in the same tx as an action the player can't undo, so it can't be grinded.

### 8.6 ACL rules
- Every stored handle gets `FHE.allowThis`.
- `FHE.allow(next, player)` **only** on Goggles use.
- Never `allow` any handle to Santa logic or third parties. The contract computes on it directly.
- `makePubliclyDecryptable` only at fire or eject.

---

## 9. Technical Architecture

### 9.1 Components
```
[Browser]
  three.js scene + Animation Director
  Game Store (mirrors chain state, optimistic queue)
  Chain Client (viem, burner account)
  FHE Client (@zama-fhe/sdk, web relayer)
        |  JSON-RPC (Sepolia)            |  Relayer / KMS (public & user decrypt)
        v                                 v
[Sepolia]  WinterWishMe.sol (ZamaEthereumConfig)  <->  Zama FHEVM host contracts
```
No backend server.

### 9.2 Contract: `WinterWishMe.sol`
- Pragma `^0.8.24`, solc 0.8.27 (template config), `evmVersion: cancun`.
- Inherits `ZamaEthereumConfig`.
- One game per player address (the burner address is the player).

State (per game):
```solidity
struct Game {
    uint8  playerBumps; uint8 santaBumps;
    uint8  remaining;   uint8 remainingRocks;      // public pool
    uint8  round;
    uint8[4] playerItems; uint8[4] santaItems;     // 0 = empty slot
    bool   playerAsleep; bool santaAsleep;
    bool   nextDrawn;  ebool next;                 // chambered snowball
    bool   flippedPublic;                          // player's Carrot (public)
    bool   mittenArmed;                            // public weight (item 6) armed for next fired shot
    SantaMode santaMode;                           // NONE | PEEK | PEEK_CARROT | COIN  (how to read Santa's reveal)
    bool   santaMittenConditional;                 // Santa weight (item 6) applies iff revealed rock
    bool   seedPending;                            // reveal batch includes next-round seed
    Turn   turn;                                   // PLAYER | SANTA
    Phase  phase;                                  // IDLE | AWAIT_PLAYER | PENDING_REVEAL | OVER
    PendingKind pendingKind;                       // SETUP | FIRE | EJECT
    Actor  pendingActor;                           // who fired/ejected
    bytes32[] pendingHandles;                      // distinct handles, fixed order per kind/mode
    uint64 nonce;                                  // increments per resolve
}
mapping(address => Game) games;
```

External functions (`slots` = the locally queued instant items, flushed in click order before the action):
| Function | Caller | Purpose |
|---|---|---|
| `startGame()` | player | Reset or create the game, draw the round-1 seed, phase = PENDING_REVEAL (SETUP) |
| `useGoggles(uint8[] slots, uint8 gogglesSlot)` | player | Apply queued items, draw next if needed, `FHE.allow(next, msg.sender)`, consume Goggles. Emits `GogglesUsed(handle)`. No reveal |
| `useHairDryer(uint8[] slots, uint8 dryerSlot)` | player | Apply queued items, draw next if needed, mark public (+ seed if last snowball), phase = PENDING_REVEAL (EJECT) |
| `fire(uint8[] slots, bool atSanta)` | player | Apply queued items, draw next if needed, mark public (+ seed if last snowball), phase = PENDING_REVEAL (FIRE) |
| `resolve(address player, bytes clear, bytes proof)` | anyone | Verify and apply the pending reveal, advance turn/round/KO, run Santa's action-set if it's his turn (which may set a new pending reveal) |
| `getGame(address)` | view | Full public state + current handles |

Reveal batch layouts (all handles distinct; `abi.decode` shape follows the layout):
| Kind / mode | Handles | Decode |
|---|---|---|
| SETUP | `[seed]` | `(uint64)` |
| Player FIRE / EJECT | `[next]` (+ `seed` if last) | `(bool)` / `(bool,uint64)` |
| Santa blind FIRE | `[next]` (+ `seed`) | as above |
| Santa COIN | `[next, coin]` (+ `seed`) | `(bool,bool)` / `(bool,bool,uint64)` |
| Santa PEEK | `[K]` (+ `seed`) | `(bool)` / `(bool,uint64)`; aim = rock ? player : self |
| Santa PEEK_CARROT | `[next', flipEnc]` (+ `seed`) | `(bool,bool)` / `(bool,bool,uint64)`; target player |

Events: `GameStarted`, `RoundLoaded(round, n, r, playerItems, santaItems)`, `ItemUsed(actor, item)`, `GogglesUsed(actor, handle)`, `RevealPending(kind, actor, handles)`, `Resolved(kind, actor, targetIsPlayer, isRock, damage, nonce)`, `SantaAsleep`, `PlayerAsleep`, `BumpsChanged(player, santa)`, `GameOver(playerWon)`.

Guards: `phase` checks on every call, item slot ownership, `pendingHandles.length > 0` for `resolve`, `delete pendingHandles` after success.

### 9.3 Santa's action-set inside `resolve`
When a resolve ends with `turn == SANTA` (and Santa is awake), the same tx runs §7.2 up to and including Santa's fire or Hair Dryer, which sets a new `PENDING_REVEAL`. If Santa is asleep, his turn is skipped in the same tx and control returns to the player.

Santa's reveal layout depends on `santaMode` (see the table in §9.2). The contract records the mode when Santa acts, and `resolve` decodes accordingly. Pool accounting uses the original value: for PEEK_CARROT, `original = !flipEnc` revealed (the flip happened iff the original was plain).

### 9.4 Frontend modules
| Module | Responsibility |
|---|---|
| `scene/` | three.js scene, camera, lights, models, materials (toon), snow particles, post-processing |
| `director/` | Animation timeline queue: plays clips, loops "suspense" clips until a chain promise resolves, never blocks input that doesn't need the chain |
| `store/` | Canonical game state from `getGame` + events, optimistic overlay for queued items, local private knowledge (Goggles result) |
| `chain/` | viem public + wallet clients, burner account management, nonce management, tx send with retry/gas bump |
| `fhe/` | `@zama-fhe/sdk` setup (`createConfig`, `sepolia`, `relayers: { [sepolia.id]: web() }`), `decryptValues` for Goggles, `decryptPublicValues` for reveals |
| `ui/` | HTML/CSS overlay: title, onboarding, HUD, tooltips, ledger drawer, toasts |
| `audio/` | Web Audio: music, SFX, barks |

Hosting: static (Vercel or Netlify) with headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. All assets are self-hosted (same origin) so COEP doesn't block them.

### 9.5 Tooling
- Contracts: `fhevm-hardhat-template` (`@fhevm/solidity ^0.11.x`, `@fhevm/hardhat-plugin`, hardhat-deploy, typechain).
- Client: Vite + TypeScript, `three`, `viem`, `@zama-fhe/sdk`.
- Version check on day 1: confirm the `@zama-fhe/sdk` release works against the contract's `@fhevm/solidity` version on Sepolia (§20).

---

## 10. Latency and "Seamless" Strategy

### 10.1 The constraint
Every hidden outcome lives on-chain, so it can't be instant. One reveal = tx inclusion (Sepolia block ≈ 12 s) + KMS public decryption (seconds, to be measured on day 1). Target: **no reveal feels like waiting**.

### 10.2 Techniques
1. **Zero popups:** a burner wallet signs everything (§11).
2. **One tx per decision:** instant items are queued locally and bundled with `fire` into a single tx.
3. **Optimistic animation:** clicking an instant item plays its animation immediately. Choosing a target starts the fire sequence (cake stand spins, fuse lights) the moment the tx is sent.
4. **Show results at decrypt time, not at settle time:** once `decryptPublicValues` returns (KMS-signed), the client plays the outcome immediately. The `resolve` tx mines in the background while the outcome and Santa's "thinking" animations play.
5. **Santa's turn rides the resolve tx:** no extra round-trip. His thinking and fidgeting animations (scratch beard, sip eggnog, hiccup) cover the next decrypt.
6. **Suspense loops:** each wait has a loopable clip (fuse sputtering, cannon trembling, Santa squinting). If chain time exceeds the clip, it loops seamlessly. No spinners. There's only a small diegetic hint ("the elves are checking the snow…") after 20 s.
7. **Pre-warm:** the SDK, relayer keys and burner nonce are initialized during the title screen.

### 10.3 Wait budget per action (targets; measure on day 1)
| Action | Chain path | Covered by |
|---|---|---|
| Instant item | none until fire | Instant optimistic clip |
| Fire | tx + public decrypt | Aim spin + fuse + suspense loop (target 10–20 s) |
| Goggles | tx + user decrypt | Goggles fogging up, wipe, focus |
| Hair Dryer | tx + public decrypt | Dryer whirring, snowball slowly melting |
| Santa turn | (inside resolve) + public decrypt | Santa thinking/fidget + item clips + aim (blind) or wild cake-stand spin (secret aim) + fuse |
| Reload | seed arrives with the last snowball's reveal | Lineup + hopper animation |
| Match start | `startGame` tx + SETUP decrypt | Santa waddles in, sits, cracks knuckles (intro) |

If the measured decrypt time makes a fire exceed ~25 s, fallback: shorten other clips and add the diegetic hint.

---

## 11. Wallet and Onboarding Flow

### 11.1 Burner (session) wallet
- On first visit the client creates a burner private key (viem `generatePrivateKey`) and stores it in `localStorage`. It's labeled testnet-only.
- Main wallet (MetaMask etc.) is used **once**: "Fund your sled" sends ~0.02 Sepolia ETH (amount TBD after gas profiling) to the burner. That's the only popup.
- All gameplay txs and EIP-712 signatures (Goggles user-decrypt) are signed by the burner silently.
- "Cash out" button: burner sends its remaining balance back to the main wallet (no popup, burner-signed).
- If the burner balance runs low mid-match, a non-blocking toast offers a top-up.

### 11.2 First-time flow
```
Title -> "Play" -> Connect wallet -> (wrong network? switch to Sepolia)
      -> Fund burner (1 popup) -> How to play (3 cards, skippable)
      -> Match starts
```
- Link to Sepolia faucets is shown if the main wallet has no ETH.
- Stretch (not in scope unless time allows): dev-funded "Quick Play" drip so judges need no wallet.

### 11.3 Resume
The game state is on-chain and keyed by the burner address. Reloading the page resumes the match. If a reveal is pending, the client re-runs the decrypt and `resolve`.

---

## 12. Art Direction (3D)

### 12.1 Style
Stylized low-poly with toon shading (`MeshToonMaterial`, 3–4 band ramp), soft rim light, warm string-light bokeh against cold blue snow. Cozy-chaotic, readable silhouettes, exaggerated proportions.

### 12.2 Camera
- Fixed first-person seat at the table, slight idle head-sway.
- Look-around limited to ±30° yaw / ±15° pitch (mouse), for reading items and Santa.
- Cinematic pushes: cannon turning to face the camera (self-shot), slow-mo snowball flight, Santa reaction close-up.

### 12.3 Environment
- Snowy clearing, pine trees (instanced), falling snow particles, ground fog.
- Picnic table with snow on the edges. Each side has 4 item slots (shallow wooden trays).
- Behind Santa: Christmas tree with lights, present pile, crooked sleigh in a snowbank, a half-buried "NORTH POLE 2 km" sign.
- Lighting: dusk sky gradient, warm point lights from the string lights, cold directional moonlight.

### 12.4 Characters
- **Santa:** big round belly, rosy red nose (cosmetic tipsy look), droopy hat, eggnog mug, half-lidded eyes. Bump slots are on top of his head: cartoon pink domes that stack (1–4) and wobble. KO state: eyes swirled, little stars orbit, falls back off the bench into the snow.
- **Player:** first-person mittened hands. Bumps are shown via HUD bump icons plus screen effects (dizzy stars at the screen edge, wobble intensity scaling with bumps). KO = screen tilts and falls into snow, fade to white.

### 12.5 Props
- Snowball cannon: small brass barrel with a red ribbon, a hopper on top, mounted on a lazy-susan cake stand.
- Snowballs: plain = fluffy white. Rock = the same snowball, but on hit it bursts to show a grey rock (only at reveal).
- Items: goggles with red-nose lenses, cloth compress bag of snow, oversized carrot with sparkles, retro hair dryer with a comically long cord leading nowhere, wind-up music box with a dancing reindeer, a chunky faceted cartoon iron weight with a ring handle and a big embossed "1T".

### 12.6 Asset sourcing
- CC0 low-poly packs (Kenney, Quaternius, Poly Pizza CC0 only) for trees, table, presents, sleigh.
- Santa and the cannon: custom (Blender, low-poly) or a CC0 base heavily modified.
- License log kept in `ASSETS.md`. No assets from the reference game, ever.

### 12.7 Performance budget
- ≤ 150k triangles visible, ≤ 60 draw calls (instancing for trees and snow), textures ≤ 1k, total download ≤ 15 MB.
- 60 fps target on a mid-range laptop. Post-processing limited to bloom + vignette.

---

## 13. Animation List

| ID | Clip | Trigger | Loopable |
|---|---|---|---|
| A01 | Santa idle (sway, blink, sip, hiccup) | Always | yes |
| A02 | Santa thinking (scratch beard, squint at cannon) | Santa's turn waiting | yes |
| A03 | Santa uses item (per item, 6 variants) | Santa item use | no |
| A04 | Santa hit by rock (BONK, bump pops) | Reveal | no |
| A05 | Santa hit by plain (face full of snow, sputters) | Reveal | no |
| A06 | Santa asleep (snore bubble) | Music Box | yes |
| A07 | Santa KO (falls back into snow, stars) | Game over | no |
| A08 | Santa victory (belly laugh, spills eggnog) | Player KO | no |
| B01 | Cake-stand spin to target | Fire sent (target known) | no |
| B01b | Cake-stand wild spin, stops on target at decrypt | Santa's secret-aim shot | yes |
| A09 | Santa intro (waddles in, sits, cracks knuckles) | Match start (SETUP reveal) | partly |
| B02 | Fuse light + sputter (suspense) | Waiting for reveal | yes |
| B03 | Cannon fire (recoil, puff) | Reveal ready | no |
| B04 | Snowball flight (slow-mo for self-shot) | Reveal ready | no |
| B05 | Hopper load (lineup → dump) | Reload | no |
| C01–C06 | Player item clips (hands) | Item click | no |
| C07 | Goggles fog → wipe → focus (suspense) | Goggles waiting | yes |
| C08 | Hair dryer whirr + slow melt (suspense) | Hair Dryer waiting | yes |
| D01 | Player hit (screen shake, stars, bump icon) | Reveal | no |
| D02 | Player hit by plain (snow splat on screen) | Reveal | no |
| D03 | Player asleep (screen darkens, Zzz) | Santa's Music Box | yes |
| D04 | Player KO (tilt, fall, white-out) | Game over | no |

C06 / A03 One-Ton Weight: both mittens grab it and struggle to lift it (slow rise, trembling mittens, camera dips), hold it over the hopper, then let go: it drops fast with a huge THUD, cannon and cake stand squash and bounce, snow puffs, small camera kick. Santa strains, belly wobbling, stumbles a step sideways and drops it into the hopper with the same THUD.

---

## 14. Audio Design
- **Music:** an original jaunty winter loop (sleigh bells, pizzicato, tuba). It slows and detunes slightly as bumps increase. A suspense layer (drum roll) fades in during fuse loops. Public-domain carol melodies are allowed only in original arrangements.
- **SFX:** cannon "poomf", snow "fwump", rock "BONK" (cartoon), bump "boing", fuse hiss, hair dryer whirr, music box tune, goggles squeak, carrot sparkle, iron weight scrape + cartoon THUD, snore, hiccups, belly laugh, wind ambience, string-light hum.
- **Barks:** Santa voice lines in gibberish/mumble ("Hoh-hoh-hic!") or text-only speech bubbles. No AI voice is used in the video pitch (bounty rule). In-game barks may use recorded human voice or sound effects.
- Mix: SFX priority over music. Mute and volume toggles.

---

## 15. UI / UX

### 15.1 Screens
1. **Title:** logo "Winter Wish Me", Play, How to Play, Credits. SDK/relayer pre-warm happens here.
2. **Wallet setup:** connect → network check → fund burner → balance display.
3. **How to play:** 3 illustrated cards (Goal / Shooting / Items) plus a "Why encrypted?" card that explains in one line why nobody can peek.
4. **Gameplay HUD** (mostly diegetic):
   - Table: item slots (hover = tooltip, click = use), remaining counts as small rock and snow icons on a chalk slate next to the cannon.
   - Bumps: Santa's are on his head. The player's 4 bump icons sit bottom-left.
   - Target choice: two big buttons ("Blast Santa" / "Blast Myself") or click Santa / the cannon on yourself.
   - Status ticker (bottom center, in-world tone, no jargon): "Lighting the fuse…", "Santa is thinking (badly)…".
   - **Fairness Ledger** drawer (top-right): every revealed snowball with round, actor, target, result, and links to the Sepolia explorer for the fire and resolve txs.
5. **Game over:** win/lose cinematic, match stats (rounds, bumps dealt, items used), "Verify this match" (opens the ledger), Play Again, Cash Out.

### 15.2 Input
Mouse primary. Keyboard: `1–4` use item slot, `S` blast Santa, `M` blast myself, `L` ledger, `Esc` menu.

### 15.3 Accessibility
- All meaning is conveyed by shape and text, not color alone (rock vs snow icons).
- Subtitles for barks. Reduced-motion toggle (disables screen shake and wobble).
- Text contrast ≥ 4.5:1 on overlays.

### 15.4 Error UX
- Tx failure: automatic retry with gas bump (×2), then a toast "The elves dropped the snowball. Retrying…". After 3 failures: "Resume" button.
- Relayer/KMS unavailable: toast plus a link to status.zama.org. The game state is safe on-chain and can be resumed later.
- Low burner balance: top-up toast.

---

## 16. Narrative, Tone and Copy
- Premise: Santa lost his job to a delivery drone and is spending Christmas Eve at a picnic table in the woods, challenging strangers to snowball-cannon duels. Nobody knows why.
- Tone: deadpan absurd, slapstick, family-friendly. Santa's drinking is limited to eggnog jokes and a red nose. No real-world alcohol brands.
- Copy samples:
  - Win: "Santa is taking a nap. A long one. Merry Christmas."
  - Lose: "You see four Santas. All of them are laughing."
  - Reload: "Santa reloads with suspicious enthusiasm."
  - Ledger header: "Every snowball, checked by math. Not by elves."

---

## 17. Edge Cases and Rule Clarifications
| Case | Rule |
|---|---|
| Snow Compress at 0 bumps | Allowed, no effect, item consumed |
| Music Box while opponent already asleep | Not allowed (UI disables; contract reverts) |
| Both sides asleep | Impossible: using Music Box requires the opponent to be awake, and sleep clears at the start of the skipped turn |
| Weight + plain snowball | Weight consumed, no effect |
| Weight + rock pushes past 4 bumps | Clamp to 4, KO |
| Carrot then Goggles | Queued Carrot is flushed in the `useGoggles` tx before the peek, so Goggles shows the post-flip value |
| Carrot/Weight queued, then Hair Dryer | Queue flushed first. Carrot flips the ejected snowball. Weight stays armed for the next fired shot |
| Sleep when the cannon empties | Sleep is cleared at reload. The player starts the new round |
| Item use on the opponent's turn | Not allowed. Items are own-turn only |
| Second One-Ton Weight while one is armed | Reverts `ItemNotUsable` (one weight per shot) |
| Goggles on a certain snowball (all rocks or all plain left) | Reverts `ItemNotUsable`; the outcome is already public. UI disables Goggles |
| `startGame` while a match is in play | Allowed (escape hatch if a relayer stalls), but records the abandoned match as a loss (`GameOver(false)`) |
| Goggles then Carrot (player) | Client flips local knowledge |
| Hair Dryer on the last snowball | Cannon empty → reload. Player keeps the turn (player always starts a round anyway) |
| Item overflow at reload | Slots full → newly dealt items are discarded (visual: item tumbles off the table) |
| Page refresh mid-reveal | Client detects `phase == PENDING_REVEAL`, re-decrypts, calls `resolve` |
| Someone else calls `resolve` first | Fine: our call reverts harmlessly or we detect the nonce changed and refresh |
| Stale/forged proof | `checkSignatures` reverts. `pendingHandles` cleared only on success |
| Proof replay | Impossible: `pendingHandles` is deleted after success, and a new pending set has new handles |
| Player abandons the match | Nothing breaks. `startGame()` resets |
| KO mid-round | Match ends immediately. Remaining snowballs stay undrawn |

---

## 18. Testing and QA

### 18.1 Contract (Hardhat, mock FHE)
- Unit: round load bounds (2 ≤ N ≤ 8, 1 ≤ R ≤ N-1), lazy draw distribution (statistical test over many draws, all-rock and all-plain edges), pool accounting with flips, each item effect, sleep/skip logic, Weight double damage, KO clamp, turn order, reload on empty, ACL (player can't user-decrypt `next` without Goggles; expect the "not authorized to user decrypt" error), reveal flow with `fhevm.publicDecrypt` → `resolve`, invalid proof revert, replay revert, permissionless resolve.
- Santa AI: table-driven tests for each branch of §7.2 (certain p, peek + carrot, peek only, hair dryer band, blind >, <, =).
- Coverage target: ≥ 85% lines on `WinterWishMe.sol`.

### 18.2 Sepolia
- `npx hardhat fhevm check-fhevm-compatibility --network sepolia --address <addr>`.
- E2E script (Hardhat task) plays a full match with a burner key: start → loop (decrypt → resolve) → game over. Logs per-step latency.
- Latency spike on day 1: measure tx inclusion + public decrypt + user decrypt timings (p50/p90).

### 18.3 Client
- Manual QA checklist per screen and per item. Fresh profile (no burner), refresh mid-reveal, low balance, relayer down (simulated).
- Browsers: Chrome, Firefox, Safari (COOP/COEP behavior). 1366×768 and 1920×1080.
- Performance: 60 fps on a mid laptop, load ≤ 10 s on broadband.

---

## 19. Production Schedule (AOE)

| Day | Date | Goal | Exit criterion |
|---|---|---|---|
| D1 | Dec 7–8 | Repo from template. `WinterWishMe.sol` core (rounds, lazy draw, fire/resolve, bumps). Unit tests. **Sepolia latency spike** | Mock tests green. Measured decrypt times |
| D2 | Dec 9 | Items + Santa AI + edge cases. Deploy + verify on Sepolia. E2E task | Full match completes on Sepolia via script |
| D3 | Dec 10 | Client chain layer: burner, funding, SDK decrypts, store, resolve loop. Placeholder UI | Full match playable in an ugly UI |
| D4 | Dec 11 | 3D scene, assets, Animation Director, core clips | Full match playable in 3D |
| D5 | Dec 12 | Remaining clips, audio, HUD polish, tutorial, Fairness Ledger. Deploy site | Feature complete, public URL |
| D6 | Dec 13 | Bug bash. README + docs. Record video (real person). X thread draft | Deliverables drafted |
| D7 | Dec 14 | Buffer, final fixes, submit form, post X thread | Submitted before 23:59 AOE |

Cut order if behind (last cut first): stretch Quick Play → Santa Hair Dryer branch → look-around camera → music dynamics → reduce the item set to Goggles, Compress, Carrot and Music Box.

---

## 20. Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Public decrypt slower than expected | Waits feel long | Day-1 measurement. Suspense loops. Bundle items. Show results at decrypt time |
| `@zama-fhe/sdk` vs `@fhevm/solidity` version mismatch | Decrypt/verification fails | Day-1 compatibility spike on Sepolia with a minimal contract |
| Relayer/KMS outage | Game stalls | State is on-chain and resumable. Status link. Record the demo early |
| HCU limit in the Santa tx | Revert | Santa tx ≈ < 1M HCU estimated. Measure in tests. Split Hair Dryer into its own cycle (already done) |
| Judges lack Sepolia ETH | Can't play | Faucet links. Small funding amount. Stretch Quick Play |
| 3D scope vs 7 days | Late | Fixed camera, CC0 assets, cut list (§19) |
| COEP blocks assets | Broken scene | Self-host all assets. Test headers on the deployed host on D5 |
| IP similarity to the reference game | Disqualification / takedown risk | Original names, art, setting, audio. Never name the reference |
| Burner key in localStorage | Key theft (testnet only) | Testnet-only label. Cash out. Small balances |

---

## 21. Submission Deliverables

### 21.1 Checklist
- [ ] `WinterWishMe.sol` deployed and verified on Sepolia (address in README)
- [ ] Public repo: contracts, tests, client, MIT or BSD-3-Clause-Clear license
- [ ] Live demo website URL
- [ ] README: pitch, how to play, architecture, confidentiality and fairness explanation, setup/run/deploy commands, contract address
- [ ] 3-minute video: a real person on camera/voice, no AI video or voice
- [ ] X thread introducing the project, with GIFs
- [ ] Submission form (all 6 pages) before 2026-12-14 23:59 AOE

### 21.2 Video storyboard (3:00)
| Time | Content |
|---|---|
| 0:00–0:20 | Hook: Santa gets BONKed. "What if Santa's cannon was encrypted?" |
| 0:20–0:50 | The problem: on a public chain anyone reads the next snowball (show explorer). FHE fixes it |
| 0:50–1:50 | Gameplay: round load, Goggles peek (only I see it), Carrot flip, fire, reveal, Santa's turn reasoning over a secret |
| 1:50–2:25 | Fairness: Fairness Ledger → explorer → proof verified on-chain |
| 2:25–2:50 | Tech: `FHE.randEuint8`, `FHE.select`, `makePubliclyDecryptable` + `checkSignatures`, burner UX |
| 2:50–3:00 | Outro, link, Merry Christmas |

---

## 22. Approaches Considered

### 22.1 Wallet UX
| Option | Trade-off | Decision |
|---|---|---|
| A. Burner session wallet funded once | 1 popup total, seamless. Key stored in localStorage (testnet) | **Chosen** |
| B. Main-wallet popup per tx | Simplest, but 30+ popups per match kills UX | Rejected |
| C. Backend keeper finalizes reveals | Seamless, but needs a hosted server (extra failure point) | Rejected |

### 22.2 Snowball order generation
| Option | Trade-off | Decision |
|---|---|---|
| Lazy per-snowball draw from public pool counts | Cheap (~<100k HCU), simple, same distribution as a shuffled sack (≤1/256 bias) | **Chosen** |
| Pre-shuffle the full encrypted sequence at load | Matches the physical metaphor, but encrypted shuffle is HCU-heavy and complex | Rejected |

### 22.3 Opponent
| Option | Trade-off | Decision |
|---|---|---|
| Smart rule-based AI with encrypted branches | Feels like a real player, showcases `FHE.select` | **Chosen** |
| Random AI ("drunk" mechanic) | Easier but dumb, and the drunk mechanic was rejected | Rejected |
| PvP | More social, but needs a lobby and two players for the demo | Deferred (post-jam) |

### 22.4 Economy
| Option | Trade-off | Decision |
|---|---|---|
| No token, pure game | Focus on fun, fewer txs and failure points | **Chosen** |
| cUSDTMock confidential wagers (ERC-7984) | Showcases ERC-7984, but adds setOperator/mint flow, bankroll and a gambling vibe | Deferred stretch |

---

## 23. Decisions Log and Builder Latitude

### 23.1 Decided with the product owner
- Mechanic family: shell roulette vs bot, rounds reload until KO.
- Theme: winter/Christmas outdoors. Santa is fat, lazy and drunk-looking (cosmetic only).
- HP = bumps on the head, 4 slots per side. Heal removes a bump.
- Items visible on the table for both sides, with use animations.
- Snow Compress usable anytime (no effect at 0).
- Santa is a smart, probability-reasoning opponent.
- 3D with three.js.
- No token, no leaderboard.
- Seamless feel is mandatory.

### 23.2 Decided by design (correctable)
- Name "Winter Wish Me".
- Item 6 replaced the earlier Eggnog idea (Eggnog was tied to the dropped drunk mechanic). It shipped first as a Packing Mitten, then became the Lump of Coal (owner playtest: the player already wears mittens, so a mitten item read oddly), and was then replaced by the cartoon One-Ton Weight per owner request (funnier). Mechanics and id unchanged.
- Constants in §5.1. Player starts each round. Item weights equal.
- Santa decision thresholds (§7.2).
- FHE-drawn round seed revealed with the last snowball, instead of `prevrandao` (§8.5). Anti-grinding.
- Items are own-turn only. Queued instant items flush with any chain action (§6).
- Santa's secret aim is revealed with the outcome, shown as a wild cake-stand spin (§7.3).
- Reveal batches use distinct handles only. Santa's encrypted `select`s collapse to `K` (§7.2).
- Sleep clears at reload (§5.2).
- Burner funding ~0.02 Sepolia ETH (tune after gas profiling).

### 23.3 Left to the builder
- Exact animation timings and easing. Asset picks within the art direction.
- Gas/fee strategy, retry policy details.
- Code structure inside modules. State library choice (or none).
- Santa bark list and flavor text extensions.
- Fine-tuning Santa if playtests show him too strong or weak.

---

## 24. Glossary
- **FHE:** Fully Homomorphic Encryption: compute on encrypted data without decrypting.
- **FHEVM / Zama Protocol:** Zama's FHE stack for EVM chains (Sepolia testnet here).
- **Handle:** a `bytes32` reference to an encrypted value stored by the protocol.
- **ACL:** on-chain access control deciding who may compute on or decrypt a handle.
- **Public decryption:** reveals a handle's plaintext to everyone, with a KMS proof checked by `FHE.checkSignatures`.
- **User decryption:** reveals a handle's plaintext to one allowed user via an EIP-712-signed request.
- **HCU:** Homomorphic Complexity Units, the per-tx FHE cost budget (20M global / 5M depth).
- **Burner wallet:** a temporary in-browser wallet funded once and used to sign gameplay silently.
- **AOE:** Anywhere on Earth (UTC-12).
- **One-Ton Weight:** item 6 (`MITTEN` in contract and code). Packed into the next snowball; a rock then deals 2 bumps.
