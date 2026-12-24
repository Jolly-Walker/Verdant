import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import type { BridgeId, ChainId, ProtocolId, TxBuildParams } from '@/types/shared';

type StepFields = Pick<SequenceStep, 'id' | 'label'> & { after?: string };

interface ProtocolStep extends StepFields {
  action: TxBuildParams['action'];
  protocol: ProtocolId;
  chain: ChainId;
  asset: string;
  baseUnits: string;
  walletAddress: string;
  extraParams?: Record<string, unknown>;
  projectedHealthFactor?: number;
}

export function protocolStep(step: ProtocolStep): SequenceStep {
  return {
    id: step.id,
    label: step.label,
    chain: step.chain,
    pluginId: step.protocol,
    dependsOn: step.after ? [step.after] : [],
    status: 'pending',
    projectedHealthFactor: step.projectedHealthFactor,
    buildParams: {
      action: step.action,
      protocol: step.protocol,
      chain: step.chain,
      asset: step.asset,
      amount: step.baseUnits,
      userAddress: step.walletAddress,
      extraParams: { ...step.extraParams, isWei: true },
    },
  };
}

interface BridgeStep extends StepFields {
  fromChain: ChainId;
  toChain: ChainId;
  asset: string;
  baseUnits: string;
  walletAddress: string;
  slippagePercent: number;
  preferredBridgeId?: BridgeId;
}

export function bridgeStep(step: BridgeStep): SequenceStep {
  return {
    id: step.id,
    label: step.label,
    chain: step.fromChain,
    pluginId: step.preferredBridgeId || 'across',
    dependsOn: step.after ? [step.after] : [],
    status: 'pending',
    buildParams: {
      fromChain: step.fromChain,
      toChain: step.toChain,
      token: step.asset,
      amount: step.baseUnits,
      recipientAddress: step.walletAddress,
      slippagePercent: step.slippagePercent,
    },
  };
}

export function draftPlan(
  plan: Pick<SequencePlan, 'walletAddress' | 'positionSizeUsd' | 'description' | 'steps'>,
): SequencePlan {
  return {
    ...plan,
    id: crypto.randomUUID(),
    createdAt: new Date(),
    status: 'draft',
    totalCostUsd: 0,
  };
}
