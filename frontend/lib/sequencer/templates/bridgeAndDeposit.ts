import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { BridgeAndDepositParams, SequencePlan } from '@/types/sequencer';

export function buildBridgeAndDepositPlan(params: BridgeAndDepositParams): SequencePlan {
  const isSameChain = params.fromChain === params.toChain;
  const fromChain = getChainDisplayName(params.fromChain);
  const toChain = getChainDisplayName(params.toChain);
  const depositLabel = `Deposit ${params.asset} into ${getProtocolDisplayName(params.toProtocol)} on ${toChain}`;

  const plan: SequencePlan = {
    id: crypto.randomUUID(),
    walletAddress: params.walletAddress,
    createdAt: new Date(),
    status: 'draft',
    totalCostUsd: 0,
    positionSizeUsd: params.amountUsd,
    description: isSameChain
      ? depositLabel
      : `Bridge and deposit ${params.asset} from ${fromChain} to ${toChain}`,
    steps: [],
  };

  if (isSameChain) {
    plan.steps.push({
      id: 'deposit',
      label: depositLabel,
      chain: params.toChain,
      pluginId: params.toProtocol,
      dependsOn: [],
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
  } else {
    plan.steps.push({
      id: 'bridge',
      label: `Bridge ${params.asset} from ${fromChain} to ${toChain}`,
      chain: params.fromChain,
      pluginId: params.preferredBridgeId || 'across',
      dependsOn: [],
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

    plan.steps.push({
      id: 'deposit',
      label: depositLabel,
      chain: params.toChain,
      pluginId: params.toProtocol,
      dependsOn: ['bridge'],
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
  }

  return plan;
}
