import { expect } from "chai";
import fs from "node:fs";
import path from "node:path";
import { artifacts } from "hardhat";
import { type Abi, type AbiItem, formatAbiItem } from "abitype"; // viem dependency
import { parseAbi } from "viem";

// Lead-owned viem mirror of shared/IWinterWishMe.sol; read as text so its `viem` import needs no client install.
const CLIENT_ABI = path.resolve(__dirname, "../../client/src/chain/abi.ts");

function clientAbi(): Abi {
  const src = fs.readFileSync(CLIENT_ABI, "utf8");
  const body = src.slice(src.indexOf("parseAbi(["), src.indexOf("]);"));
  const sigs = [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  return parseAbi(sigs) as Abi;
}

const key = (i: AbiItem) => formatAbiItem(i as never);

describe("WinterWishMe ABI", function () {
  // formatAbiItem covers names, indexed flags, tuple components, outputs and mutability
  it("compiled ABI contains every signature of client/src/chain/abi.ts", async () => {
    const compiled = (await artifacts.readArtifact("WinterWishMe")).abi as Abi;
    const have = new Set(compiled.filter((i) => i.type !== "constructor").map(key));
    const want = clientAbi().map(key);
    expect(want.length).to.eq(23); // 8 functions, 9 events, 6 errors
    expect(want.filter((w) => !have.has(w))).to.deep.eq([]);
  });
});
