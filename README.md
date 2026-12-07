# Winter Wish Me

A snowball-cannon duel against a lazy, tipsy Santa. Every snowball's content is encrypted on-chain with Zama FHEVM (Sepolia), so nobody can peek: not you, not Santa, not the developer.

Built for the Zama Developer Program Mainnet Season 5: Confidential Gaming.

- Design: [docs/GDD.md](docs/GDD.md)
- Plan: [docs/superpowers/plans/2026-12-07-winter-wish-me.md](docs/superpowers/plans/2026-12-07-winter-wish-me.md)

Work in progress.

## Client RPC

The client reads Sepolia through `VITE_SEPOLIA_RPC_URL` (see `client/.env.example`) and falls back to
`https://ethereum-sepolia-rpc.publicnode.com`. Every `VITE_` variable is compiled into the public bundle, so a
keyed RPC URL put there is visible to anyone who opens the site. Use a key restricted to your domain, or none.
