# Zama Developer Program — Mainnet Season 5: Confidential Gaming

> Reference doc for this jam. Compiled 2026-12-06 from Zama's bounty post, the submission form intro, and every resource the post/form links.
> Bounty prose is written as a close paraphrase plus short quotes; code, commands, addresses and API names are copied exactly.
> Source post: https://www.zama.org/post/zama-developer-program-mainnet-season-5-confidential-gaming

---

## 0. Key facts at a glance

| Item | Value |
|---|---|
| Program | Zama Developer Program, Mainnet Season 5 |
| Track | One Special Bounty track: **Confidential Gaming** |
| Post title | "Zama Developer Program Mainnet Season 5: Games That Couldn't Exist Before" |
| Published | 9 Nov 2026, by The Zama Team |
| Deadline | **December 14, 2026, 23:59 AOE** (UTC-12). From 2026-12-06 that leaves ~8 days |
| Network | **Sepolia testnet** (chainId 11155111) |
| Stack | Zama Protocol (FHEVM) |
| Prize pool | **5,000 cUSDT** (confidential USDT, ERC-7984), up to 3 winners |
| Submit | https://forms.zama.org/zama-developer-program-mainnet-season-5-confidential-gaming (6-page form) |
| Help | developer@zama.org |

---

## 1. Brief (bounty post)

### 1.1 Intro
- Season 5 runs a single Special Bounty track, Confidential Gaming, with 5,000 cUSDT in rewards.
- The season is live. With the holidays coming, this bounty is about games.
- Challenge: build a **confidential game on the Zama Protocol that would not be possible on a fully transparent blockchain**.

### 1.2 Season 5 challenge
- Season 5 has only one track, **Confidential Gaming**.
- Every submission must be a **game built on the Zama Protocol and deployed to Sepolia testnet**.
- Rewards are paid in **confidential USD (cUSDT)**, built on **ERC-7984** and powered by the Zama Protocol.
- Problem framing: onchain games expose every hand, bet, move, roll and winner. Examples from the post:
  - Poker where hole cards are public.
  - Mystery box whose odds and result anyone can read on an explorer.
  - Raffle where entries and winners are exposed.
- Ask: games that **only work because state stays encrypted**, and that people actually want to play.
- FHE working is "the entry ticket, not the goal". The post wants fun games.
- Example directions from the post:
  - Hands stay hidden until played.
  - Odds are provable while results stay private.
  - Draws anyone can verify and nobody can spy on.

### 1.3 How to participate: submission requirements
1. **Smart contract and frontend**
2. **Clear documentation**
3. **3-minute video pitch.** Real-person pitch only. "AI-generated video or voice will not be considered."
4. **X post** introducing the project

Extra wording on the form intro (form page 1 of 6):
- Game on the Zama Protocol, deployed on Sepolia testnet, with **smart contract + frontend codebase + working demo on a website**.
- 3-minute video demo, real person only (same no-AI-video/voice rule).
- **Thread or article on X** introducing the project.
- Deadline written there as "December 14th, 23:59 AOE".

### 1.4 Judging criteria
The post says entries are judged on gameplay, confidentiality design, fairness, code quality, and how much confidentiality shapes the game. **No weights or percentages are given.** Six criteria, in page order:

| # | Criterion | What judges check |
|---|---|---|
| a | **Gameplay and UX** | Is the game fun and intuitive? Does it make encrypted state feel simple? |
| b | **Confidentiality design** | What stays encrypted, does it matter, and would the game break if state were public? |
| c | **Fairness** | Where chance is involved: is randomness generated onchain, and can players verify the outcome? |
| d | **Functionality** | Does the game work end-to-end on Sepolia? Can a full round be played and verified? |
| e | **Demo quality** | How well the 3-minute video communicates the game. |
| f | **Code quality** | Clean, well-tested, documented. |

### 1.5 Reward
- Total **5,000 cUSDT**, up to 3 winners:
  - 1st: **2,500 cUSDT**
  - 2nd: **1,500 cUSDT**
  - 3rd: **1,000 cUSDT**
- "Distribution may be adjusted based on the quality of submissions."
- Applications close **December 14, 2026 (23:59 AOE)**.

