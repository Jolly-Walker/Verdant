import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { BridgeAndDepositParams, SequencePlan } from '@/types/sequencer';
import { bridgeStep, draftPlan, protocolStep } from './steps';

export function buildBridgeAndDepositPlan(params: BridgeAndDepositParams): SequencePlan {
  const { asset, amount, walletAddress, toProtocol } = params;
  const isSameChain = params.fromChain === params.toChain;
  const fromChain = getChainDisplayName(params.fromChain);
  const toChain = getChainDisplayName(params.toChain);
  const depositLabel = `Deposit ${asset} into ${getProtocolDisplayName(toProtocol)} on ${toChain}`;

  const bridge = bridgeStep({
    ...params,
    id: 'bridge',
    label: `Bridge ${asset} from ${fromChain} to ${toChain}`,
    baseUnits: amount,
  });
  const deposit = protocolStep({
    id: 'deposit',
    label: depositLabel,
    after: isSameChain ? undefined : 'bridge',
    action: 'supply',
    protocol: toProtocol,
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
      ? depositLabel
      : `Bridge and deposit ${asset} from ${fromChain} to ${toChain}`,
    steps: isSameChain ? [deposit] : [bridge, deposit],
  });
}
