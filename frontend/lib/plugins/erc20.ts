import { encodeFunctionData, erc20Abi, type Hex } from 'viem';
import type { UnsignedTx } from '@/types/shared';

export function approveTx({
  token,
  spender,
  amount,
  ...tx
}: Pick<UnsignedTx, 'chainId' | 'description'> & {
  token: string;
  spender: string;
  amount: bigint;
}): UnsignedTx {
  return {
    ...tx,
    to: token,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender as Hex, amount],
    }),
    value: 0n,
  };
}