### 1.6 Resources (as listed in the post)
1. Zama Protocol documentation: https://docs.zama.org/protocol
2. Quick Start Tutorial: https://docs.zama.org/protocol/solidity-guides/getting-started/quick-start-tutorial
3. Encrypted random numbers: https://docs.zama.org/protocol/solidity-guides/smart-contract/operations/random
4. Hardhat template for FHEVM: https://github.com/zama-ai/fhevm-hardhat-template
5. OpenZeppelin Confidential Contracts: https://github.com/OpenZeppelin/openzeppelin-confidential-contracts
6. FHEVM Examples: https://docs.zama.org/protocol/examples/
7. Official Testnet Confidential Token Registry: https://docs.zama.org/protocol/protocol-apps/addresses/testnet/sepolia

Extra resources listed on the **form** (not in the post):
- Zama SDK: https://docs.zama.org/protocol/sdk
- Confidential Token Registry (GitHub): https://github.com/zama-ai/protocol-registry/blob/main/testnet.md#ethereum-sepolia-ethereum_sepolia

### 1.7 Support / community links
- Need help: developer@zama.org
- Zama website: https://www.zama.org
- Developer Hub: https://www.zama.org/developer-hub
- Community Forum: https://community.zama.org/ (FHEVM category: https://community.zama.org/c/zama-protocol/15)
- X: https://x.com/zama
- Telegram: https://t.me/zama_on_telegram
- Discord: https://discord.com/invite/zama
- Contact the team: https://www.zama.org/contact?view=support
- SDK issues: https://github.com/zama-ai/sdk/issues
- FHEVM issues: https://github.com/zama-ai/fhevm/issues

### 1.8 Not stated anywhere (checked)
- No eligibility rules, team-size limits or country restrictions.
- No FAQ.
- No judging weights.
- Form fields on pages 2–6 were not readable without a browser. Open the form manually before the deadline to see every field.

---

## 2. Docs: Zama Protocol landing (https://docs.zama.org/protocol)
- Title: "Zama Confidential Blockchain Protocol Docs". Purpose: build confidential dApps with FHE.
- Machine-readable index: https://docs.zama.org/protocol/llms.txt · GitBook MCP: https://docs.zama.org/protocol/~gitbook/mcp
- Where to go next:
  - Litepaper: https://docs.zama.org/protocol/zama-protocol-litepaper
  - Quick Start: https://docs.zama.org/protocol/solidity-guides/getting-started/quick-start-tutorial
  - Solidity Guides: https://docs.zama.org/protocol/solidity-guides
  - Zama SDK: https://docs.zama.org/protocol/sdk
  - Protocol Apps: https://docs.zama.org/protocol/protocol-apps/readme.md
  - FHE on Blockchain: https://docs.zama.org/protocol/protocol/overview.md
  - Examples: https://docs.zama.org/protocol/examples/

Solidity Guides sidebar (current): Overview · What is FHEVM Solidity · Set up Hardhat · Set up Foundry · Quick start tutorial (Hardhat) · Configuration (`smart-contract/configure.md`) · Contract addresses · Supported types · Handles · Operations on encrypted types (Casting and trivial encryption; Generate random numbers) · Encrypted inputs · Access Control List (ACL examples; User decryption delegation `smart-contract/acl/delegation.md`; Reorgs handling) · Logics (Branching; Dealing with branches and conditions; Error handling) · Public Decryption · FHEVM API reference · Hardhat plugin (Write FHEVM tests; Deploy contracts and run tests `development-guide/hardhat/run_test.md`; Write FHEVM-enabled Hardhat Tasks) · Foundry (tests; deploy; forge-fhevm API) · HCU (`development-guide/hcu.md`) · How to transform your contract into FHEVM.

---

## 3. Quick Start Tutorial (Hardhat), ~30 min

Steps: 1) set up env → 2) write plain contract → 3) convert to FHEVM → 4) test it.

