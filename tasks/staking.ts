import { task } from "hardhat/config";
import type { TaskArguments } from "hardhat/types";

task("task:staking-addresses", "Prints the ApexStake and ConfidentialReward addresses").setAction(
  async function (_taskArguments: TaskArguments, hre) {
    const apexStake = await hre.deployments.get("ApexStake");
    const reward = await hre.deployments.get("ConfidentialReward");
    console.log(`ApexStake: ${apexStake.address}`);
    console.log(`ConfidentialReward: ${reward.address}`);
  },
);

task("task:stake", "Stake ETH into ApexStake")
  .addParam("eth", "Amount of ETH to stake, e.g. 0.5")
  .addOptionalParam("address", "Optionally specify the ApexStake contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments } = hre;
    const stakeDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("ApexStake");

    const signer = (await ethers.getSigners())[0];
    const stakeContract = await ethers.getContractAt("ApexStake", stakeDeployment.address);

    const value = ethers.parseEther(taskArguments.eth);
    const tx = await stakeContract.connect(signer).stake({ value });
    console.log(`Staking ${taskArguments.eth} ETH... tx:${tx.hash}`);
    await tx.wait();
    console.log("Stake completed");
  });

task("task:claim-rewards", "Claim cReward accrued rewards")
  .addOptionalParam("address", "Optionally specify the ApexStake contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments } = hre;
    const stakeDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("ApexStake");

    const signer = (await ethers.getSigners())[0];
    const stakeContract = await ethers.getContractAt("ApexStake", stakeDeployment.address);

    const tx = await stakeContract.connect(signer).claimRewards();
    console.log(`Claiming rewards... tx:${tx.hash}`);
    await tx.wait();
    console.log("Rewards claimed");
  });

task("task:preview-rewards", "Preview pending rewards in cReward")
  .addOptionalParam("address", "Optionally specify the ApexStake contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments } = hre;
    const stakeDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("ApexStake");

    const signer = (await ethers.getSigners())[0];
    const stakeContract = await ethers.getContractAt("ApexStake", stakeDeployment.address);
    const pending = await stakeContract.pendingRewards(signer.address);
    console.log(`Pending rewards: ${ethers.formatUnits(pending, 6)} cReward`);
  });

task("task:decrypt-stake", "Requests decryption and prints your staked ETH")
  .addOptionalParam("address", "Optionally specify the ApexStake contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const stakeDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("ApexStake");

    const signer = (await ethers.getSigners())[0];
    const stakeContract = await ethers.getContractAt("ApexStake", stakeDeployment.address);

    const requestTx = await stakeContract.connect(signer).requestStakeDecryption();
    await requestTx.wait();

    const encrypted = await stakeContract.getEncryptedStake(signer.address);
    const handleHex = ethers.hexlify(encrypted);

    const publicDecryption = await fhevm.publicDecrypt([handleHex]);
    const clearAmount = publicDecryption.clearValues[handleHex] as bigint;

    console.log(`Encrypted stake: ${encrypted}`);
    console.log(`Decrypted stake: ${ethers.formatEther(clearAmount)} ETH`);
  });

task("task:finalize-withdraw", "Decrypt stake and withdraw a specific amount of ETH")
  .addParam("eth", "Amount of ETH to withdraw, e.g. 0.1")
  .addOptionalParam("address", "Optionally specify the ApexStake contract address")
  .setAction(async function (taskArguments: TaskArguments, hre) {
    const { ethers, deployments, fhevm } = hre;

    await fhevm.initializeCLIApi();

    const stakeDeployment = taskArguments.address
      ? { address: taskArguments.address }
      : await deployments.get("ApexStake");

    const signer = (await ethers.getSigners())[0];
    const stakeContract = await ethers.getContractAt("ApexStake", stakeDeployment.address);

    console.log("Requesting decryption...");
    const requestTx = await stakeContract.connect(signer).requestStakeDecryption();
    await requestTx.wait();

    const encrypted = await stakeContract.getEncryptedStake(signer.address);
    const handleHex = ethers.hexlify(encrypted);

    const publicDecryption = await fhevm.publicDecrypt([handleHex]);
    const clearAmount = publicDecryption.clearValues[handleHex] as bigint;
    const abiEncoded = publicDecryption.abiEncodedClearValues;
    const proof = publicDecryption.decryptionProof;

    const withdrawAmount = ethers.parseEther(taskArguments.eth);

    console.log(`Decrypted stake: ${ethers.formatEther(clearAmount)} ETH`);
    console.log(`Withdrawing ${taskArguments.eth} ETH...`);

    const tx = await stakeContract
      .connect(signer)
      .finalizeWithdraw(encrypted, clearAmount, withdrawAmount, abiEncoded, proof);
    console.log(`Finalize tx: ${tx.hash}`);
    await tx.wait();
    console.log("Withdraw complete");
  });
