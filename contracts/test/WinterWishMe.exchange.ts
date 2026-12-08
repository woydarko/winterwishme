import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import type { ContractTransactionReceipt } from "ethers";
import { ethers, fhevm } from "hardhat";

import type { WinterWishMeHarness } from "../types";
import { Actor, Item, Kind, Mode, Phase, deploy, resolvePending } from "./helpers";

type Slots = [number, number, number, number];
const NONE: Slots = [0, 0, 0, 0];
const { GOGGLES, COMPRESS, CARROT, HAIR_DRYER, MUSIC_BOX, MITTEN } = Item;

describe("WinterWishMe v2 exchange (player shot + Santa reply, one reveal)", function () {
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
  const ev = (rc: ContractTransactionReceipt | null, name: string) =>
    rc!.logs
      .map((l) => c.interface.parseLog(l))
      .filter((e) => e?.name === name)
      .map((e) => e!.args);
  async function table(n: number, r: number, santaItems: Slots, o: { pB?: number; sB?: number; next?: boolean } = {}) {
    await (await c.setState(alice.address, n, r, NONE, santaItems, o.pB ?? 0, o.sB ?? 0)).wait();
    if (o.next !== undefined) await (await c.forceNext(alice.address, o.next)).wait();
  }

  it("one exchange = exactly one PENDING_REVEAL when Santa replies once", async () => {
    // after the player's shot: rock -> (3,2) blind at player; snow -> (3,3) certain rock at player
    await table(4, 3, NONE, { next: false });
    const fireRc = await (await c.connect(alice).fire([], true)).wait();
    let g = await game();
    expect(g.pendingKind).to.eq(Kind.EXCHANGE);
    expect(g.pendingActor).to.eq(Actor.PLAYER);
    const handles = await c.getPendingHandles(alice.address);
    expect(handles.length).to.eq(2); // [playerShell, santaShell]
    expect(new Set(handles).size).to.eq(2);
    const { receipt } = await resolvePending(c, alice.address);
    const shots = ev(receipt, "Resolved");
    expect(shots.map((s) => [s.actor, s.targetIsSanta])).to.deep.eq([
      [Actor.PLAYER, true],
      [Actor.SANTA, false],
    ]);
    expect(shots[1].nonce).to.eq(shots[0].nonce + 1n);
    expect(ev(fireRc, "RevealPending").length + ev(receipt, "RevealPending").length).to.eq(1);
    g = await game();
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.remaining).to.eq(2n);
    expect(g.playerBumps).to.eq(1n); // snow branch: Santa's shell was certain rock
    expect(g.nextKnown || (await c.getNextHandle(alice.address)) !== ethers.ZeroHash).to.eq(true);
  });

  it("santa shell revealed in the batch drives Santa's reply (blind branch)", async () => {
    await table(4, 3, NONE, { next: true }); // rock -> (3,2): blind at player
    await (await c.connect(alice).fire([], true)).wait();
    const { res, handles, receipt } = await resolvePending(c, alice.address);
    const [rock1, rock2] = handles.map((h) => res.clearValues[h as `0x${string}`]);
    expect(rock1).to.eq(true);
    const [p, s] = ev(receipt, "Resolved");
    expect([p.isRock, s.isRock, s.targetIsSanta]).to.deep.eq([true, rock2, false]);
    const g = await game();
    expect(g.santaBumps).to.eq(1n);
    expect(g.playerBumps).to.eq(rock2 ? 1n : 0n);
    expect(g.remaining).to.eq(2n);
    expect(g.remainingRocks).to.eq(rock2 ? 1n : 2n);
  });

  it("self-shot snow: Santa does not act, player keeps the turn with a fresh shell", async () => {
    await table(4, 2, NONE, { next: false });
    await (await c.connect(alice).fire([], false)).wait();
    expect((await game()).pendingKind).to.eq(Kind.EXCHANGE); // rock branch would pass the turn
    const { receipt } = await resolvePending(c, alice.address);
    expect(ev(receipt, "Resolved").length).to.eq(1);
    const g = await game();
    expect(g.turn).to.eq(Actor.PLAYER);
    expect(g.phase).to.eq(Phase.AWAIT_PLAYER);
    expect(g.remaining).to.eq(3n);
    expect(g.remainingRocks).to.eq(2n); // the unused Santa sample never touched the pool
  });

  it("no reply possible (Santa asleep, or KO/keep) falls back to a plain FIRE reveal", async () => {
    await table(4, 2, [MUSIC_BOX, 0, 0, 0]);
    await (await c.setAsleep(alice.address, false, true)).wait();
    await (await c.connect(alice).fire([], true)).wait();
    expect((await game()).pendingKind).to.eq(Kind.FIRE);

    await table(4, 2, NONE, { pB: 3 }); // self: rock = KO, snow = keep turn
    await (await c.connect(alice).fire([], false)).wait();
    expect((await game()).pendingKind).to.eq(Kind.FIRE);
  });

  it("PEEK_CARROT reply: heal, lullaby, goggles, always rock at player, carrot iff flip, then asleep player skips", async () => {
    // snow -> (4,2): goggles + carrot. Santa at 1 bump heals, lullabies the player.
    await table(5, 2, [COMPRESS, MUSIC_BOX, GOGGLES, CARROT], { sB: 1, next: false });
    await (await c.connect(alice).fire([], true)).wait();
    const plan = await c.planReply(alice.address, false);
    expect([plan.acts, Number(plan.heals), plan.lullaby, plan.mode, plan.aimPublic, plan.atSanta]).to.deep.eq([
      true,
      1,
      true,
      Mode.PEEK_CARROT,
      true,
      false,
    ]);
    const handles = await c.getPendingHandles(alice.address);
    expect(handles.length).to.eq(3); // [playerShell, santaShell (always rock), flipEnc]
    const { res, receipt } = await resolvePending(c, alice.address);
    const [, rock2, flip] = handles.map((h) => res.clearValues[h as `0x${string}`]);
    expect(rock2).to.eq(true);
    const used = ev(receipt, "ItemUsed")
      .filter((a) => a.actor === Actor.SANTA)
      .map((a) => Number(a.item));
    expect(used.slice(0, 3)).to.deep.eq([COMPRESS, MUSIC_BOX, GOGGLES]);
    expect(used.includes(CARROT)).to.eq(flip as boolean);
    const g = await game();
    expect(g.santaBumps).to.eq(0n);
    expect(g.playerBumps).to.eq(1n);
    expect(g.remainingRocks).to.eq(flip ? 2n : 1n); // pool uses Santa's original (= !flip)
    // the player slept through the turn: Santa acts again through the v1 path
    expect(g.playerAsleep).to.eq(false);
    expect(g.turn).to.eq(Actor.SANTA);
    expect(g.pendingActor).to.eq(Actor.SANTA);
  });

  it("PEEK reply: aim = santa shell, conditional mitten iff rock", async () => {
    await table(5, 2, [GOGGLES, MITTEN, 0, 0], { next: false }); // snow -> (4,2) peek
    await (await c.connect(alice).fire([], true)).wait();
    const plan = await c.planReply(alice.address, false);
    expect([plan.mode, plan.aimPublic, plan.mitten, plan.mittenConditional]).to.deep.eq([
      Mode.PEEK,
      false,
      false,
      true,
    ]);
    const { res, handles, receipt } = await resolvePending(c, alice.address);
    const rock2 = res.clearValues[handles[1] as `0x${string}`] as boolean;
    const [, s] = ev(receipt, "Resolved");
    expect([s.isRock, s.targetIsSanta, Number(s.damage)]).to.deep.eq([rock2, !rock2, rock2 ? 2 : 0]);
    // mitten consumed by the reply iff rock (a later v1 extra turn may still use it, so look before Santa's shot)
    const logs = receipt!.logs.map((l) => c.interface.parseLog(l)!);
    const santaShot = logs.findIndex((e) => e.name === "Resolved" && e.args.actor === Actor.SANTA);
    const mittenUsed = logs.slice(0, santaShot).some((e) => e.name === "ItemUsed" && Number(e.args.item) === MITTEN);
    expect(mittenUsed).to.eq(rock2);
  });

  it("COIN reply at p == 0.5 reveals the coin as aux", async () => {
    await table(5, 2, NONE, { next: false }); // snow -> (4,2) coin
    await (await c.connect(alice).fire([], true)).wait();
    expect((await c.planReply(alice.address, false)).mode).to.eq(Mode.COIN);
    const { res, handles, receipt } = await resolvePending(c, alice.address);
    expect(handles.length).to.eq(3);
    const [, rock2, coin] = handles.map((h) => res.clearValues[h as `0x${string}`]);
    const [, s] = ev(receipt, "Resolved");
    expect([s.isRock, s.targetIsSanta]).to.deep.eq([rock2, !coin]);
  });

  it("Santa's reply on the last snowball carries the seed and reloads", async () => {
    await table(2, 1, NONE, { next: false }); // both branches leave (1, r') certain for Santa
    await (await c.connect(alice).fire([], true)).wait();
    const handles = await c.getPendingHandles(alice.address);
    expect(handles.length).to.eq(3); // [playerShell, santaShell, seed]
    const { receipt } = await resolvePending(c, alice.address);
    expect(ev(receipt, "Resolved").length).to.eq(2);
    expect(ev(receipt, "RoundLoaded").length).to.eq(1);
    const g = await game();
    expect(g.round).to.eq(2n);
    expect(g.turn).to.eq(Actor.PLAYER);
  });

  it("each branch's reply matches the v1 Santa procedure for the same public state", async () => {
    const cases: { n: number; r: number; items: Slots; pB?: number; sB?: number; pAsleep?: boolean }[] = [
      { n: 5, r: 2, items: NONE },
      { n: 5, r: 3, items: [MITTEN, 0, 0, 0] },
      { n: 6, r: 2, items: [MITTEN, COMPRESS, 0, 0], sB: 2 },
      { n: 5, r: 2, items: [GOGGLES, MITTEN, 0, 0] },
      { n: 5, r: 2, items: [GOGGLES, CARROT, MITTEN, MUSIC_BOX] },
      { n: 4, r: 3, items: [MUSIC_BOX, MITTEN, 0, 0], pAsleep: true },
      { n: 3, r: 1, items: [COMPRESS, COMPRESS, MITTEN, 0], sB: 1 },
      { n: 7, r: 3, items: [GOGGLES, 0, 0, 0], pB: 2 },
      { n: 6, r: 4, items: [MUSIC_BOX, CARROT, 0, 0] },
    ];
    for (const k of cases) {
      for (const rock of [true, false]) {
        const label = JSON.stringify({ ...k, rock });
        // v2: plan computed for the branch while the exchange is pending
        await table(k.n, k.r, k.items, { pB: k.pB, sB: k.sB });
        await (await c.setAsleep(alice.address, k.pAsleep ?? false, false)).wait();
        await (await c.connect(alice).fire([], true)).wait();
        const plan = await c.planReply(alice.address, rock);
        expect(plan.acts, label).to.eq(true);

        // v1: Santa's action-set from the same public state
        const sB = (k.sB ?? 0) + (rock ? 1 : 0);
        await (await c.setState(alice.address, k.n - 1, k.r - (rock ? 1 : 0), NONE, k.items, k.pB ?? 0, sB)).wait();
        await (await c.setAsleep(alice.address, k.pAsleep ?? false, false)).wait();
        const rc = await (await c.santaAct(alice.address)).wait();
        const logs = rc!.logs.map((l) => c.interface.parseLog(l)!).filter(Boolean);
        const firstShot = logs.findIndex((e) => e.name === "RevealPending" || e.name === "Resolved");
        const before = logs.slice(0, firstShot);
        const usedV1 = before.filter((e) => e.name === "ItemUsed").map((e) => Number(e.args.item));
        const shot = logs[firstShot];
        const v1 =
          shot.name === "RevealPending"
            ? { mode: shot.args.mode, aimPublic: shot.args.aimPublic, atSanta: shot.args.atSanta }
            : { mode: Mode.BLIND, aimPublic: true, atSanta: shot.args.targetIsSanta };
        expect(Number(plan.heals), label).to.eq(usedV1.filter((i) => i === COMPRESS).length);
        expect(plan.lullaby, label).to.eq(usedV1.includes(MUSIC_BOX));
        expect(plan.mitten, label).to.eq(usedV1.includes(MITTEN));
        expect(plan.mode, label).to.eq(v1.mode);
        expect(plan.aimPublic, label).to.eq(v1.aimPublic);
        if (plan.aimPublic) expect(plan.atSanta, label).to.eq(v1.atSanta);
        expect([MODE_PEEKS].flat().includes(Number(plan.mode)), label).to.eq(usedV1.includes(GOGGLES));
      }
    }
  });

  it("Santa never uses the Hair Dryer inside an exchange reply (documented v2 deviation)", async () => {
    await table(6, 3, [HAIR_DRYER, 0, 0, 0], { next: false }); // snow -> (5,3): p = 0.6, v1 would dry
    await (await c.connect(alice).fire([], true)).wait();
    const plan = await c.planReply(alice.address, false);
    expect([plan.mode, plan.atSanta]).to.deep.eq([Mode.BLIND, false]);
    const { receipt } = await resolvePending(c, alice.address);
    expect(ev(receipt, "ItemUsed").length).to.eq(0);
  });

  it("worst-case exchange fire stays under the HCU limits", async () => {
    const shapes: { n: number; r: number; items: Slots; next: boolean; name: string }[] = [
      { n: 5, r: 3, items: NONE, next: true, name: "coin | blind" },
      { n: 6, r: 3, items: [GOGGLES, CARROT, MITTEN, 0], next: true, name: "peek+carrot | peek+carrot" },
      { n: 5, r: 2, items: [GOGGLES, 0, 0, 0], next: false, name: "peek | peek" },
    ];
    let worst = { gas: 0n, hcu: 0, depth: 0 };
    for (const s of shapes) {
      await table(s.n, s.r, s.items, { next: s.next });
      const rc = await (await c.connect(alice).fire([], true)).wait();
      expect((await game()).pendingKind, s.name).to.eq(Kind.EXCHANGE);
      const h = fhevm.computeTransactionHCU(rc!);
      console.log(`      fire ${s.name}: gas=${rc!.gasUsed} HCU=${h.globalHCU} depth=${h.maxHCUDepth}`);
      expect(h.globalHCU).to.be.lt(20_000_000);
      expect(h.maxHCUDepth).to.be.lt(5_000_000);
      if (h.globalHCU > worst.hcu) worst = { gas: rc!.gasUsed, hcu: h.globalHCU, depth: h.maxHCUDepth };
      const { receipt } = await resolvePending(c, alice.address);
      console.log(`      resolve ${s.name}: gas=${receipt!.gasUsed}`);
    }
    console.log(`      worst exchange fire: gas=${worst.gas} HCU=${worst.hcu} depth=${worst.depth}`);
  });
});

const MODE_PEEKS = [Number(Mode.PEEK), Number(Mode.PEEK_CARROT)];