### 3.1 Setup (https://docs.zama.org/protocol/solidity-guides/getting-started/setup)
- Node.js: even-numbered LTS (v18.x, v20.x). Odd versions (v21, v23) give Hardhat warnings. Template's `package.json` needs **Node >=20**, npm >=7.
```bash
node -v
npm -v
```
- Create a repo from https://github.com/zama-ai/fhevm-hardhat-template via **"Use this template"**, then:
```bash
git clone <url-to-your-new-repo>
cd <your-new-repo-name>
npm install
```
- Config vars (only needed for Sepolia):
```bash
npx hardhat vars set MNEMONIC
npx hardhat vars set INFURA_API_KEY
npx hardhat vars set ETHERSCAN_API_KEY   # optional, for verify
```
- Defaults if not set (not for real use): `MNEMONIC = "test test test test test test test test test test test junk"`, `INFURA_API_KEY = "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"`.
- Missing var error: `Error HH1201: Cannot find a value for the configuration variable 'MNEMONIC'. ...`
- Optional VS Code extensions: `esbenp.prettier-vscode`, `dbaeumer.vscode-eslint`, `juanblanco.solidity` or `nomicfoundation.hardhat-solidity`.
- Clean slate:
```bash
rm -rf test/* contracts/* deploy ./fhevmTemp ./artifacts ./cache ./coverage ./types ./coverage.json ./dist
```

### 3.2 Plain contract (`contracts/Counter.sol`)
- `uint32 private _count;` with `getCount()`, `increment(uint32)`, `decrement(uint32)` (with `require(_count >= value, "Counter: cannot decrement below zero")`).
- `npx hardhat compile`, then test `test/Counter.ts` with `ethers.getSigners()` (owner, alice, bob), `deployFixture()` via `ethers.getContractFactory("Counter")`, and `npx hardhat test`.

### 3.3 Convert to FHEVM (`contracts/FHECounter.sol`)
```solidity
import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract FHECounter is ZamaEthereumConfig {
    euint32 private _count;

    function getCount() external view returns (euint32) { return _count; }

    function increment(externalEuint32 inputEuint32, bytes calldata inputProof) external {
        euint32 evalue = FHE.fromExternal(inputEuint32, inputProof);
        _count = FHE.add(_count, evalue);
        FHE.allowThis(_count);
        FHE.allow(_count, msg.sender);
    }

    function decrement(externalEuint32 inputEuint32, bytes calldata inputProof) external {
        euint32 encryptedEuint32 = FHE.fromExternal(inputEuint32, inputProof);
        _count = FHE.sub(_count, encryptedEuint32);
        FHE.allowThis(_count);
        FHE.allow(_count, msg.sender);
    }
}
```
Rules from the tutorial:
- **Must inherit `ZamaEthereumConfig`** (config for Ethereum mainnet and Sepolia). Without it there is no FHEVM on Sepolia or Hardhat. The current docs use `ZamaEthereumConfig`, not `SepoliaConfig`.
- `inputProof` = ZKPoK proving the value was encrypted off-chain by `msg.sender` and is bound to `address(this)`.
- `FHE.fromExternal` verifies the proof and returns a usable handle.
- Grant **both** `FHE.allowThis` and `FHE.allow(.., msg.sender)`. Without both, the user cannot decrypt.
- The example skips overflow/underflow checks. Production code needs range checks.

### 3.4 Test (`test/FHECounter.ts`)
```ts
import { FHECounter, FHECounter__factory } from "../types";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

// uninitialized handle
expect(await fheCounterContract.getCount()).to.eq(ethers.ZeroHash);

// encrypt input (bound to contract + user)
const encryptedOne = await fhevm
  .createEncryptedInput(fheCounterContractAddress, signers.alice.address)
  .add32(1)
  .encrypt();

const tx = await fheCounterContract.connect(signers.alice)
  .increment(encryptedOne.handles[0], encryptedOne.inputProof);
await tx.wait();

// user decrypt
const clear = await fhevm.userDecryptEuint(
  FhevmType.euint32, await fheCounterContract.getCount(),
  fheCounterContractAddress, signers.alice);
```
- `getCount()` returns a bytes32 handle. Zero handle means uninitialized.
- `userDecryptEuint(type, handle, contractAddress, signer)`: the contract must hold an `FHE.allow` permission for that user.

### 3.5 Deploy and run tests (https://docs.zama.org/protocol/solidity-guides/development-guide/hardhat/run_test)

| Mode | Encryption | Persistent | Speed |
|---|---|---|---|
| Hardhat (in-memory, default) | mock | no | very fast |
| Hardhat Node (local) | mock | yes | fast |
| Sepolia | **real** | yes | slow, needs Sepolia ETH |

