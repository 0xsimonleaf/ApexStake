import { useEffect, useMemo, useState } from 'react';
import { useAccount, useReadContract } from 'wagmi';
import { Contract, formatEther, formatUnits, parseEther } from 'ethers';
import { useEthersSigner } from '../hooks/useEthersSigner';
import { useZamaInstance } from '../hooks/useZamaInstance';
import { CONTRACT_ADDRESS, CONTRACT_ABI, REWARD_ABI } from '../config/contracts';
import '../styles/Staking.css';

type PositionTuple = [bigint, `0x${string}`, bigint, bigint];

export function StakingApp() {
  const { address, isConnected } = useAccount();
  const signerPromise = useEthersSigner();
  const { instance, isLoading: zamaLoading, error: zamaError } = useZamaInstance();

  const [stakeInput, setStakeInput] = useState('');
  const [withdrawInput, setWithdrawInput] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [decryptedStake, setDecryptedStake] = useState<string>('');
  const [decryptedRewards, setDecryptedRewards] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isClaiming, setIsClaiming] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [decrypting, setDecrypting] = useState(false);

  const {
    data: positionData,
    refetch: refetchPosition,
    isFetching: fetchingPosition,
  } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'getPosition',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const { data: pendingRewardsData, refetch: refetchPending } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'pendingRewards',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const { data: rewardAddress } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: CONTRACT_ABI,
    functionName: 'rewardTokenAddress',
  });

  const { data: encryptedRewardBalance } = useReadContract({
    address: rewardAddress as `0x${string}` | undefined,
    abi: REWARD_ABI,
    functionName: 'confidentialBalanceOf',
    args: address ? [address] : undefined,
    query: { enabled: !!address && !!rewardAddress },
  });

  const position = useMemo(() => {
    if (!positionData) return null;
    const [plain, encrypted, projected, lastUpdated] = positionData as PositionTuple;
    return {
      plain,
      encrypted,
      projected,
      lastUpdated,
    };
  }, [positionData]);

  const projectedRewards = position ? BigInt(position.projected) : 0n;
  const pendingRewards = pendingRewardsData ? BigInt(pendingRewardsData as bigint) : 0n;
  const encryptedStake = position?.encrypted;

  useEffect(() => {
    const decryptStake = async () => {
      if (!instance || !address || !encryptedStake || !signerPromise) {
        setDecryptedStake('');
        return;
      }

      setDecrypting(true);
      try {
        const signer = await signerPromise;
        const keypair = instance.generateKeypair();
        const startTimestamp = Math.floor(Date.now() / 1000).toString();
        const durationDays = '7';
        const contractAddresses = [CONTRACT_ADDRESS];
        const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTimestamp, durationDays);
        const signature = await signer.signTypedData(
          eip712.domain,
          { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
          eip712.message
        );

        const decrypted = await instance.userDecrypt(
          [
            {
              handle: encryptedStake,
              contractAddress: CONTRACT_ADDRESS,
            },
          ],
          keypair.privateKey,
          keypair.publicKey,
          signature.replace('0x', ''),
          contractAddresses,
          address,
          startTimestamp,
          durationDays
        );

        const clear = decrypted[encryptedStake] || 0n;
        setDecryptedStake(formatEther(BigInt(clear)));
      } catch (error) {
        console.error('Failed to decrypt stake', error);
        setActionMessage('Unable to decrypt stake right now.');
      } finally {
        setDecrypting(false);
      }
    };

    decryptStake();
  }, [instance, address, encryptedStake, signerPromise]);

  useEffect(() => {
    const decryptRewardsBalance = async () => {
      if (!instance || !address || !signerPromise || !encryptedRewardBalance || !rewardAddress) {
        setDecryptedRewards('');
        return;
      }

      setDecrypting(true);
      try {
        const signer = await signerPromise;
        const keypair = instance.generateKeypair();
        const startTimestamp = Math.floor(Date.now() / 1000).toString();
        const durationDays = '7';
        const contractAddresses = [rewardAddress as string];

        const eip712 = instance.createEIP712(keypair.publicKey, contractAddresses, startTimestamp, durationDays);
        const signature = await signer.signTypedData(
          eip712.domain,
          { UserDecryptRequestVerification: eip712.types.UserDecryptRequestVerification },
          eip712.message
        );

        const decrypted = await instance.userDecrypt(
          [
            {
              handle: encryptedRewardBalance as string,
              contractAddress: rewardAddress as string,
            },
          ],
          keypair.privateKey,
          keypair.publicKey,
          signature.replace('0x', ''),
          contractAddresses,
          address,
          startTimestamp,
          durationDays
        );

        const clear = decrypted[encryptedRewardBalance as string] || 0n;
        setDecryptedRewards(formatUnits(BigInt(clear), 6));
      } catch (error) {
        console.error('Failed to decrypt rewards', error);
        setActionMessage('Unable to decrypt reward balance right now.');
      } finally {
        setDecrypting(false);
      }
    };

    decryptRewardsBalance();
  }, [instance, address, encryptedRewardBalance, rewardAddress, signerPromise]);

  const executeStake = async () => {
    if (!stakeInput || !signerPromise) return;
    try {
      setIsSubmitting(true);
      setActionMessage('Submitting stake...');
      const signer = await signerPromise;
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const value = parseEther(stakeInput);
      const tx = await contract.stake({ value });
      await tx.wait();
      setActionMessage('Stake confirmed on-chain.');
      setStakeInput('');
      await refetchPosition();
      await refetchPending();
    } catch (error: any) {
      console.error(error);
      setActionMessage(error?.message || 'Failed to stake.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const executeClaim = async () => {
    if (!signerPromise) return;
    try {
      setIsClaiming(true);
      setActionMessage('Claiming rewards...');
      const signer = await signerPromise;
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      const tx = await contract.claimRewards();
      await tx.wait();
      setActionMessage('Rewards minted as cReward.');
      await refetchPosition();
      await refetchPending();
    } catch (error: any) {
      console.error(error);
      setActionMessage(error?.message || 'Failed to claim rewards.');
    } finally {
      setIsClaiming(false);
    }
  };

  const executeWithdraw = async () => {
    if (!withdrawInput || !signerPromise || !instance || !encryptedStake) return;
    try {
      setIsWithdrawing(true);
      setActionMessage('Preparing secure withdrawal...');
      const signer = await signerPromise;
      const contract = new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);

      const requestTx = await contract.requestStakeDecryption();
      await requestTx.wait();

      const handleHex = encryptedStake as string;
      const publicDecryption = await instance.publicDecrypt([handleHex]);
      const clearStake = BigInt(publicDecryption.clearValues[handleHex] || 0);
      const withdrawAmount = parseEther(withdrawInput);

      if (withdrawAmount > clearStake) {
        throw new Error('Withdrawal exceeds staked balance.');
      }

      setActionMessage('Finalizing withdrawal...');
      const finalizeTx = await contract.finalizeWithdraw(
        handleHex,
        clearStake,
        withdrawAmount,
        publicDecryption.abiEncodedClearValues,
        publicDecryption.decryptionProof
      );
      await finalizeTx.wait();
      setActionMessage('Withdrawal completed.');
      setWithdrawInput('');
      await refetchPosition();
      await refetchPending();
    } catch (error: any) {
      console.error(error);
      setActionMessage(error?.message || 'Failed to withdraw.');
    } finally {
      setIsWithdrawing(false);
    }
  };

  const renderCTA = () => {
    if (!isConnected) {
      return <p className="helper-text">Connect your wallet to start staking encrypted ETH.</p>;
    }
    if (zamaLoading) {
      return <p className="helper-text">Initializing Zama relayer...</p>;
    }
    if (zamaError) {
      return <p className="helper-text error">{zamaError}</p>;
    }
    return null;
  };

  const stakedView = position ? formatEther(position.plain) : '0.0';
  const rewardsView = formatUnits(projectedRewards, 6);

  return (
    <div className="staking-shell">
      <div className="intro">
        <div>
          <p className="eyebrow">Encrypted Ethereum staking</p>
          <h1 className="headline">Stake quietly. Earn cReward daily.</h1>
          <p className="lede">
            ETH deposits are tracked with Zama FHE so only you and the protocol can decode balances.
            Rewards stream at 10,000 cReward per ETH every day with instant claiming.
          </p>
          <div className="status-line">
            <span className={`status-dot ${zamaLoading ? 'pending' : 'ready'}`} />
            {zamaLoading ? 'Loading FHE relayer' : 'FHE relayer is ready'}
          </div>
        </div>
        <div className="stat-grid">
          <div className="stat-card">
            <p className="label">Staked (plain)</p>
            <p className="value">{stakedView} ETH</p>
            <p className="subvalue">Encrypted handle: {encryptedStake ? `${encryptedStake.slice(0, 10)}…` : '—'}</p>
          </div>
          <div className="stat-card">
            <p className="label">Projected rewards</p>
            <p className="value">{rewardsView} cReward</p>
            <p className="subvalue">Pending: {formatUnits(pendingRewards, 6)} cReward</p>
          </div>
          <div className="stat-card">
            <p className="label">Decrypted balances</p>
            <p className="value">
              {decryptedStake ? `${decryptedStake} ETH` : 'Decrypt stake'}
            </p>
            <p className="subvalue">
              {decryptedRewards ? `${decryptedRewards} cReward` : 'Decrypt cReward'}
            </p>
          </div>
        </div>
      </div>

      <div className="panels">
        <div className="panel">
          <div className="panel-header">
            <div>
              <p className="label">Stake ETH</p>
              <h3 className="panel-title">Grow your encrypted position</h3>
            </div>
            {renderCTA()}
          </div>
          <div className="form-row">
            <label htmlFor="stakeAmount">Amount (ETH)</label>
            <input
              id="stakeAmount"
              type="number"
              min="0"
              step="0.01"
              value={stakeInput}
              onChange={(e) => setStakeInput(e.target.value)}
              placeholder="e.g., 0.5"
            />
          </div>
          <button
            className="primary"
            onClick={executeStake}
            disabled={!stakeInput || !isConnected || isSubmitting}
          >
            {isSubmitting ? 'Staking...' : 'Stake now'}
          </button>
          <p className="helper-text">Stakes are recorded as FHE ciphertexts and remain private on-chain.</p>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <p className="label">Rewards</p>
              <h3 className="panel-title">Claim and decrypt</h3>
            </div>
            <p className="muted">10,000 cReward per ETH per day</p>
          </div>
          <div className="summary">
            <div>
              <p className="label">Accrued</p>
              <p className="value">{rewardsView} cReward</p>
            </div>
            <div>
              <p className="label">Encrypted balance</p>
              <p className="value small">{encryptedRewardBalance ? `${(encryptedRewardBalance as string).slice(0, 12)}…` : '—'}</p>
            </div>
          </div>
          <div className="action-row">
            <button
              className="secondary"
              onClick={executeClaim}
              disabled={!isConnected || isClaiming}
            >
              {isClaiming ? 'Claiming...' : 'Claim cReward'}
            </button>
            <button
              className="ghost"
              onClick={() => {
                refetchPosition();
                refetchPending();
              }}
              disabled={fetchingPosition}
            >
              Refresh reads
            </button>
          </div>
          <button
            className="ghost"
            onClick={() => {
              // trigger effects by updating dependencies
              if (encryptedStake) {
                setDecryptedStake('');
              }
            }}
            disabled={decrypting || !isConnected}
          >
            {decrypting ? 'Decrypting...' : 'Decrypt balances'}
          </button>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <p className="label">Withdraw</p>
              <h3 className="panel-title">On-chain decryption before exit</h3>
            </div>
            <p className="muted">Protocol decrypts stake handle to release ETH</p>
          </div>
          <div className="form-row">
            <label htmlFor="withdrawAmount">Amount (ETH)</label>
            <input
              id="withdrawAmount"
              type="number"
              min="0"
              step="0.01"
              value={withdrawInput}
              onChange={(e) => setWithdrawInput(e.target.value)}
              placeholder="e.g., 0.2"
            />
          </div>
          <button
            className="primary"
            onClick={executeWithdraw}
            disabled={!withdrawInput || !isConnected || isWithdrawing}
          >
            {isWithdrawing ? 'Decrypting and withdrawing...' : 'Withdraw securely'}
          </button>
          <p className="helper-text">
            Withdrawals trigger a public decrypt of your encrypted stake handle, then send ETH back to you.
          </p>
        </div>
      </div>

      {actionMessage && <div className="action-message">{actionMessage}</div>}
    </div>
  );
}
