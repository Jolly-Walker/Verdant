import type { z } from 'zod';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getProtocolDisplayName, PROTOCOL_DISPLAY_MAP } from '@/lib/plugins/protocols/metadata';
import { canSplitUnwind, type HeldLoan } from '@/lib/sequencer/loanSafety';
import { SAFE_TARGET_HF } from '@/lib/sequencer/templates/deleverageAave';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken } from '@/lib/utils/formatting';
import type { TemplateId } from '@/types/sequencer';
import type { ChainId, ProtocolId } from '@/types/shared';
import { positiveAmountSchema } from './primitives';

/** Blocks the form like an error does, but it is a wait and passes by itself. */
export const READING_POSITIONS = 'Reading your positions';

export const LOADING_VAULTS = 'Loading the Morpho vaults';

/** Problems that pass by themselves, so they are not shown as errors. */
export const isWait = (message?: string) =>
  message === READING_POSITIONS || message === LOADING_VAULTS;

export interface VaultChoice {
  address: string;
  name: string;
}

/** The Morpho vaults the form can use. `null` while they load. */
export interface VaultChoices {
  /** Those the user has the asset in, on the source chain. */
  from: VaultChoice[] | null;
  /** Those that take the asset on the destination chain. */
  to: VaultChoice[] | null;
  /** The destination vaults did not load. */
  toFailed: boolean;
}

/** The chosen vault, or the only one there is. */
export function pickVault(chosen: string, choices: VaultChoice[] | null): string | undefined {
  if (choices?.length === 1) return choices[0].address;
  return choices?.find((v) => v.address === chosen)?.address;
}

/** Every field the shared template-parameter form can edit. */
export interface TemplateParamValues {
  asset: string;
  borrowAsset: string;
  collateralAsset: string;
  amount: string;
  collateralAmount: string;
  cycles: number;
  fromChain: ChainId;
  toChain: ChainId;
  fromProtocol: ProtocolId;
  toProtocol: ProtocolId;
  ptAddress: string;
  /** Morpho vault addresses, or blank until one is chosen. */
  fromVault: string;
  toVault: string;
}

export type TemplateParamErrors = Partial<Record<keyof TemplateParamValues, string>>;

/** What the form offers. Deep links can carry anything, so the values are checked against these. */
export const FORM_CHAINS: ChainId[] = ['ethereum', 'arbitrum', 'base'];
export const FORM_PROTOCOLS: ProtocolId[] = ['aave', 'morpho', 'euler'];

/** The most cycles `computeOptimalCycles` plans. */
export const MAX_CYCLES = 20;

/** Protocols whose plugin can build a repay, per template that needs one. */
const REPAY_PROTOCOLS: Partial<Record<TemplateId, ProtocolId[]>> = {
  repayAndWithdraw: ['aave', 'euler'],
  deleverageAave: ['aave'],
};

/** Whether `templateId` repays a loan, and so needs to know the one the user holds. */
export function isDebtTemplate(templateId: TemplateId): boolean {
  return templateId in REPAY_PROTOCOLS;
}

/**
 * Problems with the fields `templateId` uses, keyed by field. Empty when the form can submit.
 * `loan` is the held loan the values name, which debt templates are checked against;
 * `null` while the positions load. `vaults` is left out in the demo, which needs none.
 */