```bash
# in-memory
npx hardhat test --network hardhat

# local node
npx hardhat node                                   # terminal 1
npx hardhat test --network localhost
npx hardhat deploy --network localhost
npx hardhat fhevm check-fhevm-compatibility --network localhost --address <addr>
npx hardhat --network localhost task:decrypt-count
npx hardhat --network localhost task:increment --value 1

# Sepolia
npx hardhat clean
npx hardhat compile --network sepolia
npx hardhat deploy --network sepolia
npx hardhat fhevm check-fhevm-compatibility --network sepolia --address <addr>
npx hardhat --network sepolia task:decrypt-count
npx hardhat --network sepolia task:increment --value 1
npx hardhat verify --network sepolia <CONTRACT_ADDRESS>
npx hardhat test --network sepolia
```
- An internal exception from `check-fhevm-compatibility` on Sepolia usually means the contract was not compiled for Sepolia.

---

## 4. Hardhat template (https://github.com/zama-ai/fhevm-hardhat-template)
- `fhevm-hardhat-template` v0.4.1, license **BSD-3-Clause-Clear**. Engines: node >=20, npm >=7.
- Layout: `contracts/` (FHECounter.sol), `deploy/`, `tasks/` (accounts, FHECounter), `test/`, `hardhat.config.ts`, plus `.solhint.json`, `.solcover.js`, `.prettierrc.yml`, `eslint.config.mjs`, `.github/workflows`.
- `hardhat.config.ts`:
  - Plugins: `@fhevm/hardhat-plugin`, `@nomicfoundation/hardhat-chai-matchers`, `hardhat-ethers`, `hardhat-verify`, `@typechain/hardhat`, `hardhat-deploy`, `hardhat-gas-reporter`, `solidity-coverage`.
  - Networks: `hardhat` (31337), `anvil` (31337, `http://localhost:8545`), `sepolia` (11155111, `https://sepolia.infura.io/v3/${INFURA_API_KEY}`), mnemonic path `m/44'/60'/0'/0/`, 10 accounts, `namedAccounts.deployer = 0`.
  - Solidity **0.8.27**, optimizer runs 800, `evmVersion: "cancun"`, `bytecodeHash: "none"`.
  - Typechain → `types/`, target `ethers-v6`. Gas reporter runs only when `REPORT_GAS` is set.
- npm scripts:

| script | command |
|---|---|
| compile | `cross-env TS_NODE_TRANSPILE_ONLY=true hardhat compile` (+ postcompile typechain) |
| test | `hardhat test` |
| test:sepolia | `hardhat test --network sepolia` |
| coverage | `cross-env SOLIDITY_COVERAGE=true hardhat coverage --solcoverjs ./.solcover.js --temp artifacts --testfiles "test/**/*.ts"` |
| lint | `lint:sol` (solhint --max-warnings 0) + `lint:ts` (eslint) + `prettier:check` |
| clean | rimraf fhevmTemp/artifacts/cache/coverage/types/dist + typechain |
| chain | `hardhat node --network hardhat --no-deploy` |
| deploy:localhost / deploy:sepolia | `hardhat deploy --network <net>` |
| verify:sepolia | `hardhat verify --network sepolia` |

- Key deps: `@fhevm/solidity ^0.11.1`, `@fhevm/mock-utils ^0.4.2`, `encrypted-types ^0.0.4`, `@fhevm/hardhat-plugin ^0.4.2`, `@zama-fhe/relayer-sdk ^0.4.1`, `hardhat ^2.28.6`, `hardhat-deploy ^0.11.45`, `ethers ^6.16.0`, `typescript ^5.9.3`, `chai ^4.5.0`, `mocha ^11.7.5`.
- README links: Quick Start, FHEVM docs https://docs.zama.ai/fhevm, Setup, Testing guide (`development-guide/hardhat/write_test`), Hardhat plugin guide, Discord https://discord.gg/zama.

---

## 5. Encrypted random numbers (https://docs.zama.org/protocol/solidity-guides/smart-contract/operations/random)
**This is the "Fairness" criterion.**

| Function | Returns |
|---|---|
| `FHE.randEbool()` | `ebool` |
| `FHE.randEuint8()` | `euint8` |
| `FHE.randEuint16()` | `euint16` |
| `FHE.randEuint32()` | `euint32` |
| `FHE.randEuint64()` | `euint64` |
| `FHE.randEuint128()` | `euint128` |
| `FHE.randEuint256()` | `euint256` |

