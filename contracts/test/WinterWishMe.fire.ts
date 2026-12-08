import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";

import type { WinterWishMeHarness } from "../types";
import { Actor, Kind, Phase, deploy, deriveRoundTs, resolvePending } from "./helpers";

export const NO_ITEMS: [number, number, number, number] = [0, 0, 0, 0];

describe("WinterWishMe fire", function () {
  let c: WinterWishMeHarness;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async () => {
    [, alice, bob] = await ethers.getSigners();
    c = (await deploy("WinterWishMeHarness")) as unknown as WinterWishMeHarness;
  });

  async function setPool(n: number, r: number, pBumps = 0, sBumps = 0) {
    await (await c.setState(alice.address, n, r, NO_ITEMS, NO_ITEMS, pBumps, sBumps)).wait();
  }
  async function force(isRock: boolean) {
    await (await c.forceNext(alice.address, isRock)).wait();
  }

  it("fire at santa with rock adds santa bump and passes turn", async () => {
    await setPool(4, 2);
    await force(true);
    await (await c.connect(alice).fire([], true)).wait();
    let g = await c.getGame(alice.address);
    expect(g.phase).to.eq(Phase.PENDING_REVEAL);
    expect(g.pendingKind).to.eq(Kind.EXCHANGE); // v2: Santa's reply rides the same reveal
    expect(g.pendingAtSanta).to.eq(true);
    const handles = await c.getPendingHandles(alice.address);
    expect(handles[0]).to.eq(await c.getNextHandle(alice.address));
    const res = await fhevm.publicDecrypt([...handles]);
    const rc = await (
      await c.connect(bob).resolve(alice.address, g.nonce, res.abiEncodedClearValues, res.decryptionProof)
    ).wait();
    await expect(rc)
      .to.emit(c, "Resolved")
      .withArgs(alice.address, g.nonce + 1n, Kind.FIRE, Actor.PLAYER, true, true, 1);
    const shots = rc!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e?.name === "Resolved");
    expect(shots[1]!.args.actor).to.eq(Actor.SANTA); // the turn passed: Santa replied in the same resolve
    expect(shots[1]!.args.targetIsSanta).to.eq(true); // (3,1): blind p < 0.5 -> self
    g = await c.getGame(alice.address);
    expect(g.santaBumps).to.be.gte(1n);
    expect(g.playerBumps).to.eq(0n);
    expect(g.remaining).to.eq(2n);
  });

  it("plain at santa passes turn without damage", async () => {
    await setPool(4, 2);
    await force(false);
    await (await c.connect(alice).fire([], true)).wait();
    const { receipt } = await resolvePending(c, alice.address);
    const shots = receipt!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e?.name === "Resolved");
    expect([shots[0]!.args.isRock, Number(shots[0]!.args.damage)]).to.deep.eq([false, 0]);
    expect([shots[1]!.args.actor, shots[1]!.args.targetIsSanta]).to.deep.eq([Actor.SANTA, false]); // (3,2) -> player
    expect((await c.getGame(alice.address)).santaBumps).to.eq(0n);
  });

  it("self plain grants extra turn", async () => {
    await setPool(4, 2);
    await force(false);
    await (await c.connect(alice).fire([], false)).wait();
    expect((await c.getGame(alice.address)).pendingAtSanta).to.eq(false);
    await resolvePending(c, alice.address);
    const g = await c.getGame(alice.address);
    expect(g.playerBumps).to.eq(0n);
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
    expect(g.remaining).to.eq(3n);
    expect(await c.getNextHandle(alice.address)).to.not.eq(ethers.ZeroHash); // next turn's snowball drawn
  });

  it("self rock adds own bump and passes turn", async () => {
    await setPool(4, 2);
    await force(true);
    await (await c.connect(alice).fire([], false)).wait();
    const { receipt } = await resolvePending(c, alice.address);
    const shots = receipt!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e?.name === "Resolved");
    expect([shots[0]!.args.targetIsSanta, shots[0]!.args.isRock, Number(shots[0]!.args.damage)]).to.deep.eq([
      false,
      true,
      1,
    ]);
    expect(shots[1]!.args.actor).to.eq(Actor.SANTA); // the turn passed to Santa
    expect((await c.getGame(alice.address)).playerBumps).to.be.gte(1n);
  });

  it("pool counts decrement by revealed value", async () => {
    await setPool(6, 3);
    await (await c.connect(alice).fire([], false)).wait();
    const { receipt } = await resolvePending(c, alice.address);
    // the player's shot and Santa's reply (if any) both leave the pool; no carrots here, so fired = original
    const shots = receipt!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e?.name === "Resolved");
    const g = await c.getGame(alice.address);
    expect(g.remaining).to.eq(BigInt(6 - shots.length));
    expect(g.remainingRocks).to.eq(BigInt(3 - shots.filter((e) => e!.args.isRock).length));
  });

  it("certain snowball is plaintext and resolves in the same tx", async () => {
    await setPool(3, 0);
    let g = await c.getGame(alice.address);
    expect(g.nextKnown).to.eq(true);
    expect(g.nextKnownIsRock).to.eq(false);
    expect(await c.getNextHandle(alice.address)).to.eq(ethers.ZeroHash);
    await expect(c.connect(alice).fire([], false))
      .to.emit(c, "Resolved")
      .withArgs(alice.address, g.nonce + 1n, Kind.FIRE, Actor.PLAYER, false, false, 0);
    g = await c.getGame(alice.address);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.remaining).to.eq(2n);
    expect((await c.getPendingHandles(alice.address)).length).to.eq(0);
  });

  it("last snowball reveal batch is the seed only and reload happens in resolve", async () => {
    await setPool(1, 1);
    await (await c.connect(alice).fire([], true)).wait();
    const handles = await c.getPendingHandles(alice.address);
    expect(handles.length).to.eq(1);
    const { res } = await resolvePending(c, alice.address);
    const seed = res.clearValues[handles[0] as `0x${string}`] as bigint;
    const d = deriveRoundTs(seed, 2);
    const g = await c.getGame(alice.address);
    expect(g.round).to.eq(2n);
    expect(g.santaBumps).to.eq(1n); // bumps persist
    expect(Number(g.remaining)).to.eq(d.n);
    expect(Number(g.remainingRocks)).to.eq(d.r);
    expect(g.playerItems.slice(0, 2).map(Number)).to.deep.eq(d.playerDeal);
    expect(g.turn).to.eq(Actor.PLAYER); // player starts every round
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
  });

  it("4th bump ends game OVER, no further actions", async () => {
    await setPool(4, 2, 0, 3);
    await force(true);
    await (await c.connect(alice).fire([], true)).wait();
    const handles = await c.getPendingHandles(alice.address);
    const { nonce } = await c.getGame(alice.address);
    const res = await fhevm.publicDecrypt([...handles]);
    await expect(c.resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof))
      .to.emit(c, "GameOver")
      .withArgs(alice.address, true);
    const g = await c.getGame(alice.address);
    expect(g.santaBumps).to.eq(4n);
    expect(g.phase).to.eq(Phase.OVER);
    await expect(c.connect(alice).fire([], true)).to.be.revertedWithCustomError(c, "WrongPhase");
    await expect(c.resolve(alice.address, g.nonce, "0x", "0x")).to.be.revertedWithCustomError(c, "NoPendingReveal");
  });

  it("known rock KO happens in the fire tx", async () => {
    await setPool(3, 3, 0, 3);
    await expect(c.connect(alice).fire([], true)).to.emit(c, "GameOver").withArgs(alice.address, true);
    expect((await c.getGame(alice.address)).phase).to.eq(Phase.OVER);
  });

  it("self rock at 3 bumps ends game with player KO", async () => {
    await setPool(4, 2, 3, 0);
    await force(true);
    await (await c.connect(alice).fire([], false)).wait();
    const handles = await c.getPendingHandles(alice.address);
    const { nonce } = await c.getGame(alice.address);
    const res = await fhevm.publicDecrypt([...handles]);
    await expect(c.resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof))
      .to.emit(c, "GameOver")
      .withArgs(alice.address, false);
    const g = await c.getGame(alice.address);
    expect(g.playerBumps).to.eq(4n);
    expect(g.phase).to.eq(Phase.OVER);
    expect(g.pendingKind).to.eq(Kind.NONE);
  });

  it("second resolve with stale nonce reverts StaleNonce", async () => {
    await setPool(4, 2);
    await force(false);
    await (await c.connect(alice).fire([], false)).wait();
    const handles = await c.getPendingHandles(alice.address);
    const { nonce } = await c.getGame(alice.address);
    const res = await fhevm.publicDecrypt([...handles]);
    await (await c.connect(bob).resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof)).wait();
    await expect(
      c.connect(alice).resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof),
    ).to.be.revertedWithCustomError(c, "StaleNonce");
  });

  it("fire while a reveal is pending reverts WrongPhase", async () => {
    await setPool(4, 2);
    await (await c.connect(alice).fire([], false)).wait();
    await expect(c.connect(alice).fire([], false)).to.be.revertedWithCustomError(c, "WrongPhase");
  });

  it("draw distribution: r=1,n=2 over 200 draws in mock is between 35% and 65% rock", async () => {
    let rocks = 0;
    for (let batch = 0; batch < 10; batch++) {
      await (await c.drawMany(1, 2, 20)).wait();
      const handles = [...(await c.getDrawn())];
      const res = await fhevm.publicDecrypt(handles);
      rocks += handles.filter((h) => res.clearValues[h as `0x${string}`] === true).length;
    }
    expect(rocks).to.be.gte(70).and.lte(130);
  });

  it("r==n always rock, r==0 never", async () => {
    await setPool(3, 3);
    let g = await c.getGame(alice.address);
    expect([g.nextKnown, g.nextKnownIsRock]).to.deep.eq([true, true]);
    await setPool(3, 0);
    g = await c.getGame(alice.address);
    expect([g.nextKnown, g.nextKnownIsRock]).to.deep.eq([true, false]);
    await setPool(3, 1);
    expect((await c.getGame(alice.address)).nextKnown).to.eq(false);
  });

  it("draw threshold is ceil(r*256/n)", async () => {
    expect(await c.drawThreshold(1, 2)).to.eq(128);
    expect(await c.drawThreshold(1, 3)).to.eq(86);
    expect(await c.drawThreshold(7, 8)).to.eq(224);
    expect(await c.drawThreshold(1, 8)).to.eq(32);
  });
});
