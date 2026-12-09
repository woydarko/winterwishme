import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import type { WinterWishMe } from "../types";
import { Actor, Kind, Phase, deploy, deriveRoundTs, resolvePending } from "./helpers";

describe("WinterWishMe setup", function () {
  let c: WinterWishMe;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async () => {
    [, alice, bob] = await ethers.getSigners();
    c = (await deploy()) as unknown as WinterWishMe;
  });

  it("startGame sets PENDING_REVEAL with one handle", async () => {
    await (await c.connect(alice).startGame()).wait();
    const g = await c.getGame(alice.address);
    expect(g.phase).to.eq(Phase.PENDING_REVEAL);
    expect(g.pendingKind).to.eq(Kind.SETUP);
    const handles = await c.getPendingHandles(alice.address);
    expect(handles.length).to.eq(1);
    expect(handles[0]).to.not.eq(ethers.ZeroHash);
  });

  it("resolve SETUP loads round 1 with N in [2,8], R in [1,N-1], 2 items each side, player turn", async () => {
    await (await c.connect(alice).startGame()).wait();
    // anyone may resolve: bob relays it
    const { res } = await resolvePending(c, alice.address, bob);
    const g = await c.getGame(alice.address);
    expect(g.round).to.eq(1n);
    expect(g.remaining).to.be.gte(2n).and.lte(8n);
    expect(g.remainingRocks)
      .to.be.gte(1n)
      .and.lte(g.remaining - 1n);
    expect(g.playerItems.filter((i) => i !== 0n).length).to.eq(2);
    expect(g.santaItems.filter((i) => i !== 0n).length).to.eq(2);
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
    expect(g.pendingKind).to.eq(Kind.NONE);
    expect((await c.getPendingHandles(alice.address)).length).to.eq(0);
    // eager draw: the chambered snowball exists before the player decides (handle, or plaintext when certain)
    expect(g.nextKnown || (await c.getNextHandle(alice.address)) !== ethers.ZeroHash).to.eq(true);

    // state matches the TS derivation of the revealed seed
    const seed = BigInt(Object.values(res.clearValues)[0] as bigint);
    const d = deriveRoundTs(seed, 1);
    expect(Number(g.remaining)).to.eq(d.n);
    expect(Number(g.remainingRocks)).to.eq(d.r);
    expect(g.playerItems.slice(0, 2).map(Number)).to.deep.eq(d.playerDeal);
    expect(g.santaItems.slice(0, 2).map(Number)).to.deep.eq(d.santaDeal);
  });

  it("round values match TS derivation for seed 42", async () => {
    // Shared vector with the client rules port (computed with viem keccak256/encodeAbiParameters).
    const expected = { n: 2, r: 1, playerDeal: [2, 4], santaDeal: [2, 2] };
    expect(deriveRoundTs(42n, 1)).to.deep.eq(expected);
    const [n, r, playerDeal, santaDeal] = await c.deriveRound(42n, 1);
    expect({
      n: Number(n),
      r: Number(r),
      playerDeal: playerDeal.map(Number),
      santaDeal: santaDeal.map(Number),
    }).to.deep.eq(expected);
  });

  it("resolve with forged proof reverts", async () => {
    await (await c.connect(alice).startGame()).wait();
    const handles = await c.getPendingHandles(alice.address);
    const res = await fhevm.publicDecrypt([...handles]);
    const forgedClear = ethers.AbiCoder.defaultAbiCoder().encode(["uint64"], [42n]);
    const { nonce } = await c.getGame(alice.address);
    await expect(c.resolve(alice.address, nonce, forgedClear, res.decryptionProof)).to.be.reverted;
    // state unchanged, the honest proof still works
    expect((await c.getGame(alice.address)).phase).to.eq(Phase.PENDING_REVEAL);
    await (await c.resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof)).wait();
    expect((await c.getGame(alice.address)).phase).to.eq(Phase.AWAIT_PLAYER);
  });

  it("resolve without pending reveal reverts NoPendingReveal", async () => {
    await expect(c.resolve(alice.address, 0, "0x", "0x")).to.be.revertedWithCustomError(c, "NoPendingReveal");
  });

  it("startGame mid-game resets", async () => {
    await (await c.connect(alice).startGame()).wait();
    await resolvePending(c, alice.address);
    const before = await c.getGame(alice.address);
    await expect(c.connect(alice).startGame()).to.emit(c, "GameStarted").withArgs(alice.address);
    const g = await c.getGame(alice.address);
    expect(g.phase).to.eq(Phase.PENDING_REVEAL);
    expect(g.pendingKind).to.eq(Kind.SETUP);
    expect(g.round).to.eq(0n);
    expect(g.remaining).to.eq(0n);
    expect(g.playerItems.every((i) => i === 0n)).to.eq(true);
    expect(g.nonce).to.be.gt(before.nonce); // monotonic across resets
    await resolvePending(c, alice.address);
    expect((await c.getGame(alice.address)).round).to.eq(1n);
  });

  it("startGame mid-match records a loss", async () => {
    // AWAIT_PLAYER: abandoning is a forfeit
    await (await c.connect(alice).startGame()).wait();
    await resolvePending(c, alice.address);
    await expect(c.connect(alice).startGame()).to.emit(c, "GameOver").withArgs(alice.address, false);

    // pending SETUP: its seed is public, so a free restart would re-roll round 1 (audit 2026-12-09) -> blocked
    const handles = await c.getPendingHandles(alice.address);
    const { nonce } = await c.getGame(alice.address);
    const res = await fhevm.publicDecrypt([...handles]);
    await expect(c.connect(alice).startGame()).to.be.revertedWithCustomError(c, "WrongPhase");
    // after SETUP_REROLL_DELAY: allowed again (relayer-stall escape hatch), still a loss, old proof is dead
    await time.increase(await c.SETUP_REROLL_DELAY());
    await expect(c.connect(alice).startGame()).to.emit(c, "GameOver").withArgs(alice.address, false);
    await expect(
      c.resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof),
    ).to.be.revertedWithCustomError(c, "StaleNonce");
  });

  it("startGame while a shot reveal is pending is allowed at once (a forfeit, not a re-roll)", async () => {
    await (await c.connect(alice).startGame()).wait();
    await resolvePending(c, alice.address);
    await (await c.connect(alice).fire([], true)).wait();
    const g = await c.getGame(alice.address);
    if (g.phase !== Phase.PENDING_REVEAL) return; // certain snowball: resolved inside fire, nothing pending
    expect(g.pendingKind).to.not.eq(Kind.SETUP);
    await expect(c.connect(alice).startGame()).to.emit(c, "GameOver").withArgs(alice.address, false);
  });

  it("startGame from IDLE emits no GameOver", async () => {
    await expect(c.connect(alice).startGame()).to.not.emit(c, "GameOver");
  });
});