- Bounded: `FHE.randEuint8(32)` → 0–31, `FHE.randEuint16(512)` → 0–511, `FHE.randEuint32(65536)` → 0–65535. **The upper bound must be a power of 2.** The range is `[0, upperBound-1]`.
```solidity
function randomBoundedNumber(uint16 upperBound) public returns (euint16) {
    return FHE.randEuint16(upperBound);
}
```
- Must run inside a **transaction**, because it mutates on-chain PRNG state. **It cannot run via `eth_call`**, so never generate randomness in a `view` function.
- Source is a CSPRNG. The value stays encrypted until explicitly decrypted.
- Every call costs gas, so use it sparingly. HCU limits: https://docs.zama.org/protocol/solidity-guides/development-guide/hcu.md
- Non-power-of-2 ranges (for example d6 or a 52-card deck) are not covered by the docs. Options: use a power-of-2 bound plus rejection or modulo with its bias noted, or use `FHE.rem` (verify it exists in the API reference).

---

## 6. FHEVM Examples (https://docs.zama.org/protocol/examples/)
Index (19 entries):
1. FHE counter: `/examples/basic/fhe-counter`
2. FHE Operations: `/examples/basic/fhe-operations` → Add `/fheadd`, If-then-else `/fheifthenelse`
3. Encryption: `/examples/basic/encryption` → single value `/fhe-encrypt-single-value`, multiple values `/fhe-encrypt-multiple-values`
4. Decryption: `/examples/basic/decryption` → user decrypt single `/fhe-user-decrypt-single-value`, user decrypt multiple `/fhe-user-decrypt-multiple-values`, **public decrypt single: Heads or Tails** `/heads-or-tails`, **public decrypt multiple: Highest Die Roll** `/highest-die-roll`
5. OpenZeppelin: `/examples/openzeppelin-confidential-contracts/openzeppelin`, ERC7984 `/erc7984`, ERC20→wrapped ERC7984 `/erc7984/erc7984erc20wrappermock`, swap ERC7984→ERC20 `/erc7984/swaperc7984toerc20`, Vesting Wallet `/vesting-wallet`
6. Auctions: **Sealed-Bid Auction** `/examples/auctions/sealed-bid-auction` + tutorial `/sealed-bid-auction/sealed-bid-auction-tutorial`

(All under `https://docs.zama.org/protocol`. There is no rock-paper-scissors or poker example.)

### 6.1 Heads or Tails: random + public decryption pattern (directly relevant to games)
```solidity
import {FHE, ebool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

function headsOrTails(address headsPlayer, address tailsPlayer) external {
    ebool headsOrTailsResult = FHE.randEbool();
    // store Game struct
    FHE.makePubliclyDecryptable(headsOrTailsResult);
    emit GameCreated(gameId, headsPlayer, tailsPlayer, encryptedHasHeadsWon);
}

function recordAndVerifyWinner(uint256 gameId, bytes memory abiEncodedClearGameResult, bytes memory decryptionProof) public {
    bytes32[] memory cts = new bytes32[](1);
    cts[0] = FHE.toBytes32(game.encryptedHasHeadsWon);
    FHE.checkSignatures(cts, abiEncodedClearGameResult, decryptionProof); // reverts if invalid
    bool decodedClearResult = abi.decode(abiEncodedClearGameResult, (bool));
    // set winner, one-shot ("Game winner already revealed")
}
```
- Off-chain: `fhevm.publicDecrypt([handle])` returns `abiEncodedClearValues` + `decryptionProof`, which go to the contract. A forged proof reverts with `KMSInvalidSigner(address)`. A proof taken from another game also fails.
- `getWinner` reverts with "Game winner not yet revealed" until the result is settled.
- The example's tests only run in mock mode (`hre.fhevm.isMock`).

### 6.2 User decryption: single value
- `FHE.asEuint32(value)` = trivial encryption. Always call `FHE.allowThis(x)` + `FHE.allow(x, msg.sender)`.
- Without `allowThis` the user cannot decrypt. Error: `dapp contract (.+) is not authorized to user decrypt handle (.+).`
- ACL is set on-chain. The actual decryption runs off-chain in the frontend.

