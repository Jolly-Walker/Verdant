import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { formatAtomicToken } from '@/lib/utils/formatting';
import type { RepayAndWithdrawParams, SequencePlan } from '@/types/sequencer';
import { draftPlan, protocolStep } from './steps';

export function buildRepayAndWithdrawPlan(params: RepayAndWithdrawParams): SequencePlan {
  const { borrowAsset, borrowAmount, collateralAsset, collateralAmount } = params;
  const { protocol, chain, walletAddress } = params;
  const protocolName = getProtocolDisplayName(protocol);

  return draftPlan({
    walletAddress,
    positionSizeUsd: params.amountUsd,
    description: `Repay ${borrowAsset} and withdraw ${collateralAsset} on ${protocolName}`,
    steps: [
      protocolStep({
        id: 'repay',
        label: `Repay ${formatAtomicToken(borrowAmount, borrowAsset)} ${borrowAsset} on ${protocolName}`,
        action: 'repay',
        protocol,
        chain,
        asset: borrowAsset,
        baseUnits: borrowAmount,
        walletAddress,
      }),
      protocolStep({
        id: 'withdraw',
        label: `Withdraw ${formatAtomicToken(collateralAmount, collateralAsset)} ${collateralAsset}`,
        after: 'repay',
        action: 'withdraw',
        protocol,
        chain,
        asset: collateralAsset,
        baseUnits: collateralAmount,
        walletAddress,
      }),
    ],
  });
}
