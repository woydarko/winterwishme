import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import type { ContractTransactionReceipt, ContractTransactionResponse, Result } from "ethers";
import { ethers, fhevm } from "hardhat";

import type { WinterWishMe, WinterWishMeHarness } from "../types";
import { Item, Phase, deploy, resolvePending } from "./helpers";

type View = Awaited<ReturnType<WinterWishMe["getGame"]>>;
type Slots = [number, number, number, number];

/** Deterministic PRNG so a failing match can be replayed (FHE randomness still varies). */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LEGAL: Record<string, bigint[]> = {
  [Phase.IDLE.toString()]: [Phase.PENDING_REVEAL],
  [Phase.AWAIT_PLAYER.toString()]: [Phase.AWAIT_PLAYER, Phase.PENDING_REVEAL, Phase.OVER],
  [Phase.PENDING_REVEAL.toString()]: [Phase.AWAIT_PLAYER, Phase.PENDING_REVEAL, Phase.OVER],
  [Phase.OVER.toString()]: [],
};

describe("WinterWishMe full matches", function () {
  let alice: HardhatEthersSigner;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async () => {
    [, alice] = await ethers.getSigners();
  });

  it("20 random matches reach OVER with invariants after every step", async function () {
    this.timeout(600_000);
    const c = (await deploy()) as unknown as WinterWishMe;
    const rand = mulberry32(20261207);
    const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    const parse = (rc: ContractTransactionReceipt | null) =>
      rc!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e !== null);

    async function check(prev: View, label: string, rc: ContractTransactionReceipt | null, isResolve: boolean) {
      const g = await c.getGame(alice.address);
      const at = `${label}: ${JSON.stringify((g as unknown as Result).toObject(), (_k, v) => (typeof v === "bigint" ? Number(v) : v))}`;
      expect(g.playerBumps, at).to.be.lte(4n);
      expect(g.santaBumps, at).to.be.lte(4n);
      expect(g.remainingRocks, at).to.be.lte(g.remaining);
      for (const it of [...g.playerItems, ...g.santaItems]) expect(Number(it), at).to.be.within(0, 6);
      expect(g.phase === Phase.OVER, at).to.eq(g.playerBumps === 4n || g.santaBumps === 4n);
      if (label !== "startGame") expect(LEGAL[prev.phase.toString()], at).to.include(g.phase);
      if (g.phase === Phase.AWAIT_PLAYER) {
        expect(g.turn, at).to.eq(0n);
        expect(g.remaining, at).to.be.gt(0n);
        const certain = g.remainingRocks === 0n || g.remainingRocks === g.remaining;
        expect(g.nextKnown, at).to.eq(certain);
        if (!certain) expect(await c.getNextHandle(alice.address), at).to.not.eq(ethers.ZeroHash);
      }
      if (g.phase === Phase.PENDING_REVEAL) {
        expect((await c.getPendingHandles(alice.address)).length, at).to.be.gte(1);
      }
      // nonce strictly increases on every applied outcome, and only then
      const resolved = parse(rc).filter((e) => e.name === "Resolved");
      let last = prev.nonce;
      for (const e of resolved) {
        expect(e.args.nonce, at).to.be.gt(last);
        last = e.args.nonce;
      }
      if (label === "startGame") expect(g.nonce, at).to.eq(prev.nonce + 1n);
      else if (isResolve || resolved.length > 0)
        expect(g.nonce, at).to.eq(isResolve && !resolved.length ? prev.nonce + 1n : last);
      else expect(g.nonce, at).to.eq(prev.nonce);
      return { g, gameOvers: parse(rc).filter((e) => e.name === "GameOver").length };
    }

    const step = async (prev: View, label: string, tx: Promise<ContractTransactionResponse>, isResolve = false) =>
      check(prev, label, await (await tx).wait(), isResolve);

    let rounds = 0;
    for (let match = 0; match < 20; match++) {
      let g = await c.getGame(alice.address);
      let gameOvers = 0;
      let r = await step(g, "startGame", c.connect(alice).startGame());
      expect(r.gameOvers, "startGame from IDLE/OVER is not a forfeit").to.eq(0);
      g = r.g;
      for (let i = 0; g.phase !== Phase.OVER; i++) {
        expect(i, `match ${match} stuck`).to.be.lt(400);
        if (g.phase === Phase.PENDING_REVEAL) {
          const prev = g;
          const { receipt } = await resolvePending(c, alice.address);
          r = await check(prev, "resolve", receipt, true);
        } else {
          const items = g.playerItems.map(Number);
          const queued: number[] = [];
          let mitten = g.mittenArmed;
          let lullaby = g.santaAsleep;
          items.forEach((it, s) => {
            if (rand() > 0.4) return;
            if (it === Item.COMPRESS || it === Item.CARROT) queued.push(s);
            if (it === Item.MITTEN && !mitten) {
              mitten = true;
              queued.push(s);
            }
            if (it === Item.MUSIC_BOX && !lullaby) {
              lullaby = true;
              queued.push(s);
            }
          });
          const goggles = items.findIndex((it, s) => it === Item.GOGGLES && !queued.includes(s));
          const dryer = items.findIndex((it, s) => it === Item.HAIR_DRYER && !queued.includes(s));
          const roll = rand();
          if (goggles >= 0 && !g.nextKnown && roll < 0.25) {
            r = await step(g, "useGoggles", c.connect(alice).useGoggles(queued, goggles));
          } else if (dryer >= 0 && roll < 0.5) {
            r = await step(g, "useHairDryer", c.connect(alice).useHairDryer(queued, dryer));
          } else {
            r = await step(g, "fire", c.connect(alice).fire(queued, pick([true, false])));
          }
        }
        gameOvers += r.gameOvers;
        g = r.g;
      }
      expect(gameOvers, `match ${match}: exactly one GameOver`).to.eq(1);
      rounds += Number(g.round);
    }
    console.log(`      20 matches, ${rounds} rounds total`);
  });
});

