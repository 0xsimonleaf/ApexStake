import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { sepolia } from 'wagmi/chains';

export const config = getDefaultConfig({
  appName: 'ApexStake',
  projectId: 'apexstake-relayer', // static id, replace if you have your own from WalletConnect
  chains: [sepolia],
  ssr: false,
});
