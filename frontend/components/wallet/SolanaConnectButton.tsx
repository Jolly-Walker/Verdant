'use client';

import { BaseWalletMultiButton } from '@solana/wallet-adapter-react-ui';
import '@solana/wallet-adapter-react-ui/styles.css';
import styles from './solanaWallet.module.css';

const LABELS = {
  'change-wallet': 'Change wallet',
  connecting: 'Connecting…',
  'copy-address': 'Copy address',
  copied: 'Copied',
  disconnect: 'Disconnect',
  'has-wallet': 'Connect Solana',
  'no-wallet': 'Connect Solana',
};

export function SolanaConnectButton() {
  return (
    <div className={styles.button}>
      <BaseWalletMultiButton labels={LABELS} />
    </div>
  );
}
