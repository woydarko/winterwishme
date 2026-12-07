import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const deployed = await hre.deployments.deploy("WinterWishMe", { from: deployer, log: true });
  console.log(`WinterWishMe contract: ${deployed.address}`);
};
export default func;
func.id = "deploy_winterwishme"; // prevents re-execution
func.tags = ["WinterWishMe"];
