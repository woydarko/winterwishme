# Hackathon State

Single source of truth for `/hackaton`. Update at every phase change and checkpoint. Read this first when resuming a session.

Scope note: the owner asked to run only the parts of /hackaton relevant to this web3 game jam. The GDD (`docs/GDD.md`) is the primary design doc; the generic 8-doc bundle is trimmed to what the jam needs.

## Event
- Name: Zama Developer Program, Mainnet Season 5: Confidential Gaming (Special Bounty)
- Lead (sole editor of this file in team mode): owner + lead Claude session (solo human, multi-agent)
- Tracks / prizes targeted: Confidential Gaming (only track). 5,000 cUSDT: 1st 2,500 / 2nd 1,500 / 3rd 1,000
- Deadline: 2026-12-14 23:59 AOE (UTC-12) = 2026-12-15 18:59 +0700
- Internal submit target: 2026-12-15 18:29 +0700
- Submission format: form https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming (6 pages; pages 2-6 not yet read) + repo + live demo site + 3-min real-person video + X post/thread

## Judging criteria
| Criterion | Weight (if known) | Feature / evidence that covers it |
| --- | --- | --- |
| Gameplay and UX | not given | GDD §5, §10, §11, §15 (zero-popup burner, seamless animations) |
| Confidentiality design | not given | GDD §8.1-8.2 (encrypted next snowball, private peek, Santa computes on secret) |
| Fairness | not given | GDD §8.3-8.5 (FHE.randEuint8 draws, FHE seed, checkSignatures, Fairness Ledger) |
| Functionality (end-to-end on Sepolia) | not given | GDD §9, §18.2 (all logic on-chain, Sepolia E2E script) |
| Demo quality | not given | GDD §21.2 storyboard |
| Code quality | not given | GDD §18.1 tests, lint, NatSpec |

## Hackathon rules (binding points from the official rules page)
- Rules page: https://www.zama.org/post/zama-developer-program-mainnet-season-5-confidential-gaming (no separate rules page found)
- Code origin (written during the event? templates / prior work allowed?): Not stated. Official Zama Hardhat template is listed as a resource, so template use is expected
- AI tools / models allowed and disclosure required: Not stated for code. Video: real person only, AI-generated video or voice not considered
- Team size, tracks per project, eligibility (age, region, KYC): Not stated
- License / open-source requirement, IP ownership: Not stated
- Required or forbidden APIs / SDKs: Must be built on Zama Protocol and deployed to Sepolia
- Submission language and limits: Not stated (English assumed)

## Environment readiness
- check-env.sh run at: 2026-12-07 01:35 +0700 - missing: bun, solana, anchor (none needed for this stack)
- check-deps.sh: 0 missing (superpowers, caveman, rtk, ponytail, solidity, x-ray, solidity-auditor, fizz all OK)
- Tooling: node v26.13.1 (even, Hardhat OK), npm 11.20.0, pnpm 12.21.0, git, gh, forge/cast/anvil 1.6.0, docker
- Accounts, keys (names only), hosting, repo access: Open (MNEMONIC, INFURA_API_KEY, ETHERSCAN_API_KEY via `npx hardhat vars set`; GitHub repo; Vercel/Netlify)
- Web3: faucet funds requested at [Open], balances in DEPLOYMENTS.md: Open
- AI: n.a. (no AI feature in the product)

## Phase cursor and clock
Current phase: 4 build (plan: docs/superpowers/plans/2026-12-07-winter-wish-me.md)
Last updated: 2026-12-07 01:35 +0700

| Phase | Status | Budget | Planned start -> end | Actual end | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 Intake | In progress | 1h | 12-07 01:35 -> 12-07 03:00 | | Most facts known from brainstorming |
| 2 Design + docs | Partly done | 12h | 12-07 03:00 -> 12-07 15:00 | | GDD v1.1 written + builder-checked; needs owner approval |
| 3 Plan | Not started | 6h | 12-07 15:00 -> 12-07 21:00 | | writing-plans |
| 4 Build | Not started | ~100h | 12-07 21:00 -> 12-12 01:00 | | Sepolia walking skeleton by 12-09 |
| 5 Verify + audit | Not started | ~30h | 12-12 01:00 -> 12-13 07:00 | | x-ray, solidity-auditor, tests |
| 6 Demo and submit | Not started | ~35h | 12-13 07:00 -> 12-15 18:29 | | video, X thread, form |

Over-budget warnings sent: none

## Idea filter result
- One-sentence pitch: On a public chain, roulette-style games are dead because anyone can read the next shell; Winter Wish Me hides the snowball order with FHE so a player can duel a probability-smart Santa fairly on Sepolia.
- Measurable impact claim: n.a. for a game jam (judged on fun, confidentiality, fairness)
- Existing APIs/tools combined: Zama FHEVM (`@fhevm/solidity`), Zama SDK relayer/KMS (`@zama-fhe/sdk`), three.js
- Visible output for judges: playable 3D web game + Fairness Ledger linking each reveal to Sepolia txs
- Passed filter: Yes (adapted to game-jam criteria; "hair on fire"/impact checks replaced by the bounty's "would it break if public" test)

## Web3 (if applicable)
- Ecosystem / chain: EVM + Zama FHEVM
- Network: Ethereum Sepolia, chain ID 11155111
- Testnet deploys pre-approved: Yes (owner, 2026-12-07)
- Sponsor protocols or bounty tracks: Zama Protocol (required). ERC-7984 / cUSDT not used in the game (prize currency only)
- Audit gate: x-ray Done (lite) | solidity-auditor Partial (3/12 agents, rerun before submit) | fizz Not run | tests Passed (contracts 60, client 101)
- Deployments file: docs/hackathon/DEPLOYMENTS.md (to create in Phase 2)

## Scope
- Ship now (core): defined in GDD §19 / plan (Phase 3)
- Stretch (auto-cut if behind): Quick Play dev-funded drip, Santa Hair Dryer branch, look-around camera, music dynamics
- Post-hackathon: PvP, cUSDTMock confidential wagers

## Hourly checkpoints (solo: write here)
| Time | Time left | Core done / total | Cut decision |
| --- | --- | --- | --- |
| 2026-12-07 (I1) | ~7.5 days | K1-K6, C1-C6, S1-S5 merged on main; I1 practice match verified in browser | none. Blocked: Sepolia keys (K1b/K6/I2), agy SCENE_FIXES |

## Unresolved
- Video presenter: owner (solo human). Build: Claude agents + agy (3D)

- Form pages 2-6 fields - owner: owner / agent (browser read)
- Sepolia ETH + RPC key + Etherscan key status - owner: owner
- GitHub repo + hosting account - owner: owner
- GDD v1.1 approved 2026-12-07. Repo: https://github.com/woydarko/winterwishme
