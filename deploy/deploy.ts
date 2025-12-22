import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy, log } = hre.deployments;

  const rewardDeployment = await deploy("ConfidentialReward", {
    from: deployer,
    log: true,
    args: [deployer],
  });

  const stakingDeployment = await deploy("ApexStake", {
    from: deployer,
    log: true,
    args: [rewardDeployment.address],
  });

  if (rewardDeployment.newlyDeployed) {
    const reward = await hre.ethers.getContractAt("ConfidentialReward", rewardDeployment.address);
    const currentOwner = await reward.owner();
    if (currentOwner.toLowerCase() === deployer.toLowerCase()) {
      const ownershipTx = await reward.transferOwnership(stakingDeployment.address);
      await ownershipTx.wait();
      log(`Transferred cReward ownership to ApexStake: ${stakingDeployment.address}`);
    }
  }

  log(`ConfidentialReward contract: ${rewardDeployment.address}`);
  log(`ApexStake contract: ${stakingDeployment.address}`);
};
export default func;
func.id = "deploy_apex_stake";
func.tags = ["ApexStake"];
