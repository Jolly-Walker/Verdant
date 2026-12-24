import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { CrossChainRebalanceParams, SequencePlan } from '@/types/sequencer';
import { bridgeStep, draftPlan, protocolStep } from './steps';

export function buildCrossChainRebalancePlan(params: CrossChainRebalanceParams): SequencePlan {
  const { asset, amount, walletAddress } = params;
  const isSameChain = params.fromChain === params.toChain;
  const fromChain = getChainDisplayName(params.fromChain);
  const toChain = getChainDisplayName(params.toChain);
  const fromProtocol = getProtocolDisplayName(params.fromProtocol);
  const toProtocol = getProtocolDisplayName(params.toProtocol);

  const withdraw = protocolStep({
    id: 'withdraw',
    label: `Withdraw ${asset} from ${fromProtocol} on ${fromChain}`,
    action: 'withdraw',
    protocol: params.fromProtocol,
    chain: params.fromChain,
    asset,
    baseUnits: amount,
    walletAddress,
    extraParams: { vaultAddress: params.fromVaultAddress },
  });
  const bridge = bridgeStep({
    ...params,
    id: 'bridge',
    label: `Bridge ${asset} from ${fromChain} to ${toChain}`,
    after: 'withdraw',
    baseUnits: amount,
  });
  const deposit = protocolStep({
    id: 'deposit',
    label: `Deposit ${asset} into ${toProtocol} on ${toChain}`,
    after: isSameChain ? 'withdraw' : 'bridge',
    action: 'supply',
    protocol: params.toProtocol,
    chain: params.toChain,
    asset,
    baseUnits: amount,
    walletAddress,
    extraParams: { vaultAddress: params.toVaultAddress },
  });

  return draftPlan({
    walletAddress,
    positionSizeUsd: params.amountUsd,
    description: isSameChain
      ? `Rebalance ${asset} from ${fromProtocol} to ${toProtocol} on ${toChain}`
      : `Rebalance ${asset} from ${fromProtocol} on ${fromChain} to ${toProtocol} on ${toChain}`,
    steps: isSameChain ? [withdraw, deposit] : [withdraw, bridge, deposit],
  });
}
