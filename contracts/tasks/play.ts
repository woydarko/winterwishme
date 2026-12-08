import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

const PHASE = ["IDLE", "AWAIT_PLAYER", "PENDING_REVEAL", "OVER"];
const KIND = ["NONE", "SETUP", "FIRE", "EJECT", "EXCHANGE"];

function pct(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : NaN;
}
const line = (name: string, xs: number[]) =>
  console.log(`${name.padEnd(38)} p50 ${pct(xs, 50)} ms  p90 ${pct(xs, 90)} ms  (n=${xs.length})`);

/**
 * Plays a full match with the first signer as the player: start -> loop (decrypt -> resolve | fire) -> OVER.
 * Player policy: fire at Santa when p(rock) >= 0.5, else at itself.
 * v2 latency: an exchange wait = the player's action tx inclusion + one public decrypt (the reveal batch carries
 * the player's shot and Santa's reply). The resolve tx is not part of the wait (the client sends it in the
 * background). Santa's extra turns (v1 cycle: resolve tx + decrypt) are reported separately.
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
    const exchangeWait: number[] = [];
    const extraWait: number[] = [];
    const kinds: Record<string, number> = {};

    const send = async (label: string, p: Promise<{ wait: () => Promise<unknown> }>) => {
      const t0 = Date.now();
      await (await p).wait();
      const dt = Date.now() - t0;
      txMs.push(dt);
      console.log(`  tx ${label.padEnd(26)} ${dt} ms`);
      return dt;
    };

    console.log(`WinterWishMe ${address}, player ${player.address}`);
    const t0 = Date.now();
    let lastTx = await send("startGame", c.connect(player).startGame());
    let afterPlayerAction = true;
    for (let step = 0; step < Number(args.maxsteps); step++) {
      const g = await c.getGame(player.address);
      const phase = PHASE[Number(g.phase)];
      if (phase === "OVER") {
        console.log(`OVER: player ${g.playerBumps} bumps, santa ${g.santaBumps} bumps, round ${g.round}`);
        console.log(`playerWon=${g.santaBumps === 4n}  total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
        console.log(`reveal kinds ${JSON.stringify(kinds)}`);
        line("tx inclusion", txMs);
        line("public decrypt", decMs);
        line("exchange wait (action tx + decrypt)", exchangeWait);
        line("extra Santa cycle (resolve + decrypt)", extraWait);
        return;
      }
      if (phase === "PENDING_REVEAL") {
        const kind = KIND[Number(g.pendingKind)];
        kinds[kind] = (kinds[kind] ?? 0) + 1;
        const handles = await c.getPendingHandles(player.address);
        const d0 = Date.now();
        const res = await fhevm.publicDecrypt([...handles]);
        const d = Date.now() - d0;
        decMs.push(d);
        (afterPlayerAction ? exchangeWait : extraWait).push(lastTx + d);
        const who = g.pendingActor === 0n ? "player" : "santa";
        console.log(`  decrypt ${kind} by ${who} (${handles.length} handles) ${d} ms`);
        lastTx = await send(
          "resolve",
          c.connect(player).resolve(player.address, g.nonce, res.abiEncodedClearValues, res.decryptionProof),
        );
        afterPlayerAction = false;
      } else {
        const atSanta = 2n * g.remainingRocks >= g.remaining;
        lastTx = await send(
          `fire ${atSanta ? "santa" : "self"} (${g.remainingRocks}/${g.remaining})`,
          c.connect(player).fire([], atSanta),
        );
        afterPlayerAction = true;
      }
    }
    throw new Error("maxsteps reached before OVER");
  });
