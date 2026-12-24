import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { CrossChainRebalanceParams, SequencePlan, SequenceStep } from '@/types/sequencer';

export function buildCrossChainRebalancePlan(params: CrossChainRebalanceParams): SequencePlan {
  const isSameChain = params.fromChain === params.toChain;
  const fromChain = getChainDisplayName(params.fromChain);
  const toChain = getChainDisplayName(params.toChain);
  const fromProtocol = getProtocolDisplayName(params.fromProtocol);
  const toProtocol = getProtocolDisplayName(params.toProtocol);

  const steps: SequenceStep[] = [
    {
      id: 'withdraw',
      label: `Withdraw ${params.asset} from ${fromProtocol} on ${fromChain}`,
      chain: params.fromChain,
      pluginId: params.fromProtocol,
      dependsOn: [],
      status: 'pending',
      buildParams: {
        action: 'withdraw',
        protocol: params.fromProtocol,
        chain: params.fromChain,
        asset: params.asset,
        amount: params.amount,
        userAddress: params.walletAddress,
        extraParams: { isWei: true, vaultAddress: params.fromVaultAddress },
      },
    },
  ];

  if (!isSameChain) {
    steps.push({
      id: 'bridge',
      label: `Bridge ${params.asset} from ${fromChain} to ${toChain}`,
      chain: params.fromChain,
      pluginId: params.preferredBridgeId || 'across',
      dependsOn: ['withdraw'],
      status: 'pending',
      buildParams: {
        fromChain: params.fromChain,
        toChain: params.toChain,
        token: params.asset,
        amount: params.amount,
        recipientAddress: params.walletAddress,
        slippagePercent: params.slippagePercent,
      },
    });
  }

  steps.push({
    id: 'deposit',
    label: `Deposit ${params.asset} into ${toProtocol} on ${toChain}`,
    chain: params.toChain,
    pluginId: params.toProtocol,
    dependsOn: [isSameChain ? 'withdraw' : 'bridge'],
    status: 'pending',
    buildParams: {
      action: 'supply',
      protocol: params.toProtocol,
      chain: params.toChain,
      asset: params.asset,
      amount: params.amount,
      userAddress: params.walletAddress,
      extraParams: { isWei: true, vaultAddress: params.toVaultAddress },
    },
  });

  return {
    id: crypto.randomUUID(),
    walletAddress: params.walletAddress,
    createdAt: new Date(),
    status: 'draft',
    totalCostUsd: 0,
    positionSizeUsd: params.amountUsd,
    description: isSameChain
      ? `Rebalance ${params.asset} from ${fromProtocol} to ${toProtocol} on ${toChain}`
      : `Rebalance ${params.asset} from ${fromProtocol} on ${fromChain} to ${toProtocol} on ${toChain}`,
    steps,
  };
}
