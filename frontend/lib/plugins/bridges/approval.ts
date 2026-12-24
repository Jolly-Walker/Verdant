import 'server-only';
import { encodeFunctionData, erc20Abi, type Hex } from 'viem';
import { formatAtomicToken } from '@/lib/utils/formatting';
import type { UnsignedTx } from '@/types/shared';

/** Lets a bridge contract take exactly the bridged amount, and no more. */
export function buildBridgeApproval(params: {
  chainId: number | string;
  tokenAddress: string;
  spender: string;
  amount: bigint;
  symbol: string;
  bridgeName: string;
}): UnsignedTx {
  const { chainId, tokenAddress, spender, amount, symbol, bridgeName } = params;
  return {
    chainId,
    to: tokenAddress,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender as Hex, amount],
    }),
    value: 0n,
    description: `Approve ${bridgeName} to spend ${formatAtomicToken(amount.toString(), symbol)} ${symbol}`,
  };
}
