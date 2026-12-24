import { BRIDGE_DISPLAY_MAP } from '@/lib/plugins/bridges/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent, formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import { getEligibleActions } from './logic';
import { PALETTE_METADATA } from './palette';
import type {
  ActionStep,
  ActionType,
  BuilderStep,
  ReadySequence,
  SourceStep,
  TokenState,
  TransitStep,
  UnsetStep,
} from './types';

/** Every step that has a place on the trail. */
export type PlacedStep = SourceStep | UnsetStep | ActionStep;

export type Place = {
  title: string;
  lines: string[];
  /** `unset` still needs a choice; `invalid` has one that cannot be used. */
  state: 'set' | 'unset' | 'invalid';
};

export function actionOf(step: UnsetStep | ActionStep): ActionType {
  return step.kind === 'unset' ? step.action : step.kind;
}

export function isTransit(step: BuilderStep): step is TransitStep {
  return 'tokenIn' in step && 'tokenOut' in step;
}

export function isPaletteOpen(steps: BuilderStep[]): boolean {
  return steps.length > 0 && steps[steps.length - 1].kind === 'action-select';
}

/** The token a next step can act on, if this one leaves any. */
export function stepOutputToken(step: BuilderStep): TokenState | null {
  return 'tokenOut' in step && step.tokenOut && step.tokenOut.amount > 0 ? step.tokenOut : null;
}

export function formatTokenAmount({ amount, token }: TokenState): string {
  return `${formatToken(amount)} ${token}`;
}

function describeSource(token: TokenState | null): Place {
  if (!token) return { title: 'Source', lines: ['Choose what to move'], state: 'unset' };
  if (!(token.amount > 0)) {
    return { title: token.token, lines: ['Enter an amount you hold'], state: 'invalid' };
  }
  const held = token.positionType === 'supply' ? 'supplied' : 'in your wallet';
  return {
    title: formatTokenAmount(token),
    lines: [`${formatUsd(token.amountUsd)} ${held}`, `On ${getChainDisplayName(token.chain)}`],
    state: 'set',
  };
}

function describeAction(step: ActionStep): Omit<Place, 'state'> {
  const { label } = PALETTE_METADATA[step.kind];
  switch (step.kind) {
    case 'deposit':
      return {
        title: label,
        lines: [step.destination.displayName, `Earns ${formatPercent(step.destination.apy)}`],
      };
    case 'repay':
    case 'withdraw':
      return {
        title: `${label} ${step.tokenIn.token}`,
        lines: [`On ${getChainDisplayName(step.tokenIn.chain)}`],
      };
    case 'repayAndWithdraw':
      return { title: label, lines: [`Frees ${formatTokenAmount(step.tokenOut)}`] };
    case 'bridge':
      return {
        title: `${label} to ${getChainDisplayName(step.tokenOut.chain)}`,
        lines: [
          `${BRIDGE_DISPLAY_MAP[step.bridgeId].displayName}, ${formatUsd(step.feeUsd)}`,
          'Sample quote',
        ],
      };
    case 'swap':
      return {
        title: `${label} to ${step.tokenOut.token}`,
        lines: [`${formatUsd(step.feeUsd)} estimated fee`],
      };
  }
}

/** What a step's place says. One that is not `set` says what it needs in its first line. */
export function describePlace(step: PlacedStep): Place {
  if (step.kind === 'source') return describeSource(step.tokenOut);
  const { label, missing } = PALETTE_METADATA[actionOf(step)];
  if (step.kind === 'unset') return { title: label, lines: [missing], state: 'unset' };
  if (isTransit(step) && !stepOutputToken(step)) {
    return { title: label, lines: ['Nothing is left after the fee'], state: 'invalid' };
  }
  return { ...describeAction(step), state: 'set' };
}

export type StepsCheck = { ready: ReadySequence; missing: null } | { ready: null; missing: string };

