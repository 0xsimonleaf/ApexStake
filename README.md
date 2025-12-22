# ApexStake

ApexStake is a privacy-aware ETH staking protocol that records stake balances using FHE (Fully Homomorphic Encryption)
and pays confidential cReward interest. It combines on-chain reward math with Zama FHEVM primitives so users can stake,
earn, and withdraw while keeping the encrypted stake balance available for on-chain decryption workflows.

This repository includes:
- Solidity smart contracts for staking and confidential rewards
- Hardhat deployment and task scripts
- A React + Vite frontend that reads with viem and writes with ethers

Status: MVP. Not audited. Use at your own risk.

## Goals

- Allow users to stake ETH while recording the stake amount as encrypted data
- Accrue interest over time and allow rewards to be claimed at any time
- Allow users to withdraw ETH after an on-chain decryption flow verifies the stake
- Provide a working frontend and developer tooling for local and testnet usage

## Problem Statement

Traditional staking contracts expose user balances publicly, which makes it easy to track individual holdings and
behavior. For privacy-focused applications, this is a problem because stake sizes and withdrawal patterns are visible
on-chain. The project aims to:
- Keep the stake balance in an encrypted form that can be used on-chain
- Preserve on-chain correctness for reward accrual and withdrawals
- Provide a decryption flow that proves the stake amount without relying on off-chain trust

## Solution Overview

The protocol stores each stake as both an encrypted balance (euint64) and a plain balance used for reward accrual and
internal checks. The encrypted balance is used for on-chain decryption workflows and is allowed to be decrypted via
FHEVM proof verification. Rewards are minted as a confidential ERC7984 token called cReward.

Key elements:
- Encrypted stake balance stored as FHE euint64
- On-chain reward accrual at a fixed rate
- Decryption request and proof-based withdrawal flow
- Confidential rewards minted by the staking contract

## Key Advantages

- Confidential balance representation using FHE primitives
- Non-custodial staking with direct ETH deposits and withdrawals
- Deterministic rewards that are computed on-chain
- Claim-anytime reward model
- Separation of concerns between staking logic and reward token logic

## How It Works

### Staking Flow
1. A user calls `stake()` or sends ETH directly to the contract.
2. The contract converts the deposit to an encrypted euint64 value and adds it to the encrypted stake.
3. The plain stake value is updated for reward math and internal checks.
4. The encrypted stake is allowed for the contract and the user.

### Reward Accrual and Claiming
1. Rewards accrue based on `plainAmount`, elapsed time, and the fixed rate.
2. The user can call `claimRewards()` at any time.
3. The staking contract mints cReward to the user via `ConfidentialReward`.

### Withdrawal Flow (Decryption Required)
1. The user calls `requestStakeDecryption()`.
2. The encrypted stake handle is marked as publicly decryptable.
3. A decryption proof is generated off-chain via the FHEVM relayer.
4. The user calls `finalizeWithdraw()` with the decrypted amount and proof.
5. The contract verifies the proof, updates balances, and sends ETH.

## Reward Model

- Rate: 10,000 cReward per 1 ETH per 1 day
- Accrual: per-second integer math using `block.timestamp`
- Formula:
  `reward = (stake * 10,000 * elapsed) / (1 ether * 86,400)`
- Rewards are minted as confidential cReward tokens (ERC7984)
- Stake size is capped by uint64 for encryption compatibility

## Privacy and Decryption Model

- Encrypted amounts are represented as `euint64` using Zama FHE primitives.
- The contract uses `FHE.allowThis()` and `FHE.allow()` to manage encrypted value access.
- The decryption flow uses `FHE.makePubliclyDecryptable()` and `FHE.checkSignatures()`.
- The encrypted balance is part of the on-chain state and can be decrypted only with a valid proof.
- A plain stake value is also stored to compute rewards and validate withdrawals.

## Smart Contracts

### ApexStake

