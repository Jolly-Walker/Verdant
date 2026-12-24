import 'server-only';
import { approveTx } from '@/lib/plugins/erc20';
import { formatAtomicToken } from '@/lib/utils/formatting';
import type { UnsignedTx } from '@/types/shared';

export function buildBridgeApproval({
  chainId,
  tokenAddress,
  spender,
  amount,
  symbol,
  bridgeName,
}: {
  chainId: number | string;
  tokenAddress: string;
  spender: string;
  amount: bigint;
  symbol: string;
  bridgeName: string;
}): UnsignedTx {
  return approveTx({
    chainId,
    token: tokenAddress,
    spender,
    amount,
    description: `Approve ${bridgeName} to spend ${formatAtomicToken(amount.toString(), symbol)} ${symbol}`,
  });
}
