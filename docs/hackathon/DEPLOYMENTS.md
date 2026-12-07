# Deployments

## Sepolia (chainId 11155111)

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
