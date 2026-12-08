import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import type { ContractTransactionReceipt } from "ethers";
import { ethers, fhevm } from "hardhat";

import type { WinterWishMeHarness } from "../types";
import { Actor, Item, Kind, Phase, deploy, deriveRoundTs, resolvePending } from "./helpers";

type Slots = [number, number, number, number];
const NONE: Slots = [0, 0, 0, 0];
const { GOGGLES, COMPRESS, CARROT, HAIR_DRYER, MUSIC_BOX, MITTEN } = Item;

describe("WinterWishMe items", function () {
  let c: WinterWishMeHarness;
  let addr: string;
  let alice: HardhatEthersSigner;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async () => {
    [, alice] = await ethers.getSigners();
    c = (await deploy("WinterWishMeHarness")) as unknown as WinterWishMeHarness;
    addr = await c.getAddress();
  });

  async function setup(n: number, r: number, items: Slots, pBumps = 0, sBumps = 0, santaItems: Slots = NONE) {
    await (await c.setState(alice.address, n, r, items, santaItems, pBumps, sBumps)).wait();
  }
  const force = async (isRock: boolean) => (await c.forceNext(alice.address, isRock)).wait();
  const game = () => c.getGame(alice.address);
  const shots = (rc: ContractTransactionReceipt | null) =>
    rc!.logs
      .map((l) => c.interface.parseLog(l))
      .filter((e) => e?.name === "Resolved")
      .map((e) => e!.args);
  const peek = async () => fhevm.userDecryptEbool(await c.getNextHandle(alice.address), addr, alice);

  it("goggles lets player userDecrypt next, without goggles userDecrypt fails", async () => {
    await setup(4, 2, [GOGGLES, 0, 0, 0]);
    await force(true);
    await expect(peek()).to.be.rejected;
    const handle = await c.getNextHandle(alice.address);
    await expect(c.connect(alice).useGoggles([], 0))
      .to.emit(c, "GogglesUsed")
      .withArgs(alice.address, Actor.PLAYER, handle)
      .and.to.emit(c, "ItemUsed")
      .withArgs(alice.address, Actor.PLAYER, GOGGLES, 0);
    expect(await peek()).to.eq(true);
    const g = await game();
    expect(g.playerItems[0]).to.eq(0n);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER); // no reveal, still the player's turn
  });

  it("goggles on a known snowball reverts ItemNotUsable", async () => {
    await setup(3, 3, [GOGGLES, 0, 0, 0]);
    await expect(c.connect(alice).useGoggles([], 0)).to.be.revertedWithCustomError(c, "ItemNotUsable");
  });

  it("compress removes bump, at 0 is consumed with no effect", async () => {
    await setup(4, 2, [COMPRESS, COMPRESS, 0, 0], 1);
    await force(false);
    await (await c.connect(alice).fire([0, 1], false)).wait();
    const g = await game();
    expect(g.playerBumps).to.eq(0n);
    expect(g.playerItems.slice(0, 2)).to.deep.eq([0n, 0n]);
  });

  it("carrot flips next (peek then carrot: fire reveals flipped)", async () => {
    await setup(4, 2, [GOGGLES, CARROT, 0, 0]);
    await force(true);
    await (await c.connect(alice).useGoggles([], 0)).wait();
    expect(await peek()).to.eq(true);
    await (await c.connect(alice).fire([1], true)).wait();
    expect((await game()).flippedPublic).to.eq(true);
    const { handles, res, receipt } = await resolvePending(c, alice.address);
    expect(res.clearValues[handles[0] as `0x${string}`]).to.eq(false);
    expect(shots(receipt)[0].damage).to.eq(0n); // the player's flipped shot was snow
  });

  it("pool accounting uses original after carrot", async () => {
    await setup(4, 2, [CARROT, 0, 0, 0]);
    await force(true);
    await (await c.connect(alice).fire([0], false)).wait();
    await resolvePending(c, alice.address);
    const g = await game();
    expect(g.remaining).to.eq(3n);
    expect(g.remainingRocks).to.eq(1n); // original rock left the pool
    expect(g.playerBumps).to.eq(0n); // fired as plain
    expect(g.turn).to.eq(Actor.PLAYER); // self plain
  });

  it("carrot on a known snowball flips the plaintext", async () => {
    await setup(3, 3, [CARROT, 0, 0, 0]);
    await (await c.connect(alice).fire([0], false)).wait(); // known: applied in this tx
    const g = await game();
    expect(g.playerBumps).to.eq(0n);
    expect(g.remainingRocks).to.eq(2n);
    expect(g.turn).to.eq(Actor.PLAYER);
  });

  it("music box makes santa skip next turn; cannot use if santa asleep (ItemNotUsable)", async () => {
    await setup(4, 2, [MUSIC_BOX, MUSIC_BOX, 0, 0]);
    await force(false);
    await expect(c.connect(alice).fire([0], true))
      .to.emit(c, "Asleep")
      .withArgs(alice.address, Actor.SANTA);
    expect((await game()).santaAsleep).to.eq(true);
    await resolvePending(c, alice.address);
    let g = await game();
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
    expect(g.santaAsleep).to.eq(false); // woke at the skipped turn

    await (await c.setAsleep(alice.address, false, true)).wait();
    await expect(c.connect(alice).fire([1], true)).to.be.revertedWithCustomError(c, "ItemNotUsable");
    g = await game();
    expect(g.playerItems[1]).to.eq(BigInt(MUSIC_BOX));
  });

  it("mitten doubles rock damage, wasted on plain", async () => {
    await setup(4, 2, [MITTEN, MITTEN, 0, 0]);
    await force(true);
    await (await c.connect(alice).fire([0], true)).wait();
    expect((await game()).mittenArmed).to.eq(true);
    const { receipt } = await resolvePending(c, alice.address);
    const [shot] = receipt!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e?.name === "Resolved");
    expect(shot!.args.actor).to.eq(Actor.PLAYER);
    expect(shot!.args.damage).to.eq(2n);
    let g = await game();
    expect(g.santaBumps).to.be.gte(2n); // Santa's reply (blind self at (3,1)) may add his own bump
    expect(g.mittenArmed).to.eq(false);

    await setup(4, 2, [MITTEN, 0, 0, 0]);
    await force(false);
    await (await c.connect(alice).fire([0], true)).wait();
    await resolvePending(c, alice.address);
    g = await game();
    expect(g.santaBumps).to.eq(0n);
    expect(g.playerItems[0]).to.eq(0n);
    expect(g.mittenArmed).to.eq(false);
  });

  it("second mitten while armed reverts ItemNotUsable", async () => {
    await setup(4, 2, [MITTEN, MITTEN, 0, 0]);
    await expect(c.connect(alice).fire([0, 1], true)).to.be.revertedWithCustomError(c, "ItemNotUsable");
  });

  it("mitten survives eject and is consumed by next fire", async () => {
    await setup(4, 2, [MITTEN, HAIR_DRYER, 0, 0]);
    await (await c.connect(alice).useHairDryer([0], 1)).wait();
    let g = await game();
    expect(g.pendingKind).to.eq(Kind.EJECT);
    expect(g.mittenArmed).to.eq(true);
    await resolvePending(c, alice.address);
    g = await game();
    expect(g.mittenArmed).to.eq(true);
    expect(g.turn).to.eq(Actor.PLAYER);
    await force(true);
    await (await c.connect(alice).fire([], true)).wait();
    const { receipt } = await resolvePending(c, alice.address);
    const [mine, santas] = shots(receipt);
    expect([mine.actor, mine.damage]).to.deep.eq([Actor.PLAYER, 2n]);
    if (santas) expect(santas.damage).to.be.lte(1n); // no leftover arm into Santa's reply
    expect((await game()).mittenArmed).to.eq(false);
  });

  it("hair dryer ejects next, reveals, turn stays with player, counts update", async () => {
    await setup(4, 2, [HAIR_DRYER, 0, 0, 0]);
    await force(true);
    await (await c.connect(alice).useHairDryer([], 0)).wait();
    const handles = await c.getPendingHandles(alice.address);
    const { nonce } = await game();
    const res = await fhevm.publicDecrypt([...handles]);
    await expect(c.resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof))
      .to.emit(c, "Resolved")
      .withArgs(alice.address, nonce + 1n, Kind.EJECT, Actor.PLAYER, false, true, 0);
    const g = await game();
    expect(g.remaining).to.eq(3n);
    expect(g.remainingRocks).to.eq(1n);
    expect(g.playerBumps).to.eq(0n);
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
  });

  it("hair dryer on last snowball reloads", async () => {
    await setup(1, 0, [HAIR_DRYER, 0, 0, 0]);
    await (await c.connect(alice).useHairDryer([], 0)).wait();
    const handles = await c.getPendingHandles(alice.address);
    expect(handles.length).to.eq(1); // [seed]
    const { res } = await resolvePending(c, alice.address);
    const d = deriveRoundTs(res.clearValues[handles[0] as `0x${string}`] as bigint, 2);
    const g = await game();
    expect(g.round).to.eq(2n);
    expect(Number(g.remaining)).to.eq(d.n);
    expect(g.turn).to.eq(Actor.PLAYER);
  });

  it("queued slots apply in order before goggles/dryer/fire", async () => {
    await setup(4, 2, [COMPRESS, MITTEN, CARROT, GOGGLES], 1);
    await force(true);
    const receipt = await (await c.connect(alice).useGoggles([0, 1, 2], 3)).wait();
    const used = receipt!.logs
      .map((l) => c.interface.parseLog(l))
      .filter((e) => e?.name === "ItemUsed")
      .map((e) => [Number(e!.args.item), Number(e!.args.slot)]);
    expect(used).to.deep.eq([
      [COMPRESS, 0],
      [MITTEN, 1],
      [CARROT, 2],
      [GOGGLES, 3],
    ]);
    const g = await game();
    expect(g.playerBumps).to.eq(0n);
    expect(g.mittenArmed).to.eq(true);
    expect(g.flippedPublic).to.eq(true);
    expect(await peek()).to.eq(false); // goggles saw the post-carrot value
  });

  it("self rock with mitten at 3 bumps ends game", async () => {
    await setup(4, 2, [MITTEN, 0, 0, 0], 3);
    await force(true);
    await (await c.connect(alice).fire([0], false)).wait();
    const handles = await c.getPendingHandles(alice.address);
    const { nonce } = await game();
    const res = await fhevm.publicDecrypt([...handles]);
    await expect(c.resolve(alice.address, nonce, res.abiEncodedClearValues, res.decryptionProof))
      .to.emit(c, "GameOver")
      .withArgs(alice.address, false);
    const g = await game();
    expect(g.playerBumps).to.eq(4n); // clamped
    expect(g.phase).to.eq(Phase.OVER);
    expect(g.pendingKind).to.eq(Kind.NONE); // no Santa turn executed
    expect((await c.getPendingHandles(alice.address)).length).to.eq(0);
  });

  it("using a slot that is empty reverts BadSlot", async () => {
    await setup(4, 2, [COMPRESS, 0, 0, 0]);
    await expect(c.connect(alice).fire([1], true)).to.be.revertedWithCustomError(c, "BadSlot");
    await expect(c.connect(alice).fire([4], true)).to.be.revertedWithCustomError(c, "BadSlot");
    await expect(c.connect(alice).fire([0, 0], true)).to.be.revertedWithCustomError(c, "BadSlot");
    await expect(c.connect(alice).useGoggles([], 1)).to.be.revertedWithCustomError(c, "BadSlot");
  });

  it("goggles or dryer in the queue, or the wrong item in the action slot, reverts ItemNotUsable", async () => {
    await setup(4, 2, [GOGGLES, HAIR_DRYER, COMPRESS, 0]);
    await expect(c.connect(alice).fire([0], true)).to.be.revertedWithCustomError(c, "ItemNotUsable");
    await expect(c.connect(alice).fire([1], true)).to.be.revertedWithCustomError(c, "ItemNotUsable");
    await expect(c.connect(alice).useGoggles([], 2)).to.be.revertedWithCustomError(c, "ItemNotUsable");
    await expect(c.connect(alice).useHairDryer([], 0)).to.be.revertedWithCustomError(c, "ItemNotUsable");
  });
});