export function checkSteps(steps: BuilderStep[]): StepsCheck {
  for (const step of steps) {
    if (step.kind === 'action-select') continue;
    const { state, lines } = describePlace(step);
    if (state !== 'set') return { ready: null, missing: lines[0] };
  }
  const [source, ...middle] = steps;
  const end = middle.pop();
  if (
    source?.kind === 'source' &&
    source.tokenOut &&
    middle.every(isTransit) &&
    (end?.kind === 'deposit' || end?.kind === 'repay')
  ) {
    return { ready: { source: source.tokenOut, transit: middle, end }, missing: null };
  }
  return { ready: null, missing: 'End with a deposit or a repayment' };
}

export function positionToken(pos: Position, amount = pos.amount): TokenState {
  return {
    token: pos.asset,
    chain: pos.chain,
    amount,
    amountUsd: pos.amount > 0 ? (pos.amountUsd * amount) / pos.amount : 0,
    sourcePositionId: pos.positionType === 'wallet' ? undefined : pos.id,
    positionType: pos.positionType === 'supply' ? 'supply' : 'wallet',
  };
}

/** The holding that repays `loan` in the fewest steps, then the largest. */
function findRepaySource(loan: Position, positions: Position[]): Position | undefined {
  const stepsSaved = (p: Position) =>
    (p.chain === loan.chain ? 2 : 0) + (p.positionType === 'wallet' ? 1 : 0);
  return positions
    .filter(
      (p) =>
        p.asset === loan.asset &&
        (p.positionType === 'wallet' || p.positionType === 'supply') &&
        p.amount > 0,
    )
    .sort((a, b) => stepsSaved(b) - stepsSaved(a) || b.amountUsd - a.amountUsd)[0];
}

export function initialSteps(positions: Position[], positionId?: string): BuilderStep[] {
  const opened = positions.find((p) => p.id === positionId);
  const loan = opened?.positionType === 'borrow' ? opened : undefined;
  const holding = loan ? findRepaySource(loan, positions) : opened;
  if (!holding) return [{ kind: 'source', tokenOut: null }];

  const tokenOut = positionToken(
    holding,
    loan ? Math.min(holding.amount, loan.amount) : holding.amount,
  );
  const source: SourceStep = { kind: 'source', tokenOut };
  if (loan && getEligibleActions(tokenOut, [loan]).includes('repay')) {
    return [source, { kind: 'repay', tokenIn: tokenOut, targetPositionId: loan.id }];
  }
  return commitStep([], 0, source);
}

function replaceFrom(steps: BuilderStep[], idx: number, step: BuilderStep): BuilderStep[] {
  return [...steps.slice(0, idx), step];
}

export function commitStep(steps: BuilderStep[], idx: number, step: BuilderStep): BuilderStep[] {
  const tokenIn = stepOutputToken(step);
  const updated = replaceFrom(steps, idx, step);
  return tokenIn ? [...updated, { kind: 'action-select', tokenIn }] : updated;
}

export function appendStepOfKind(steps: BuilderStep[], action: ActionType): BuilderStep[] {
  const trailing = steps[steps.length - 1];
  if (trailing?.kind !== 'action-select') return steps;
  const { tokenIn } = trailing;
  return replaceFrom(steps, steps.length - 1, { kind: 'unset', action, tokenIn });
}

export function resetStepAt(steps: BuilderStep[], idx: number): BuilderStep[] {
  const step = steps[idx];
  if (step.kind === 'source' || step.kind === 'action-select') return steps;
  const { tokenIn } = step;
  return replaceFrom(steps, idx, { kind: 'unset', action: actionOf(step), tokenIn });
}

export function removeStepAt(steps: BuilderStep[], idx: number): BuilderStep[] {
  if (idx <= 0 || idx >= steps.length) return steps;
  if (steps[idx].kind === 'action-select') return steps;
  return commitStep(steps, idx - 1, steps[idx - 1]);
}
