import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

const PHASE = ["IDLE", "AWAIT_PLAYER", "PENDING_REVEAL", "OVER"];
const KIND = ["NONE", "SETUP", "FIRE", "EJECT"];

function pct(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : NaN;
}

/**
 * Plays a full match with the first signer as the player: start -> loop (decrypt -> resolve | fire) -> OVER.
 * Player policy: fire at Santa when p(rock) >= 0.5, else at itself. Logs tx inclusion and public-decrypt latency.
 */
task("task:play-match", "Plays a full Winter Wish Me match and logs latency")
  .addOptionalParam("address", "WinterWishMe address (defaults to the hardhat-deploy deployment)")
  .addOptionalParam("maxsteps", "Safety cap on actions", "200")
  .setAction(async function (args: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;
    await fhevm.initializeCLIApi();
    const address = args.address ?? (await deployments.get("WinterWishMe")).address;
    const [player] = await ethers.getSigners();
    const c = await ethers.getContractAt("WinterWishMe", address);
    const txMs: number[] = [];
    const decMs: number[] = [];

    const send = async (label: string, p: Promise<{ wait: () => Promise<unknown> }>) => {
      const t0 = Date.now();
      await (await p).wait();
      const dt = Date.now() - t0;
      txMs.push(dt);
      console.log(`  tx ${label.padEnd(24)} ${dt} ms`);
    };

    console.log(`WinterWishMe ${address}, player ${player.address}`);
    const t0 = Date.now();
    await send("startGame", c.connect(player).startGame());
    for (let step = 0; step < Number(args.maxsteps); step++) {
      const g = await c.getGame(player.address);
      const phase = PHASE[Number(g.phase)];
      if (phase === "OVER") {
        console.log(`OVER: player ${g.playerBumps} bumps, santa ${g.santaBumps} bumps, round ${g.round}`);
        console.log(`playerWon=${g.santaBumps === 4n}  total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
        console.log(`tx inclusion   p50 ${pct(txMs, 50)} ms  p90 ${pct(txMs, 90)} ms  (n=${txMs.length})`);
        console.log(`public decrypt p50 ${pct(decMs, 50)} ms  p90 ${pct(decMs, 90)} ms  (n=${decMs.length})`);
        return;
      }
      if (phase === "PENDING_REVEAL") {
        const handles = await c.getPendingHandles(player.address);
        const d0 = Date.now();
        const res = await fhevm.publicDecrypt([...handles]);
        decMs.push(Date.now() - d0);
        console.log(`  decrypt ${KIND[Number(g.pendingKind)]} by ${g.pendingActor === 0n ? "player" : "santa"} ${Date.now() - d0} ms`);
        await send("resolve", c.connect(player).resolve(player.address, g.nonce, res.abiEncodedClearValues, res.decryptionProof));
      } else {
        const atSanta = 2n * g.remainingRocks >= g.remaining;
        await send(`fire ${atSanta ? "santa" : "self"} (${g.remainingRocks}/${g.remaining})`, c.connect(player).fire([], atSanta));
      }
    }
    throw new Error("maxsteps reached before OVER");
  });
