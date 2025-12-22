import { ConnectButton } from '@rainbow-me/rainbowkit';
import '../styles/Header.css';

export function Header() {
  return (
    <header className="header">
      <div className="header-container">
        <div className="header-content">
          <div className="header-left">
            <div>
              <div className="brand-mark">ApexStake</div>
              <p className="header-subtitle">Private ETH staking with Zama FHE</p>
            </div>
          </div>
          <ConnectButton />
        </div>
      </div>
    </header>
  );
}
