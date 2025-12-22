// SPDX-License-Identifier: BSD-3-Clause-Clear
pragma solidity ^0.8.27;

import {ConfidentialReward} from "./ConfidentialReward.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";

contract ApexStake is ZamaEthereumConfig {
    struct StakePosition {
        euint64 encryptedAmount;
        uint256 plainAmount;
        uint256 pendingRewards;
        uint256 lastUpdated;
    }

    uint256 private constant REWARD_PER_ETH_PER_DAY = 10_000;
    uint256 private constant SECONDS_PER_DAY = 1 days;

    ConfidentialReward public immutable rewardToken;
    mapping(address => StakePosition) private _stakes;
    mapping(euint64 => address) private _decryptionRequests;

    event Staked(address indexed user, uint256 amount, euint64 encryptedBalance);
    event RewardsClaimed(address indexed user, uint256 amount);
    event DecryptionRequested(address indexed user, euint64 encryptedBalance);
    event Withdrawn(address indexed user, uint256 amount, euint64 newEncryptedBalance);

    constructor(address rewardToken_) {
        rewardToken = ConfidentialReward(rewardToken_);
    }

    receive() external payable {
        stake();
    }

    function stake() public payable {
        require(msg.value > 0, "Deposit must be greater than zero");
        StakePosition storage position = _stakes[msg.sender];

        _accrueRewards(position);

        uint256 updatedPlain = position.plainAmount + msg.value;
        require(updatedPlain <= type(uint64).max, "Stake exceeds limit");

        euint64 depositEncrypted = FHE.asEuint64(uint64(msg.value));
        if (position.plainAmount == 0) {
            position.encryptedAmount = depositEncrypted;
        } else {
            position.encryptedAmount = FHE.add(position.encryptedAmount, depositEncrypted);
        }

        position.plainAmount = updatedPlain;
        position.lastUpdated = block.timestamp;

        FHE.allowThis(position.encryptedAmount);
        FHE.allow(position.encryptedAmount, msg.sender);

        emit Staked(msg.sender, msg.value, position.encryptedAmount);
    }

    function requestStakeDecryption() external {
        StakePosition storage position = _stakes[msg.sender];
        require(position.plainAmount > 0, "No stake to decrypt");

        _accrueRewards(position);

        FHE.makePubliclyDecryptable(position.encryptedAmount);
        _decryptionRequests[position.encryptedAmount] = msg.sender;

        emit DecryptionRequested(msg.sender, position.encryptedAmount);
    }

    function finalizeWithdraw(
        euint64 encryptedStake,
        uint64 decryptedStakeAmount,
        uint64 withdrawAmount,
        bytes calldata abiEncodedClearValues,
        bytes calldata decryptionProof
    ) external {
        address requester = _decryptionRequests[encryptedStake];
        require(requester == msg.sender, "Unknown decryption request");
        require(withdrawAmount > 0, "Withdraw amount required");
        require(withdrawAmount <= decryptedStakeAmount, "Withdraw exceeds stake");

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = euint64.unwrap(encryptedStake);
        FHE.checkSignatures(handles, abiEncodedClearValues, decryptionProof);

        StakePosition storage position = _stakes[msg.sender];
        require(position.plainAmount == decryptedStakeAmount, "Stake mismatch");

        _accrueRewards(position);

        uint256 remaining = decryptedStakeAmount - withdrawAmount;
        position.plainAmount = remaining;
        position.encryptedAmount = FHE.asEuint64(uint64(remaining));
        position.lastUpdated = block.timestamp;
        delete _decryptionRequests[encryptedStake];

        FHE.allowThis(position.encryptedAmount);
        FHE.allow(position.encryptedAmount, msg.sender);

        (bool sent, ) = payable(msg.sender).call{value: withdrawAmount}("");
        require(sent, "ETH transfer failed");

        emit Withdrawn(msg.sender, withdrawAmount, position.encryptedAmount);
    }

    function claimRewards() external {
        StakePosition storage position = _stakes[msg.sender];
        _accrueRewards(position);

        uint256 rewards = position.pendingRewards;
        require(rewards > 0, "No rewards to claim");
        require(rewards <= type(uint64).max, "Reward overflow");

        position.pendingRewards = 0;
        position.lastUpdated = block.timestamp;

        rewardToken.mint(msg.sender, uint64(rewards));
        emit RewardsClaimed(msg.sender, rewards);
    }

    function getPosition(address user) external view returns (uint256, euint64, uint256, uint256) {
        StakePosition memory position = _stakes[user];
        uint256 projectedRewards = _previewRewards(position);
        return (position.plainAmount, position.encryptedAmount, projectedRewards, position.lastUpdated);
    }

    function pendingRewards(address user) external view returns (uint256) {
        return _previewRewards(_stakes[user]);
    }

    function getEncryptedStake(address user) external view returns (euint64) {
        return _stakes[user].encryptedAmount;
    }

    function rewardRatePerEthPerDay() external pure returns (uint256) {
        return REWARD_PER_ETH_PER_DAY;
    }

    function rewardTokenAddress() external view returns (address) {
        return address(rewardToken);
    }

    function _accrueRewards(StakePosition storage position) private {
        if (position.plainAmount == 0) {
            position.lastUpdated = block.timestamp;
            return;
        }

        if (position.lastUpdated == 0) {
            position.lastUpdated = block.timestamp;
            return;
        }

        uint256 elapsed = block.timestamp - position.lastUpdated;
        if (elapsed == 0) {
            return;
        }

        uint256 reward = (position.plainAmount * REWARD_PER_ETH_PER_DAY * elapsed) / (1 ether * SECONDS_PER_DAY);
        position.pendingRewards += reward;
        position.lastUpdated = block.timestamp;
    }

    function _previewRewards(StakePosition memory position) private view returns (uint256) {
        if (position.plainAmount == 0 || position.lastUpdated == 0) {
            return position.pendingRewards;
        }
        uint256 elapsed = block.timestamp - position.lastUpdated;
        uint256 reward = (position.plainAmount * REWARD_PER_ETH_PER_DAY * elapsed) / (1 ether * SECONDS_PER_DAY);
        return position.pendingRewards + reward;
    }
}
