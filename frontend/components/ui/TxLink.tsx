import type { ReactNode } from 'react';
import { isDemoMode } from '@/lib/demo/wallet';
import { getExplorerTxUrl } from '@/lib/utils/chains';
import type { ChainId } from '@/types/shared';

interface TxLinkProps {
  chain: ChainId;
  txHash: string;
  children: ReactNode;
  className?: string;
}

/**
 * Block-explorer link for a transaction. Demo hashes exist on no chain, so demo
 * mode renders plain text instead of a link to a missing page.
 */
export function TxLink({ chain, txHash, children, className }: TxLinkProps) {
  if (isDemoMode()) {
    return <span className="font-mono text-xs text-verdant-text-muted">Simulated tx</span>;
  }
  return (
    <a
      href={getExplorerTxUrl(chain, txHash)}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {children}
    </a>
  );
}