### 6.3 Sealed-bid auction (`BlindAuction`): hidden-bid pattern
- Inherits `ZamaEthereumConfig, ReentrancyGuard, IERC721Receiver`. Pays with an ERC7984 token (`IERC7984 confidentialToken`). Prize is an ERC721.
- State: `euint64 private highestBid; eaddress private winningAddress; mapping(address => euint64) private bids;`
- `bid(externalEuint64 encryptedAmount, bytes inputProof)`: `FHE.fromExternal` → `FHE.allowTransient` → `confidentialTransferFrom` → actual amount = balance delta via `FHE.sub` → accumulate the bid → `FHE.lt` + `FHE.select` update `highestBid` / `winningAddress` (encrypted branching, no `if`).
- `decryptWinningAddress()` (after the end) → `FHE.makePubliclyDecryptable(winningAddress)` → `resolveAuction(abiEncodedClearResult, decryptionProof)` → `FHE.checkSignatures` → `abi.decode(.., (address))`.
- `winnerClaimPrize()`, and `withdraw(address bidder)` refunds losers via `confidentialTransfer`.
- Caveat seen in the code: `withdraw(address)` and the resolve functions can be called by anyone.
- Test: bidders call `setOperator` on the ERC7984 token before bidding.

### 6.4 ERC7984 example
```solidity
contract ERC7984Example is ZamaEthereumConfig, ERC7984, Ownable2Step {
    constructor(address owner, uint64 amount, string memory name, string memory symbol, string memory contractURI)
    { euint64 encryptedAmount = FHE.asEuint64(amount); _mint(owner, encryptedAmount); }
}
```
- Transfer: `confidentialTransfer(address,bytes32,bytes)`. Errors: `ERC7984ZeroBalance(address)`, `ERC7984InvalidReceiver(address)`.
- Mint/burn come in a visible flavor (`mint(address,uint64)`, amount visible in calldata) and a confidential flavor (`confidentialMint(address, externalEuint64, bytes)`).
- Override `_update` with `FHE.allow(confidentialTotalSupply(), owner())` so the owner can decrypt total supply.
- Confidential ops cost more gas.

---

## 7. OpenZeppelin Confidential Contracts (https://github.com/OpenZeppelin/openzeppelin-confidential-contracts)
- Described as "An experimental library for developing on the Zama fhEVM". License MIT. Docs: https://docs.openzeppelin.com/confidential-contracts
- Install (latest audited release):
```bash
npm install @openzeppelin/confidential-contracts
```
```solidity
pragma solidity ^0.8.27;
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
abstract contract MyToken is ERC7984 { constructor() ERC7984("MyToken", "MTN") {} }
```
- Note: every confidential contract **must set the coprocessor config**, for example by inheriting `ZamaEthereumConfig`.
- Warning: many functions **do not revert on failure** the way normal contracts do. Develop with extreme care.
- Modules: `finance/`, `governance/`, `interfaces/`, `token/`, `utils/` (mocks are not published).
- Master is v0.5.3 and its dev stack uses `@fhevm/solidity ^0.13.3`, while the template uses `^0.11.1`. **Version mismatch: check compatibility before mixing them.**

---