describe("WinterWishMe worst-case gas (client explicit gas limits)", function () {
  let c: WinterWishMeHarness;
  let alice: HardhatEthersSigner;
  const NONE: Slots = [0, 0, 0, 0];
  const { COMPRESS, CARROT, MITTEN, MUSIC_BOX, HAIR_DRYER } = Item;

  before(function () {
    if (!fhevm.isMock) this.skip();
  });

  beforeEach(async () => {
    [, alice] = await ethers.getSigners();
    c = (await deploy("WinterWishMeHarness")) as unknown as WinterWishMeHarness;
  });

  const santaItems: Slots = [COMPRESS, COMPRESS, MUSIC_BOX, MITTEN];

  it("fire: known shot + Santa's 6-shot self-plain chain in the same tx", async () => {
    await (await c.setState(alice.address, 8, 0, [COMPRESS, MITTEN, 0, 0], santaItems, 1, 2)).wait();
    const rc = await (await c.connect(alice).fire([0, 1], true)).wait(); // known plain: turn passes to Santa
    const shots = rc!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e?.name === "Resolved").length;
    console.log(`      fire worst case: gas=${rc!.gasUsed} (${shots} shots applied in-tx)`);
    expect(shots).to.be.gte(6);
    expect(rc!.gasUsed).to.be.lt(1_500_000n);
  });

  it("resolve: encrypted reveal, then Santa's known chain and the seed draw", async () => {
    await (await c.setState(alice.address, 8, 1, NONE, santaItems, 0, 2)).wait();
    await (await c.forceNext(alice.address, true)).wait();
    await (await c.connect(alice).fire([], true)).wait();
    const { receipt } = await resolvePending(c, alice.address);
    const shots = receipt!.logs.map((l) => c.interface.parseLog(l)).filter((e) => e?.name === "Resolved").length;
    console.log(`      resolve worst case: gas=${receipt!.gasUsed} (${shots} shots applied in-tx)`);
    expect(shots).to.be.gte(7);
    expect(receipt!.gasUsed).to.be.lt(1_500_000n);
  });

  it("useHairDryer: four queued items then an encrypted eject", async () => {
    await (await c.setState(alice.address, 8, 4, [COMPRESS, CARROT, MITTEN, HAIR_DRYER], NONE, 1, 0)).wait();
    const rc = await (await c.connect(alice).useHairDryer([0, 1, 2], 3)).wait();
    console.log(`      useHairDryer worst case: gas=${rc!.gasUsed}`);
    expect(rc!.gasUsed).to.be.lt(1_500_000n);
  });
});