export function validateTemplateParams(
  templateId: TemplateId,
  values: TemplateParamValues,
  loan: HeldLoan | null,
  vaults?: VaultChoices,
): TemplateParamErrors {
  const errors: TemplateParamErrors = {};
  const repayProtocols = REPAY_PROTOCOLS[templateId];

  const check = (field: 'amount' | 'collateralAmount', schema: z.ZodType) => {
    const result = schema.safeParse(values[field]);
    if (!result.success) errors[field] = result.error.issues[0].message;
  };
  const checkOption = <T>(
    field: 'fromChain' | 'toChain' | 'fromProtocol' | 'toProtocol',
    options: T[],
  ) => {
    if (!options.some((o) => o === values[field]))
      errors[field] = 'Choose one of the listed options.';
  };
  const checkToken = (field: 'asset' | 'borrowAsset' | 'collateralAsset', chain: ChainId) => {
    const token = SUPPORTED_TOKENS[values[field]];
    if (token && FORM_CHAINS.includes(chain) && !token.addresses[chain]) {
      errors[field] = `${values[field]} is not available on ${getChainDisplayName(chain)}.`;
    }
  };

  const checkAvailable = (field: 'fromProtocol' | 'toProtocol') => {
    const reason = vaults && PROTOCOL_DISPLAY_MAP[values[field]]?.unavailableReason;
    if (reason) errors[field] ??= `Not available yet. ${reason}`;
  };
  const checkVault = (side: 'from' | 'to') => {
    const protocol = side === 'from' ? 'fromProtocol' : 'toProtocol';
    const vault = side === 'from' ? 'fromVault' : 'toVault';
    if (!vaults || values[protocol] !== 'morpho' || errors[protocol]) return;
    const choices = vaults[side];
    const market = getChainDisplayName(side === 'from' ? values.fromChain : values.toChain);
    if (side === 'to' && vaults.toFailed) {
      errors.toVault = 'The Morpho vaults did not load. Try again, or choose another protocol.';
    } else if (!choices) {
      errors[vault] = side === 'from' ? READING_POSITIONS : LOADING_VAULTS;
    } else if (choices.length === 0) {
      errors[protocol] =
        side === 'from'
          ? `You have no ${values.asset} in a Morpho vault on ${market}.`
          : `Verdant found no Morpho vault for ${values.asset} on ${market}.`;
    } else if (!pickVault(values[vault], choices)) {
      errors[vault] = 'Choose a vault.';
    }
  };

  check('amount', positiveAmountSchema);
  checkOption('fromChain', FORM_CHAINS);

  if (repayProtocols) {
    check('collateralAmount', positiveAmountSchema);
    checkToken('borrowAsset', values.fromChain);
    checkToken('collateralAsset', values.fromChain);
    checkOption('fromProtocol', FORM_PROTOCOLS);
    checkAvailable('fromProtocol');
    if (!errors.fromProtocol && !repayProtocols.includes(values.fromProtocol)) {
      const supported = repayProtocols.map(getProtocolDisplayName).join(' or ');
      errors.fromProtocol = `This sequence cannot repay ${getProtocolDisplayName(values.fromProtocol)} loans. Choose ${supported}.`;
    }
    if (templateId === 'deleverageAave' && !(values.cycles >= 1 && values.cycles <= MAX_CYCLES)) {
      errors.cycles = `Enter between 1 and ${MAX_CYCLES} cycles.`;
    }
    if (Object.keys(errors).length > 0) return errors;
    if (!loan) return { borrowAsset: READING_POSITIONS };
    return checkLoan(templateId, values, loan);
  }

  checkToken('asset', values.fromChain);
  checkToken('asset', values.toChain);
  checkOption('toChain', FORM_CHAINS);
  if (templateId !== 'exitPendle') {
    checkOption('toProtocol', FORM_PROTOCOLS);
    checkAvailable('toProtocol');
    checkVault('to');
  }
  if (templateId === 'crossChainRebalance') {
    checkOption('fromProtocol', FORM_PROTOCOLS);
    checkAvailable('fromProtocol');
    checkVault('from');
    if (values.fromChain === values.toChain && values.fromProtocol === values.toProtocol) {
      errors.toProtocol = 'The funds are already there. Choose another protocol or chain.';
    }
  }
  return errors;
}

/** Keeps a repay-and-withdraw inside what the user holds and above the liquidation floor. */
function checkLoan(
  templateId: TemplateId,
  values: TemplateParamValues,
  loan: HeldLoan,
): TemplateParamErrors {
  const market = `${getProtocolDisplayName(values.fromProtocol)} on ${getChainDisplayName(values.fromChain)}`;
  const { debt, collateral } = loan;
  if (!debt) return { borrowAsset: `You have no ${values.borrowAsset} loan on ${market}.` };
  if (!collateral) {
    return { collateralAsset: `You have not supplied ${values.collateralAsset} to ${market}.` };
  }

  const repay = Number(values.amount);
  const withdraw = Number(values.collateralAmount);
  if (repay > debt.amount) {
    return { amount: `You owe ${formatToken(debt.amount)} ${debt.asset}.` };
  }
  if (withdraw > collateral.amount) {
    return {
      collateralAmount: `You have supplied ${formatToken(collateral.amount)} ${collateral.asset}.`,
    };
  }

  const after = loan.healthFactorAfter(repay, withdraw);
  if (after === undefined) {
    return {
      amount: `This loan reports no health factor, so repay all ${formatToken(debt.amount)} ${debt.asset}.`,
    };
  }
  if (after < SAFE_TARGET_HF) {
    return {
      collateralAmount: `This would leave the loan at a health factor of ${Math.max(0, after).toFixed(2)}, below the safe limit of ${SAFE_TARGET_HF}. Repay more or withdraw less.`,
    };
  }

  if (templateId === 'deleverageAave') {
    const slice = loan.sliceHealthFactor(repay, withdraw);
    if (slice === undefined) return { borrowAsset: 'This loan reports no health factor.' };
    if (!canSplitUnwind(slice, values.cycles)) {
      return { cycles: 'Too little collateral to split into this many cycles. Use fewer.' };
    }
  }
  return {};
}
