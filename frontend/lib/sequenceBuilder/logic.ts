import { getProtocolDisplayName, getVenueName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import { dailyGain } from '@/lib/utils/payback';
import { toTokenBaseUnits } from '@/lib/utils/units';
import type { Position } from '@/types/position';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import type { ProtocolId, TxBuildParams } from '@/types/shared';
import { depositTargetName, SAMPLE_GAS_PER_STEP_USD } from './fixtures';
import type { ActionStep, ActionType, ReadySequence, TokenState } from './types';

export function loansPayableWith(token: TokenState, positions: Position[]): Position[] {
  return positions.filter(
    (p) => p.positionType === 'borrow' && p.chain === token.chain && p.asset === token.token,
  );
}

export function getEligibleActions(token: TokenState, positions: Position[]): ActionType[] {
  if (token.positionType === 'supply') return ['withdraw'];
  const always: ActionType[] = ['bridge', 'swap', 'deposit'];
  return loansPayableWith(token, positions).length > 0
    ? [...always, 'repay', 'repayAndWithdraw']
    : always;
}

const FEE_LABELS = { bridge: 'Sample bridge fee', swap: 'Swap fee' };

export function computeFees({ transit }: ReadySequence): {
  totalFeeUsd: number;
  feeBreakdown: { label: string; feeUsd: number }[];
} {
  const feeBreakdown = transit.flatMap((step) =>
    step.kind === 'bridge' || step.kind === 'swap'
      ? [{ label: FEE_LABELS[step.kind], feeUsd: step.feeUsd }]
      : [],
  );
  return { totalFeeUsd: feeBreakdown.reduce((sum, { feeUsd }) => sum + feeUsd, 0), feeBreakdown };
}

type SingleAction = Exclude<ActionStep, { kind: 'repayAndWithdraw' }>;

function toSingleActions(step: ActionStep): SingleAction[] {
  if (step.kind !== 'repayAndWithdraw') return [step];
  const { tokenIn, targetPositionId, tokenOut } = step;
  return [
    { kind: 'repay', tokenIn, targetPositionId },
    { kind: 'withdraw', tokenIn: tokenOut, tokenOut },
  ];
}

function actionKinds({ transit, end }: ReadySequence): SingleAction['kind'][] {
  return [...transit, end].flatMap(toSingleActions).map(({ kind }) => kind);
}

const paysGasOnTopOfItsFee = (kind: SingleAction['kind']) => kind !== 'bridge';

export function estimateGasUsd(sequence: ReadySequence): number {
  return actionKinds(sequence).filter(paysGasOnTopOfItsFee).length * SAMPLE_GAS_PER_STEP_USD;
}

/**
 * What a move adds in a day and what it costs. `null` when comparing the two rates would not
 * settle that. The gain alone is `null` when the position's own rate is unknown.
 */
export function movePayback(
  sequence: ReadySequence,
  positions: Position[],
): { dailyGainUsd: number | null; costUsd: number } | null {
  const { source, transit, end } = sequence;
  if (end.kind !== 'deposit') return null;
  if (transit.some((s) => s.kind === 'repayAndWithdraw' || s.kind === 'swap')) return null;

  const { sourcePositionId, amountUsd } = source;
  const idleWalletApy = 0;
  const currentApy = sourcePositionId
    ? positions.find((p) => p.id === sourcePositionId)?.currentApy
    : idleWalletApy;
  const targetApy = end.destination.apy;
  if (currentApy === undefined) return null;
  if (!(targetApy > 0) || !(amountUsd > 0)) return null;

  return {
    dailyGainUsd: currentApy === null ? null : dailyGain(amountUsd, currentApy, targetApy),
    costUsd: computeFees(sequence).totalFeeUsd + estimateGasUsd(sequence),
  };
}

function describeSequence(sequence: ReadySequence): string {
  const list = new Intl.ListFormat('en').format(new Set(actionKinds(sequence)));
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} ${sequence.source.token}`;
}

function findWithdrawn(
  token: TokenState,
  loan: Position | undefined,
  positions: Position[],
): Position | undefined {
  return (
    positions.find((p) => p.id === token.sourcePositionId) ??
    positions.find(
      (p) =>
        p.positionType === 'supply' &&
        p.protocol === loan?.protocol &&
        p.chain === token.chain &&
        p.asset === token.token,
    )
  );
}

function buildStep(
  step: SingleAction,
  loan: Position | undefined,
  positions: Position[],
  walletAddress: string,
): Pick<SequenceStep, 'label' | 'chain' | 'pluginId' | 'buildParams'> {
  const { token: asset, chain } = step.tokenIn;
  const amount = toTokenBaseUnits(step.tokenIn.amount, asset);
  const chainName = getChainDisplayName(chain);
  const onProtocol = (
    action: TxBuildParams['action'],
    protocol: ProtocolId,
    extraParams?: TxBuildParams['extraParams'],
  ) => ({
    chain,
    pluginId: protocol,
    buildParams: {
      action,
      protocol,
      chain,
      asset,
      amount,
      userAddress: walletAddress,
      extraParams: { isWei: true, ...extraParams },
    },
  });

  switch (step.kind) {
    case 'repay': {
      const protocol = loan?.protocol ?? 'aave';
      return {
        label: `Repay ${asset} debt to ${getProtocolDisplayName(protocol)} on ${chainName}`,
        ...onProtocol('repay', protocol),
      };
    }
    case 'withdraw': {
      const held = findWithdrawn(step.tokenIn, loan, positions);
      const protocol = held?.protocol ?? loan?.protocol ?? 'aave';
      const venue = held ? getVenueName(held) : getProtocolDisplayName(protocol);
      return {
        label: `Withdraw ${asset} from ${venue} on ${chainName}`,
        ...onProtocol('withdraw', protocol, { vaultAddress: held?.metadata.vaultAddress }),
      };
    }
    case 'bridge': {
      const toChain = step.tokenOut.chain;
      return {
        label: `Bridge ${asset} from ${chainName} to ${getChainDisplayName(toChain)}`,
        chain,
        pluginId: step.bridgeId,
        buildParams: {
          fromChain: chain,
          toChain,
          token: asset,
          amount,
          recipientAddress: walletAddress,
          slippagePercent: 0.5,
        },
      };
    }
    case 'swap': {
      const toToken = step.tokenOut.token;
      return {
        label: `Swap ${asset} for ${toToken} on ${chainName} via 1inch`,
        ...onProtocol('swap', '1inch', { toToken, feeUsd: step.feeUsd }),
      };
    }
    case 'deposit': {
      const { protocol, vaultAddress } = step.destination;
      return {
        label: `Deposit ${asset} into ${depositTargetName(step.destination)}`,
        ...onProtocol('supply', protocol, { vaultAddress }),
      };
    }
  }
}

export function buildSequencePlan(
  sequence: ReadySequence,
  walletAddress: string,
  positions: Position[],
): SequencePlan {
  const { source, transit, end } = sequence;
  const built = [...transit, end].flatMap((step, i) => {
    const loan =
      'targetPositionId' in step
        ? positions.find((p) => p.id === step.targetPositionId)
        : undefined;
    return toSingleActions(step).map((single) => ({
      id: `${single.kind}-${i + 1}`,
      ...buildStep(single, loan, positions, walletAddress),
    }));
  });

  return {
    id: crypto.randomUUID(),
    walletAddress,
    createdAt: new Date(),
    status: 'draft',
    totalCostUsd: 0,
    positionSizeUsd: source.amountUsd,
    description: describeSequence(sequence),
    steps: built.map((step, i) => ({
      ...step,
      status: 'pending',
      dependsOn: i === 0 ? [] : [built[i - 1].id],
    })),
    templateId: 'custom',
  };
}
