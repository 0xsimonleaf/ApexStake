import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ApexStake, ApexStake__factory, ConfidentialReward, ConfidentialReward__factory } from "../types";
import { FhevmType } from "@fhevm/hardhat-plugin";

type Signers = {
  deployer: HardhatEthersSigner;
  alice: HardhatEthersSigner;
  bob: HardhatEthersSigner;
};

async function deployFixture() {
  const signers = await ethers.getSigners();
  const deployer = signers[0];

  const rewardFactory = (await ethers.getContractFactory(
    "ConfidentialReward",
  )) as ConfidentialReward__factory;
  const reward = (await rewardFactory.deploy(deployer.address)) as ConfidentialReward;
  const rewardAddress = await reward.getAddress();

  const stakingFactory = (await ethers.getContractFactory("ApexStake")) as ApexStake__factory;
  const staking = (await stakingFactory.deploy(rewardAddress)) as ApexStake;
  const stakingAddress = await staking.getAddress();

  const transferTx = await reward.transferOwnership(stakingAddress);
  await transferTx.wait();

  return { reward, rewardAddress, staking, stakingAddress };
}

describe("ApexStake", function () {
  let signers: Signers;
  let staking: ApexStake;
  let stakingAddress: string;
  let reward: ConfidentialReward;

  before(async function () {
    const ethSigners: HardhatEthersSigner[] = await ethers.getSigners();
    signers = { deployer: ethSigners[0], alice: ethSigners[1], bob: ethSigners[2] };
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      this.skip();
    }
    ({ staking, stakingAddress, reward } = await deployFixture());
  });

  it("stores encrypted stake amounts and can decrypt them", async function () {
    const stakeValue = ethers.parseEther("1");
    await staking.connect(signers.alice).stake({ value: stakeValue });

    const encrypted = await staking.getEncryptedStake(signers.alice.address);
    const decrypted = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encrypted,
      stakingAddress,
      signers.alice,
    );

    expect(decrypted).to.equal(stakeValue);
  });

  it("accrues and mints rewards after one day", async function () {
    const stakeValue = ethers.parseEther("1");
    await staking.connect(signers.alice).stake({ value: stakeValue });

    await ethers.provider.send("evm_increaseTime", [24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);

    await staking.connect(signers.alice).claimRewards();

    const encryptedBalance = await reward.confidentialBalanceOf(signers.alice.address);
    const clearBalance = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      encryptedBalance,
      await reward.getAddress(),
      signers.alice,
    );

    expect(clearBalance).to.equal(10_000n);
  });

  it("allows withdrawing part of the stake after decrypting on-chain", async function () {
    const stakeValue = ethers.parseEther("1.2");
    await staking.connect(signers.alice).stake({ value: stakeValue });

    const requestTx = await staking.connect(signers.alice).requestStakeDecryption();
    await requestTx.wait();

    const encrypted = await staking.getEncryptedStake(signers.alice.address);
    const handleHex = ethers.hexlify(encrypted);

    const publicDecryption = await fhevm.publicDecrypt([handleHex]);
    const clearStake = publicDecryption.clearValues[handleHex] as bigint;
    const abiEncoded = publicDecryption.abiEncodedClearValues;
    const proof = publicDecryption.decryptionProof;

    const withdrawAmount = ethers.parseEther("0.7");

    await expect(
      staking
        .connect(signers.alice)
        .finalizeWithdraw(encrypted, clearStake, withdrawAmount, abiEncoded, proof),
    ).to.changeEtherBalance(signers.alice, withdrawAmount);

    const updatedEncrypted = await staking.getEncryptedStake(signers.alice.address);
    const updatedClear = await fhevm.userDecryptEuint(
      FhevmType.euint64,
      updatedEncrypted,
      stakingAddress,
      signers.alice,
    );

    expect(updatedClear).to.equal(clearStake - withdrawAmount);
  });
});
