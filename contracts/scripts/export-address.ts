// Writes client/src/chain/address.json { "<network>": "0x..." } from the hardhat-deploy deployment.
// Usage: npx hardhat run scripts/export-address.ts --network sepolia
import fs from "node:fs";
import path from "node:path";
import hre from "hardhat";

async function main() {
  const { address } = await hre.deployments.get("WinterWishMe");
  const out = path.resolve(__dirname, "../../client/src/chain/address.json");
  const current = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
  current[hre.network.name] = address;
  fs.writeFileSync(out, JSON.stringify(current, null, 2) + "\n");
  console.log(`${hre.network.name}: ${address} -> ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
