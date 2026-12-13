# Submission kit (deadline 2026-12-14 23:59 AOE)

Form: https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming (6 pages; pages 2-6 not read
yet, open it once before submitting).

## Checklist (brief §1.3 and the form intro)

| Requirement | Status |
|---|---|
| Game on Zama Protocol, deployed on Sepolia | Done: v4 [0xE65Ed197…08f1](https://sepolia.etherscan.io/address/0xE65Ed197173f055776f7adace8C88259243e08f1#code), verified; live match passed (DEPLOYMENTS.md) |
| Smart contract + frontend codebase | Done: https://github.com/woydarko/winterwishme (`main`) |
| Working demo on a website | Done: https://winterwishme.vercel.app (Vercel, COOP/COEP set, cross-origin isolated) |
| Clear documentation | Done: README.md, docs/GDD.md, contracts/DEVIATIONS.md |
| 3-minute video, real person (no AI video or voice) | Done: https://youtu.be/Xb6fKeV1w5c (3:00, owner's own voice, burned-in subtitles) |
| X post or thread introducing the project | Done: https://x.com/woydarko/status/2131155110390907312 (linked in README) |
| Form | **Owner** |

## Judging criteria → where the evidence is

| Criterion | Show / point to |
|---|---|
| Gameplay and UX | Live demo: Practice in one click, How to play cards, no wallet popups while playing (sled) |
| Confidentiality design | README "Why it needs FHE" table; the next snowball is an `ebool` nobody can read; Goggles = `FHE.allow` |
| Fairness | `FHE.randEuint8` draws, seed drawn with the last shot (ungrindable), `FHE.checkSignatures` on every reveal, Fairness Ledger (`L`) with Sepolia links |
| Functionality on Sepolia | Video: a full on-chain round; DEPLOYMENTS.md live match (5 rounds, no revert) |
| Demo quality | The video below |
| Code quality | 72 contract tests (FHEVM mock), 192 client tests, solhint/eslint, NatSpec |

## 3-minute video script (real person on camera or voice-over, screen capture of the live site)

1. **0:00-0:20 Hook (face or voice).** "On a public blockchain, a roulette game is dead: anyone can read the next
   shell. Winter Wish Me hides the cannon with Zama's FHE, so you can duel Santa fairly on Sepolia."
2. **0:20-0:50 The game.** Practice on screen: the table, the slate (rocks/snow left), shoot Santa or yourself, 4
   gingerbread each, items. Use Goggles once.
3. **0:50-1:40 Why FHE.** Switch to Play on Sepolia (sled already funded). Fire: the fuse burns while the tx and the
   public decrypt run (~17 s). Say: the snowball is an encrypted bool; even Santa decides on ciphertext; one decrypt
   reveals my shot and his reply together.
4. **1:40-2:20 Fairness.** Open the Ledger (`L`): each reveal with its action and resolve tx; click one to Etherscan.
   Say: drawn with `FHE.randEuint8` on-chain, round seed drawn with the last shot, KMS-signed reveal checked by
   `FHE.checkSignatures`.
5. **2:20-2:50 Craft.** A hit, the KO, Santa's items (heal, lullaby), the wooden UI.
6. **2:50-3:00 Close.** Repo and live URL on screen: "winterwishme.vercel.app. Thanks Zama."

## X thread draft

1/ 🎄 Winter Wish Me: a snowball-cannon duel against Santa where nobody can see which snowball hides a rock. Not you,
not Santa, not the block explorer. Built on @zama FHEVM, live on Sepolia. Play: https://winterwishme.vercel.app

2/ On a public chain this game can't exist: the next shot would be readable in storage, so every turn has one
obvious move. Here the next snowball is an encrypted bool. Goggles grant you (only you) the right to decrypt it.

3/ Santa is a probability bot that plays by the same rules and decides on ciphertext: his peek, his aim and his
Magic Carrot flip are computed under FHE and only revealed with the shot.

4/ Fair by construction: draws with FHE.randEuint8 on-chain, next round's seed drawn with the last shot (no
grinding), every reveal KMS-signed and checked with FHE.checkSignatures. The in-game Fairness Ledger links each one
to Sepolia.

5/ No wallet popups mid-game: a session "sled" signs moves; one decrypt per exchange (~17 s). Code:
https://github.com/woydarko/winterwishme #ZamaDeveloperProgram