Main staking contract with the following responsibilities:
- Accept ETH deposits via `stake()` or `receive()`
- Track encrypted stake, plain stake, pending rewards, and last update time
- Request decryption for withdrawals
- Verify decryption proofs and perform withdrawals
- Mint cReward via the reward token contract

Key functions:
- `stake()`: deposit ETH and update encrypted and plain balances
- `requestStakeDecryption()`: mark encrypted stake for public decryption
- `finalizeWithdraw()`: verify decryption proof and withdraw ETH
- `claimRewards()`: mint cReward for pending rewards
- `getPosition(user)`: read stake and reward state for UI
- `pendingRewards(user)`: preview rewards

### ConfidentialReward

Confidential ERC7984 token used for rewards:
- Name and symbol: cReward
- Only the owner can mint
- Ownership is transferred to `ApexStake` during deployment

### FHECounter

An example FHE contract kept for reference and testing.

## Frontend

The frontend lives in `src/` and follows these design rules:
- Read-only contract calls use viem
- Write calls (transactions) use ethers
- ABI must be copied from `deployments/sepolia` into TypeScript, not imported as JSON
- No Tailwind, no environment variables, no local storage

Wallet and network:
- Uses RainbowKit and wagmi for wallet connections
- Targets Sepolia for on-chain interactions

## Technology Stack

Smart contracts:
- Solidity 0.8.27
- Zama FHEVM (@fhevm/solidity)
- OpenZeppelin Confidential Contracts (ERC7984)

Tooling:
- Hardhat + hardhat-deploy
- TypeChain (ethers v6)
- Mocha/Chai for tests

Frontend:
- React 19 + Vite
- viem for read calls
- ethers for write calls
- RainbowKit + wagmi for wallet UX

## Repository Structure

```
contracts/           Smart contracts
deploy/              Deployment scripts
tasks/               Hardhat tasks
test/                Test suite
src/                 Frontend (Vite app)
deployments/         Deployed artifacts and ABIs
```

## Setup and Usage

### Prerequisites
- Node.js 20+
- npm
- A Sepolia account funded with test ETH

### Install Dependencies

Root (contracts and tooling):
```bash
npm install
```

Frontend:
```bash
cd src
npm install
```

### Build and Test

```bash
npm run compile
npm run test
```

### Environment Configuration (Hardhat)

Create a `.env` in the project root with:
```
PRIVATE_KEY=0x...
INFURA_API_KEY=...
ETHERSCAN_API_KEY=...
```

Notes:
- The deploy scripts use `PRIVATE_KEY` and `INFURA_API_KEY` via `dotenv`.
- Do not use mnemonic-based accounts.

### Deploy

Local node (for development):
```bash
npm run deploy:localhost
```

Sepolia:
```bash
npm run deploy:sepolia
```

### Hardhat Tasks

After deployment, you can use tasks to exercise the protocol:

```bash
npx hardhat task:staking-addresses --network sepolia
npx hardhat task:stake --eth 0.5 --network sepolia
npx hardhat task:preview-rewards --network sepolia
npx hardhat task:claim-rewards --network sepolia
npx hardhat task:decrypt-stake --network sepolia
npx hardhat task:finalize-withdraw --eth 0.1 --network sepolia
```

### Frontend Dev and Build

```bash
cd src
npm run dev
npm run build
```

## Limitations and Security Notes

- This project is not audited.
- Reward math uses integer division and truncates fractional rewards.
- The encrypted stake is limited to uint64 for FHE compatibility.
- A plain stake value is stored to compute rewards and validate withdrawals.

## Future Roadmap

- Remove the need for plain stake storage by adopting fully encrypted reward math
- Support partial reward claims with more granular accounting
- Add invariant tests and fuzzing for reward and withdrawal logic
- Expand frontend UX with decryption status, proof progress, and analytics
- Add multi-network support with explicit network gating
- Add contract upgrade path or migration tooling if needed

## License

BSD-3-Clause-Clear. See `LICENSE`.
