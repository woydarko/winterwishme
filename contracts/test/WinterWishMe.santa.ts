import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import type { ContractTransactionReceipt } from "ethers";
import { ethers, fhevm } from "hardhat";

import type { WinterWishMeHarness } from "../types";
import { Actor, Item, Kind, Mode, Phase, deploy, resolvePending } from "./helpers";

type Slots = [number, number, number, number];
const NONE: Slots = [0, 0, 0, 0];
const { GOGGLES, COMPRESS, CARROT, HAIR_DRYER, MUSIC_BOX, MITTEN } = Item;

describe("WinterWishMe Santa", function () {
  let c: WinterWishMeHarness;
  let alice: HardhatEthersSigner;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async () => {
    [, alice] = await ethers.getSigners();
    c = (await deploy("WinterWishMeHarness")) as unknown as WinterWishMeHarness;
  });

  const game = () => c.getGame(alice.address);
  const force = async (isRock: boolean) => (await c.forceNext(alice.address, isRock)).wait();
  function events(receipt: ContractTransactionReceipt | null, name: string) {
    return receipt!.logs
      .map((l) => c.interface.parseLog(l))
      .filter((e) => e?.name === name)
      .map((e) => e!.args);
  }
  /** Sets the table, optionally forces the chambered snowball, runs Santa's action-set. */
  async function santa(n: number, r: number, santaItems: Slots, opts: { sBumps?: number; next?: boolean } = {}) {
    await (await c.setState(alice.address, n, r, NONE, santaItems, 0, opts.sBumps ?? 0)).wait();
    if (opts.next !== undefined) await force(opts.next);
    return (await c.santaAct(alice.address)).wait();
  }

  it("heal when bumped (repeat while useful)", async () => {
    const rc = await santa(4, 1, [COMPRESS, COMPRESS, COMPRESS, 0], { sBumps: 2 });
    const g = await game();
    expect(g.santaBumps).to.eq(0n);
    expect(g.santaItems.map(Number)).to.deep.eq([0, 0, COMPRESS, 0]);
    expect(events(rc, "ItemUsed").map((a) => [a.actor, Number(a.item)])).to.deep.eq([
      [Actor.SANTA, COMPRESS],
      [Actor.SANTA, COMPRESS],
    ]);
  });

  it("music box when player awake", async () => {
    const rc = await santa(4, 1, [MUSIC_BOX, 0, 0, 0]);
    expect(events(rc, "Asleep").map((a) => a.actor)).to.deep.eq([Actor.PLAYER]);
    expect((await game()).playerAsleep).to.eq(true);
  });

  it("music box kept when player already asleep", async () => {
    await (await c.setState(alice.address, 4, 1, NONE, [MUSIC_BOX, 0, 0, 0], 0, 0)).wait();
    await (await c.setAsleep(alice.address, true, false)).wait();
    await (await c.santaAct(alice.address)).wait();
    expect((await game()).santaItems[0]).to.eq(BigInt(MUSIC_BOX));
  });

  it("p==1 aims player (+mitten)", async () => {
    const rc = await santa(3, 3, [MITTEN, 0, 0, 0]);
    // known rock: applied in the same tx
    expect(events(rc, "Resolved").map((a) => [a.actor, a.targetIsSanta, a.isRock, Number(a.damage)])[0]).to.deep.eq([
      Actor.SANTA,
      false,
      true,
      2,
    ]);
    const g = await game();
    expect(g.playerBumps).to.eq(2n);
    expect(g.santaItems[0]).to.eq(0n);
    expect(g.mittenArmed).to.eq(false);
    expect(g.turn).to.eq(Actor.PLAYER);
  });

  it("p==0 aims self", async () => {
    const rc = await santa(3, 0, NONE);
    const shots = events(rc, "Resolved");
    expect(shots.length).to.eq(2); // self plain, self plain (extra turns)
    expect(shots.every((a) => a.actor === Actor.SANTA && a.targetIsSanta && !a.isRock)).to.eq(true);
    const g = await game();
    // last snowball: waits for the seed, Santa still aiming at himself
    expect(g.phase).to.eq(Phase.PENDING_REVEAL);
    expect(g.pendingActor).to.eq(Actor.SANTA);
    expect(g.pendingAtSanta).to.eq(true);
    expect(g.remaining).to.eq(1n);
  });

  it("PEEK reveal layout [K] and aim = rock?player:self", async () => {
    const rc = await santa(4, 2, [GOGGLES, 0, 0, 0], { next: true });
    const k = await c.getNextHandle(alice.address);
    const [pending] = events(rc, "RevealPending");
    expect(pending.mode).to.eq(Mode.PEEK);
    expect(pending.aimPublic).to.eq(false);
    expect([...pending.handles]).to.deep.eq([k]);
    expect(events(rc, "GogglesUsed")[0].handle).to.eq(k);
    expect((await game()).santaItems[0]).to.eq(0n);
    await resolvePending(c, alice.address);
    expect((await game()).playerBumps).to.eq(1n);
  });

  it("PEEK plain: Santa shoots himself and gets another action-set in the next resolve", async () => {
    await santa(4, 1, [GOGGLES, 0, 0, 0], { next: false });
    const before = await game();
    const { receipt } = await resolvePending(c, alice.address);
    const [shot] = events(receipt, "Resolved");
    expect([shot.targetIsSanta, shot.isRock]).to.deep.eq([true, false]);
    const g = await game();
    expect(g.santaBumps).to.eq(0n);
    expect(g.turn).to.eq(Actor.SANTA);
    expect(g.phase).to.eq(Phase.PENDING_REVEAL);
    expect(g.pendingActor).to.eq(Actor.SANTA);
    expect(g.nonce).to.be.gt(before.nonce);
    expect(events(receipt, "RevealPending").length).to.eq(1); // new action-set opened
  });

  it("PEEK_CARROT reveal [next', flip], always rock, target player, carrot consumed iff flip", async () => {
    // plain chambered -> carrot flips it to rock, carrot consumed
    let rc = await santa(4, 2, [GOGGLES, CARROT, 0, 0], { next: false });
    let [pending] = events(rc, "RevealPending");
    expect(pending.mode).to.eq(Mode.PEEK_CARROT);
    expect(pending.aimPublic).to.eq(true);
    expect(pending.atSanta).to.eq(false);
    expect(pending.handles.length).to.eq(2);
    expect(pending.handles[0]).to.not.eq(pending.handles[1]);
    let { res, handles } = await resolvePending(c, alice.address);
    expect(handles.map((h) => res.clearValues[h as `0x${string}`])).to.deep.eq([true, true]);
    let g = await game();
    expect(g.playerBumps).to.eq(1n);
    expect(g.santaItems[1]).to.eq(0n);
    expect(g.remainingRocks).to.eq(2n); // original was plain

    // rock chambered -> no flip, carrot pocketed back
    rc = await santa(4, 2, [GOGGLES, CARROT, 0, 0], { next: true });
    [pending] = events(rc, "RevealPending");
    expect(pending.mode).to.eq(Mode.PEEK_CARROT);
    ({ res, handles } = await resolvePending(c, alice.address));
    expect(handles.map((h) => res.clearValues[h as `0x${string}`])).to.deep.eq([true, false]);
    g = await game();
    expect(g.playerBumps).to.eq(1n);
    expect(g.santaItems[1]).to.eq(BigInt(CARROT));
    expect(g.remainingRocks).to.eq(1n);
  });

  it("conditional mitten consumed iff rock", async () => {
    await santa(4, 2, [GOGGLES, MITTEN, 0, 0], { next: true });
    expect((await game()).mittenArmed).to.eq(false);
    await resolvePending(c, alice.address);
    let g = await game();
    expect(g.playerBumps).to.eq(2n);
    expect(g.santaItems[1]).to.eq(0n);

    // plain: self-shot, mitten kept (pool 4,1 -> 3,1: next action-set is blind self, no mitten)
    await santa(4, 1, [GOGGLES, MITTEN, 0, 0], { next: false });
    await resolvePending(c, alice.address);
    g = await game();
    expect(g.playerBumps).to.eq(0n);
    expect(g.santaItems[1]).to.eq(BigInt(MITTEN));
  });

  it("hair dryer branch when 0.4<=p<=0.6 and no goggles", async () => {
    const rc = await santa(5, 2, [HAIR_DRYER, 0, 0, 0]);
    const g = await game();
    expect(g.pendingKind).to.eq(Kind.EJECT);
    expect(g.pendingActor).to.eq(Actor.SANTA);
    expect(g.santaItems[0]).to.eq(0n);
    expect(events(rc, "ItemUsed")[0].item).to.eq(BigInt(HAIR_DRYER));
    // after the eject, Santa re-runs the procedure on the new state
    const { receipt } = await resolvePending(c, alice.address);
    expect(events(receipt, "Resolved")[0].kind).to.eq(Kind.EJECT);
    expect((await game()).pendingActor).to.eq(Actor.SANTA);
  });

  it("hair dryer kept outside the band", async () => {
    await santa(4, 1, [HAIR_DRYER, 0, 0, 0]);
    const g = await game();
    expect(g.pendingKind).to.eq(Kind.FIRE);
    expect(g.santaItems[0]).to.eq(BigInt(HAIR_DRYER));
  });

  it("blind p>0.5 player (+mitten), p<0.5 self", async () => {
    let rc = await santa(4, 3, [MITTEN, 0, 0, 0]);
    let [pending] = events(rc, "RevealPending");
    expect([pending.mode, pending.aimPublic, pending.atSanta]).to.deep.eq([Mode.BLIND, true, false]);
    expect((await game()).mittenArmed).to.eq(true);

    rc = await santa(4, 1, [MITTEN, 0, 0, 0]);
    [pending] = events(rc, "RevealPending");
    expect([pending.mode, pending.aimPublic, pending.atSanta]).to.deep.eq([Mode.BLIND, true, true]);
    expect((await game()).santaItems[0]).to.eq(BigInt(MITTEN));
  });

  it("COIN at p==0.5 reveals [next, coin]", async () => {
    const rc = await santa(4, 2, NONE);
    const [pending] = events(rc, "RevealPending");
    expect([pending.mode, pending.aimPublic]).to.deep.eq([Mode.COIN, false]);
    expect(pending.handles.length).to.eq(2);
    expect(pending.handles[0]).to.eq(await c.getNextHandle(alice.address));
    expect(pending.handles[1]).to.not.eq(pending.handles[0]);
    const { res, handles, receipt } = await resolvePending(c, alice.address);
    const [isRock, coin] = handles.map((h) => res.clearValues[h as `0x${string}`]);
    const [shot] = events(receipt, "Resolved");
    expect(shot.isRock).to.eq(isRock);
    expect(shot.targetIsSanta).to.eq(!coin); // coin true -> aim at the player
  });

  it("asleep Santa skips and clears sleep", async () => {
    await (await c.setState(alice.address, 4, 2, NONE, NONE, 0, 0)).wait();
    await (await c.setAsleep(alice.address, false, true)).wait();
    await force(true);
    await (await c.connect(alice).fire([], true)).wait();
    await resolvePending(c, alice.address);
    const g = await game();
    expect(g.santaAsleep).to.eq(false);
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
  });

  it("asleep player is skipped and Santa acts again", async () => {
    await santa(5, 3, [MUSIC_BOX, 0, 0, 0], { next: false }); // lullaby, blind at player
    expect((await game()).playerAsleep).to.eq(true);
    await resolvePending(c, alice.address);
    const g = await game();
    expect(g.playerAsleep).to.eq(false);
    expect(g.turn).to.eq(Actor.SANTA);
    expect(g.pendingActor).to.eq(Actor.SANTA);
  });

  it("santa resolve stays under HCU limit", async () => {
    // heaviest path: player's reveal resolves, then Santa peeks + carrots (or + not) and the next draw happens
    await (await c.setState(alice.address, 5, 2, NONE, [COMPRESS, MUSIC_BOX, GOGGLES, CARROT], 0, 1)).wait();
    await force(false);
    await (await c.connect(alice).fire([], true)).wait();
    const { receipt } = await resolvePending(c, alice.address);
    expect((await game()).santaMode).to.eq(Mode.PEEK_CARROT);
    expect(receipt!.gasUsed).to.be.lt(15_000_000n);
    const hcu = fhevm.computeTransactionHCU(receipt!);
    expect(hcu.globalHCU).to.be.lt(20_000_000);
    expect(hcu.maxHCUDepth).to.be.lt(5_000_000);
    console.log(
      `      resolve + Santa PEEK_CARROT gas=${receipt!.gasUsed} HCU=${hcu.globalHCU} depth=${hcu.maxHCUDepth}`,
    );
  });
});