## 8. Zama SDK, frontend (https://docs.zama.org/protocol/sdk)
- The new default SDK. The legacy `@zama-fhe/relayer-sdk` lives at https://github.com/zama-ai/relayer-sdk (the template still pulls relayer-sdk ^0.4.1 for tests).
- Install:
```bash
pnpm add @zama-fhe/react-sdk @zama-fhe/sdk @tanstack/react-query   # React
pnpm add @zama-fhe/sdk                                             # vanilla / Node
```
- Setup:
```ts
import { createConfig } from "@zama-fhe/sdk/viem";
import { ZamaSDK } from "@zama-fhe/sdk";
import { web } from "@zama-fhe/sdk/web";      // browser; node() from "@zama-fhe/sdk/node" for backend
import { sepolia } from "@zama-fhe/sdk/chains";

const sdk = new ZamaSDK(createConfig({
  chains: [sepolia], publicClient, walletClient, storage,
  relayers: { [sepolia.id]: web() },
}));
```
- **The Sepolia relayer needs no API key** (quick start). The overview shows an optional override `relayerUrl: "https://your-app.com/api/relayer/11155111"`. Relayer variants: `web()`, `node()`, `cleartext()` (local).
- **Encrypt input:**
```ts
const { encryptedValues, inputProof } = await sdk.encrypt({
  values: [{ value: 42n, type: "euint64" }],   // types: "euint32", "euint64", "ebool", ...
  contractAddress, userAddress,
});
const txHash = await sdk.signer!.writeContract({ address, abi, functionName: "store", args: [encryptedValues[0]!, inputProof] });
await sdk.provider.waitForTransactionReceipt(txHash);   // wait before reading back, or the handle is stale/zero
```
- **User decrypt** (private values): `await sdk.decryption.decryptValues([{ encryptedValue, contractAddress }])` returns an object keyed by handle. The first call asks the wallet to sign an EIP-712 permit, so trigger it from a user click. Permits are stored in IndexedDB with a 30-day TTL. `transportKeyPairTTL` is configurable. The cache clears on wallet change (`clearCredentialsOnWalletChange: false` keeps it).
- **Public decrypt:** `await sdk.decryption.decryptPublicValues([handle])` returns `clearValues`, `decryptionProof`, `abiEncodedClearValues`. Pass the last two to the contract's `FHE.checkSignatures` finalize function. No signer needed.
- **React hooks:** `useEncrypt`, `useDecryptValues(inputs, { enabled })`, `useDecryptPublicValues`, `useZamaSDK`, `useHasPermit({ contractAddresses })`, `useGrantPermit`, `useConfidentialBalance`, `useListPairs`, `useShield`, `useConfidentialTransfer`. Gate decrypt hooks behind `useHasPermit`.
- Permits: `sdk.permits.grantPermit(contractAddresses)`, `permits.revokePermits()`, `permits.clear()`. Low-level option: `sdk.relayer.decryptValuesFromPairs`.
- Token helpers (wrapped tokens): `shield(1000n)`, `balanceOf(address)`, `confidentialTransfer("0xRecipient", 500n)`, `unshield(500n)`.
- **Browser headers** for multi-threaded encryption: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` (Vite `server.headers` / Next `headers()`). Without them the SDK runs single-threaded and logs a warning. With SSR, add `"use client"` to components that use the hooks.
- More docs: Configuration `/sdk/guides/configuration`, Encrypt/decrypt `/sdk/guides/encrypt-decrypt`, Decrypt from event logs `/sdk/guides/decrypt-from-event-logs`, Node backend `/sdk/guides/node-js-backend`, First confidential dApp `/sdk/getting-started/first-confidential-dapp`, ZamaSDK reference `/sdk/api-references/sdk/zamasdk`, React reference `/sdk/api-references/react`, Security model `/sdk/concepts/security-model`. Examples: https://github.com/zama-ai/sdk/tree/main/examples

---

## 9. Sepolia addresses (registry)
Sources: https://docs.zama.org/protocol/protocol-apps/addresses/testnet/sepolia and https://raw.githubusercontent.com/zama-ai/protocol-registry/main/testnet.md
Explorer: `https://sepolia.etherscan.io/address/<addr>` or `https://eth-sepolia.blockscout.com/address/<addr>`

### 9.1 FHEVM protocol contracts (host)
| Name | Address |
|---|---|
| ACL_HOST | 0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D |
| FHEVM_EXECUTOR | 0x92C920834Ec8941d2C77D188936E1f7A6f49c127 |
| HCU_LIMIT | 0xa10998783c8CF88D886Bc30307e631D6686F0A22 |
| INPUT_VERIFIER | 0xBBC1fFCdc7C316aAAd72E807D9b0272BE8F84DA0 |
| KMS_GENERATION_HOST | 0x77389113d7000EcBCfc2bDed57202f5f46109934 |
| KMS_VERIFIER | 0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A |
| PROTOCOL_CONFIG | 0x51f9AFBc89Ea792e1a21a12AB802ab58D4dbee83 |

(`ZamaEthereumConfig` already wires these. Listed here only for reference.)

### 9.2 Tokens
| Name | Address |
|---|---|
| Zama Token | 0xa798B04149e7a61cc95B7D114AD420e8969eA268 |
| Zama OFT Adapter | 0x55D5258841e9Fd304007683ff4637b0a80fb0e62 |
| Wrappers Registry | 0x2f0750Bbb0A246059d80e94c454586a7F27a128e |

