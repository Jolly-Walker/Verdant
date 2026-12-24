import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import { applySlippageFloor } from '@/lib/utils/slippage';
import type { ExitPendleParams, SequencePlan } from '@/types/sequencer';
import { bridgeStep, draftPlan, protocolStep } from './steps';

/** `redemptionOutput` is what Pendle says redeeming the PT yields, in the underlying's base units. */
export function buildExitPendlePlan(
  params: ExitPendleParams,
  redemptionOutput: string,
): SequencePlan {
  const { ptAsset, ptAddress, underlyingAsset, slippagePercent, walletAddress } = params;
  const isSameChain = params.fromChain === params.toChain;
  const fromChain = getChainDisplayName(params.fromChain);
  const toChain = getChainDisplayName(params.toChain);
  const toProtocol = getProtocolDisplayName(params.toProtocol);
  const leastRedeemed = applySlippageFloor(BigInt(redemptionOutput), slippagePercent).toString();

  const redeem = protocolStep({
    id: 'redeem',
    label: `Redeem ${ptAsset} for ${underlyingAsset} on ${fromChain}`,
    action: 'withdraw',
    protocol: 'pendle',
    chain: params.fromChain,
    asset: ptAsset,
    baseUnits: params.amount,
    walletAddress,
    extraParams: { ptAddress, underlyingAsset, slippagePercent },
  });
  const bridge = bridgeStep({
    ...params,
    id: 'bridge',
    label: `Bridge ${underlyingAsset} from ${fromChain} to ${toChain}`,
    after: 'redeem',
    asset: underlyingAsset,
    baseUnits: leastRedeemed,
  });
  const deposit = protocolStep({
    id: 'deposit',
    label: `Deposit ${underlyingAsset} into ${toProtocol} on ${toChain}`,
    after: isSameChain ? 'redeem' : 'bridge',
    action: 'supply',
    protocol: params.toProtocol,
    chain: params.toChain,
    asset: underlyingAsset,
    baseUnits: leastRedeemed,
    walletAddress,
  });

  return draftPlan({
    walletAddress,
    positionSizeUsd: params.amountUsd,
    description: `Exit ${ptAsset} Pendle position and move to ${toProtocol} on ${toChain}`,
    steps: isSameChain ? [redeem, deposit] : [redeem, bridge, deposit],
  });
}
