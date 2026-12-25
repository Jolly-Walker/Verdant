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

const READING_POSITIONS = 'Reading your positions';

const LOADING_VAULTS = 'Loading the Morpho vaults';

export const isWait = (message?: string) =>
  message === READING_POSITIONS || message === LOADING_VAULTS;

interface VaultChoice {
  address: string;
  name: string;
  /** DefiLlama's id for its pool. */
  poolId?: string;
}

/** `null` while they load. */
export interface VaultChoices {
  from: VaultChoice[] | null;
  to: VaultChoice[] | null;
  toFailed: boolean;
}

export function pickVault(chosen: string, choices: VaultChoice[] | null): string | undefined {
  if (choices?.length === 1) return choices[0].address;
  return choices?.find((v) => v.address === chosen)?.address;
}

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
  fromVault: string;
  toVault: string;
}

export type TemplateParamErrors = Partial<Record<keyof TemplateParamValues, string>>;

const VAULT_SIDES = {
  from: {
    protocol: 'fromProtocol',
    vault: 'fromVault',
    chain: 'fromChain',
    waiting: READING_POSITIONS,
    none: (asset: string, chain: string) => `You have no ${asset} in a Morpho vault on ${chain}.`,
  },
  to: {
    protocol: 'toProtocol',
    vault: 'toVault',
    chain: 'toChain',
    waiting: LOADING_VAULTS,
    none: (asset: string, chain: string) =>
      `Verdant found no Morpho vault for ${asset} on ${chain}.`,
  },
} as const;

export const FORM_CHAINS: ChainId[] = ['ethereum', 'arbitrum', 'base'];
export const FORM_PROTOCOLS: ProtocolId[] = ['aave', 'morpho', 'euler'];

export const MAX_CYCLES = 20;

const REPAY_PROTOCOLS: Partial<Record<TemplateId, ProtocolId[]>> = {
  repayAndWithdraw: ['aave', 'euler'],
  deleverageAave: ['aave'],
};

export function isDebtTemplate(templateId: TemplateId): boolean {
  return templateId in REPAY_PROTOCOLS;
}

/** `loan` is `null` while the positions load. The demo needs no vaults, so it leaves them out. */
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
    const { protocol, vault, chain, waiting, none } = VAULT_SIDES[side];
    if (!vaults || values[protocol] !== 'morpho' || errors[protocol]) return;
    const choices = vaults[side];
    if (side === 'to' && vaults.toFailed) {
      errors.toVault = 'The Morpho vaults did not load. Try again, or choose another protocol.';
    } else if (!choices) {
      errors[vault] = waiting;
    } else if (choices.length === 0) {
      errors[protocol] = none(values.asset, getChainDisplayName(values[chain]));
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