### 9.3 Confidential tokens (ERC-7984 wrappers)
Mock wrappers wrap test ERC-20s whose `mint(address to, uint256 amount)` is **public, max 1,000,000 per call**. This is handy for in-game currency or bets. Non-mock wrappers are restricted.

| Name | Symbol | Wrapper | Underlying ERC-20 | Mint |
|---|---|---|---|---|
| Confidential USDC (Mock) | cUSDCMock | 0x7c5BF43B851c1dff1a4feE8dB225b87f2C223639 | 0x9b5Cd13b8eFbB58Dc25A05CF411D8056058aDFfF | public |
| Confidential USDT (Mock) | cUSDTMock | 0x4E7B06D78965594eB5EF5414c357ca21E1554491 | 0xa7dA08FafDC9097Cc0E7D4f113A61e31d7e8e9b0 | public |
| Confidential WETH (Mock) | cWETHMock | 0x46208622DA27d91db4f0393733C8BA082ed83158 | 0xff54739b16576FA5402F211D0b938469Ab9A5f3F | public |
| Confidential BRON (Mock) | cBRONMock | 0xaa5612FA27c927a0c7961f5AEFEE5ba3A0F9C891 | 0xFf021fB13cA64e5354c62c954b949a88cfDEb25E | public |
| Confidential ZAMA (Mock) | cZAMAMock | 0xf2D628d2598aF4eAF94CB76a437Ff86CA78FfbFB | 0x75355a85c6FB9df5f0C80FF54e8747EEe9a0BF57 | public |
| Confidential tGBP (Mock) | ctGBPMock | 0xfCE5c7069c5525eF6c8C2b2E35A745bA20a2F7CC | 0x93c931278A2aad1916783F952f94276eA5111442 | public |
| Confidential XAUt (Mock) | cXAUtMock | 0xe4FcF848739845BC81Dee1d5352cf3844F0a60C7 | 0x24377AE4AA0C45ecEe71225007f17c5D423dd940 | public |
| Confidential tGBP | ctGBP | 0x167DC962808B32CFFFc7e14B5018c0bE06A3A208 | 0xf6Ef9ADB61A48E29E36bc873070A46A3D2667ff3 | restricted |
| Confidential steakcUSDC | csteakcUSDC | 0x13F7d34A4f0102734F19E3Ff16e068Fe194B28c4 (docs page) / 0x3f07Ef5A0C1E633DDfDC59b96218f8ED5b1d6f71 (registry) | 0x6AB54988261AEC573a2CA13cF802d3B1114f864C | restricted |

The registry also lists CONFIDENTIAL_WBTC 0x4bCCb68Ab353cb1472DEA27577d30aA345402cC7, CONFIDENTIAL_AUSD 0xb037DebA1a0cf7e4dA65670c0377BF972a52eD3c, CONFIDENTIAL_SWAP 0xab86445f72A64A99C8d248dcE004915B45C88e20, plus many vault, batcher, staking and governance contracts that this jam does not need (see the registry file).

---

## 10. FHEVM rules of thumb (pulled from the resources above)
- Inherit `ZamaEthereumConfig` in every FHE contract.
- Encrypted input = `externalEuintX` + `bytes inputProof` → `FHE.fromExternal`.
- After every state write: `FHE.allowThis(h)`. To let a player see a value: `FHE.allow(h, player)`. For a one-tx handoff to another contract: `FHE.allowTransient`.
- No `if` on encrypted values. Use `FHE.select(cond, a, b)` with comparisons (`FHE.lt`, `FHE.eq`, ...).
- Reveal: `FHE.makePubliclyDecryptable(h)` → off-chain `publicDecrypt` → on-chain `FHE.checkSignatures(cts, abiEncodedClear, proof)`.
- Private view: `FHE.allow(h, user)` → frontend `decryptValues` (EIP-712 permit).
- Randomness: `FHE.randEuintX(powerOf2Bound)` in a tx only, never in `view`/`eth_call`.
- Failed encrypted ops often **don't revert** (an encrypted transfer can move 0). Design UX for that.
- Wait for the tx receipt before reading a handle back.
- Real encryption only on Sepolia (needs Sepolia ETH). Hardhat and local node use mocks.
