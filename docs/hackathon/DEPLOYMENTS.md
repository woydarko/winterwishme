# Deployments

## Sepolia v4 (current): 2 to 6 snowballs a round, 2026-12-11

| Item | Value |
|---|---|
| Contract | WinterWishMe v4 = v3 with `deriveRound` N = 2 + h % 5 (2..6, was 2..8): shorter rounds (owner) |
| Address | [0xE65Ed197173f055776f7adace8C88259243e08f1](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1) |
| Deploy tx | [0x0a5dfa9c6ef3320ad56e733e75ada8704f77c9b36dfd517981534f5659c89c74](https://sepolia.etherscan.io/tx/0x0a5dfa9c6ef3320ad56e733e75ada8704f77c9b36dfd517981534f5659c89c74) |
| Deploy gas | 29,762,272 |
| Deployer | 0xAC0DA6888E6De18dFE6445a31c32eF95C8f6bC6c (testnet-only key) |
| Source verified | Yes, [Etherscan](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1#code), 2026-12-11 |
| Client config | `client/src/chain/address.json` (exported) |
| Check | `deriveRound` read on-chain for 40 seeds: max N 6, identical to the client port. Live `task:play-match` 2026-12-11: 5 rounds, OVER (player won, 3-4), 305.7 s, no revert; exchange wait p50 17.5 s / p90 23.5 s (n=11), decrypt p50 5.4 s. |

## Sepolia v3 (superseded): no free re-roll of round 1, 2026-12-09

| Item | Value |
|---|---|
| Contract | WinterWishMe v3 = v2 + `SETUP_REROLL_DELAY` (contracts/DEVIATIONS.md item 19, audit 2026-12-09) |
| Address | [0xBe63301Aba98e0e092882DBb86EB4dc78Ae8dd8f](https://sepolia.etherscan.io/address/0xBe63301Aba98e0e092882DBb86EB4dc78Ae8dd8f) |
| Deploy tx | [0x945872108fd2e941350d83676d1e0b867820efa99783a753d8f75b71e0fc5691](https://sepolia.etherscan.io/tx/0x945872108fd2e941350d83676d1e0b867820efa99783a753d8f75b71e0fc5691) |
| Deploy gas | 29,762,272 |
| Deployer | 0xAC0DA6888E6De18dFE6445a31c32eF95C8f6bC6c (testnet-only key) |
| Source verified | Yes, [Etherscan](https://sepolia.etherscan.io/address/0xBe63301Aba98e0e092882DBb86EB4dc78Ae8dd8f#code) (solc 0.8.27, optimizer on), 2026-12-10 |
| Client config | `client/src/chain/address.json` (exported) |

### v3 live E2E, `npx hardhat --network sepolia task:play-match`

Full automated match: 4 rounds, OVER (player 4 bumps, Santa 1), total 183.8 s, no revert. Reveals: 1 SETUP,
5 EXCHANGE, 2 plain FIRE.

| Metric | p50 | p90 | n |
|---|---|---|---|
| **Exchange wait** = player action tx inclusion + one public decrypt | **16.6 s** | **17.8 s** | 8 |
| Tx inclusion (any tx) | 9.4 s | 12.2 s | 16 |
| Public decrypt (relayer/KMS) | 4.9 s | 5.6 s | 8 |

## Sepolia v2 (superseded): one wait per exchange, 2026-12-08

| Item | Value |
|---|---|
| Contract | WinterWishMe v2 (`PendingKind.EXCHANGE`, `planReply`) |
| Address | [0x527225bE3Cb39b93997671276d64d750353F1a38](https://sepolia.etherscan.io/address/0x527225bE3Cb39b93997671276d64d750353F1a38) |
| Deploy tx | [0x69137e9aaad9183d0c9741182d4807b6aaa2636a770cd4d3c102aae64f67db1a](https://sepolia.etherscan.io/tx/0x69137e9aaad9183d0c9741182d4807b6aaa2636a770cd4d3c102aae64f67db1a) |
| Deploy gas | 29,366,401 (runtime bytecode 18,639 bytes) |
| Deployer | 0xAC0DA6888E6De18dFE6445a31c32eF95C8f6bC6c (testnet-only key) |
| Source verified | Not yet (ETHERSCAN_API_KEY not set) |
| FHEVM compatibility | PASS: ACL 0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D, Coprocessor 0x92C920834Ec8941d2C77D188936E1f7A6f49c127, KMSVerifier 0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A |
| Client config | `client/src/chain/address.json` (exported) |

### v2 live latency, `npx hardhat --network sepolia task:play-match`

Full automated match: 5 rounds, OVER (player 4 bumps, Santa 2), total 370.5 s. Deploy + match cost ≈ 0.0042 Sepolia ETH.
Reveals: 1 SETUP, 10 EXCHANGE (player shot + Santa reply in one batch), 4 plain FIRE (certain last snowball, or Santa
cannot reply). Santa's v1 extra-turn cycle happened twice.

| Metric | p50 | p90 | n |
|---|---|---|---|
| **Exchange wait** = player action tx inclusion + one public decrypt | **15.8 s** | **17.7 s** | 13 |
| Extra Santa cycle (resolve tx + decrypt; self-shot snow / sleeping player) | 14.2 s | 14.2 s | 2 |
| Tx inclusion (any tx) | 11.5 s | 17.5 s | 28 |
| Public decrypt (relayer/KMS) | 3.3 s | 5.6 s | 15 |

v1 needed two waits per exchange (action tx + decrypt, then resolve tx + decrypt, ≈ 28 s p50 from the v1 numbers
below). In v2 the outcome of both shots is known after the first decrypt; the `resolve` tx goes out in the background
and is not part of the wait.

<details><summary>Raw log (v2)</summary>

```
WinterWishMe 0x527225bE3Cb39b93997671276d64d750353F1a38, player 0xAC0DA6888E6De18dFE6445a31c32eF95C8f6bC6c
  tx startGame                  10104 ms
  decrypt SETUP by player (1 handles) 3242 ms
  tx resolve                    8882 ms
  tx fire self (2/6)            12068 ms
  decrypt EXCHANGE by player (2 handles) 5474 ms
  tx resolve                    6403 ms
  tx fire self (2/5)            11621 ms
  decrypt EXCHANGE by player (2 handles) 3302 ms
  tx resolve                    9615 ms
  tx fire santa (2/4)           12204 ms
  decrypt EXCHANGE by player (2 handles) 5605 ms
  tx resolve                    17477 ms
  tx fire santa (1/1)           12068 ms
  decrypt FIRE by player (1 handles) 3173 ms
  tx resolve                    8833 ms
  tx fire self (1/3)            11504 ms
  decrypt EXCHANGE by player (2 handles) 2723 ms
  tx resolve                    21774 ms
  tx fire santa (1/2)           11527 ms
  decrypt EXCHANGE by player (3 handles) 5552 ms
  tx resolve                    7343 ms
  tx fire self (1/4)            11016 ms
  decrypt EXCHANGE by player (2 handles) 4860 ms
  tx resolve                    7412 ms
  decrypt FIRE by santa (1 handles) 3251 ms
  tx resolve                    8340 ms
  tx fire self (1/7)            13208 ms
  decrypt EXCHANGE by player (2 handles) 3347 ms
  tx resolve                    7076 ms
  tx fire self (1/6)            12673 ms
  decrypt EXCHANGE by player (2 handles) 4990 ms
  tx resolve                    7388 ms
  tx fire self (1/5)            11732 ms
  decrypt EXCHANGE by player (2 handles) 3255 ms
  tx resolve                    8327 ms
  tx fire self (1/4)            12562 ms
  decrypt EXCHANGE by player (2 handles) 3221 ms
  tx resolve                    8869 ms
  decrypt FIRE by santa (1 handles) 5328 ms
  tx resolve                    17513 ms
  tx fire self (1/3)            12082 ms
  decrypt FIRE by player (1 handles) 3285 ms
  tx resolve                    8842 ms
OVER: player 4 bumps, santa 2 bumps, round 5
playerWon=false  total 370.5 s
reveal kinds {"SETUP":1,"EXCHANGE":10,"FIRE":4}
tx inclusion                           p50 11504 ms  p90 17477 ms  (n=28)
public decrypt                         p50 3302 ms  p90 5552 ms  (n=15)
exchange wait (action tx + decrypt)    p50 15783 ms  p90 17663 ms  (n=13)
extra Santa cycle (resolve + decrypt)  p50 14197 ms  p90 14197 ms  (n=2)
```
</details>

## Sepolia v1 (superseded by v2; chainId 11155111)

| Item | Value |
|---|---|
| Contract | WinterWishMe |
| Address | [0xba6843c421E4f34a9737C623EF8bA54602Eb7665](https://sepolia.etherscan.io/address/0xba6843c421E4f34a9737C623EF8bA54602Eb7665) |
| Deploy tx | [0x06be9b04f97e443918e6b553e5f969b399beafdc516d850743c845308f5b004f](https://sepolia.etherscan.io/tx/0x06be9b04f97e443918e6b553e5f969b399beafdc516d850743c845308f5b004f) |
| Deploy gas | 21,422,225 |
| Deployer | 0xAC0DA6888E6De18dFE6445a31c32eF95C8f6bC6c (testnet-only key, single owner-less contract) |
| Deployed | 2026-12-07 |
| Source verified | Not yet (ETHERSCAN_API_KEY not set) |
| FHEVM compatibility | PASS (`npx hardhat fhevm check-fhevm-compatibility`): ACL 0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D, Coprocessor 0x92C920834Ec8941d2C77D188936E1f7A6f49c127, KMSVerifier 0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A (match the Zama registry) |
| Client config | `client/src/chain/address.json` |

## Live latency (K1b / K6), `npx hardhat --network sepolia task:play-match`, 2026-12-07

Full automated match: 4 rounds, OVER (player 4 bumps, Santa 1), total 273.4 s, cost ≈ 0.0013 Sepolia ETH (gas price ≈ 0 gwei at the time).

| Metric | p50 | p90 | n |
|---|---|---|---|
| Tx inclusion (receipt) | 10.7 s | 24.9 s | 18 |
| Public decrypt (relayer/KMS) | 3.6 s | 5.5 s | 12 |

Implication for the client (GDD §10): one reveal ≈ 14 s p50 / ≈ 30 s p90 (tx + decrypt). Suspense loops must cover ~15 s comfortably and loop seamlessly to ~30 s. Showing the outcome at decrypt time (before the resolve receipt) saves ~10 s per Santa turn.

Burner funding: 0.02 Sepolia ETH covers many matches at current gas prices.

<details><summary>Raw log</summary>

```
WinterWishMe 0xba6843c421E4f34a9737C623EF8bA54602Eb7665, player 0xAC0DA6888E6De18dFE6445a31c32eF95C8f6bC6c
  tx startGame                10711 ms
  decrypt SETUP by player 3581 ms
  tx resolve                  7838 ms
  tx fire santa (2/3)         11587 ms
  decrypt FIRE by player 2594 ms
  tx resolve                  10372 ms
  decrypt FIRE by santa 3234 ms
  tx resolve                  7806 ms
  decrypt FIRE by santa 5583 ms
  tx resolve                  18471 ms
  tx fire self (1/5)          12044 ms
  decrypt FIRE by player 3223 ms
  tx resolve                  7867 ms
  tx fire self (1/4)          24854 ms
  decrypt FIRE by player 3203 ms
  tx resolve                  8451 ms
  decrypt FIRE by santa 5504 ms
  tx resolve                  6379 ms
  tx fire santa (1/2)         11790 ms
  decrypt FIRE by player 3142 ms
  tx resolve                  9565 ms
  decrypt FIRE by santa 4911 ms
  tx resolve                  6343 ms
  tx fire santa (5/7)         11551 ms
  decrypt FIRE by player 3221 ms
  tx resolve                  21148 ms
  decrypt FIRE by santa 4815 ms
  tx resolve                  6695 ms
  decrypt FIRE by santa 5429 ms
  tx resolve                  30547 ms
OVER: player 4 bumps, santa 1 bumps, round 4
playerWon=false  total 273.4 s
tx inclusion   p50 10711 ms  p90 24854 ms  (n=18)
public decrypt p50 3581 ms  p90 5504 ms  (n=12)
```
</details>

## Known risks
- Testnet only. No admin/owner functions in the contract.
- Pending reveals have no deadline; `startGame` is the escape hatch (records a loss).
