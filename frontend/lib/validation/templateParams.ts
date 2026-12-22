import type { z } from 'zod';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { TemplateId } from '@/types/sequencer';
import type { ChainId, ProtocolId } from '@/types/shared';
import { positiveAmountSchema } from './primitives';

/** Every field the shared template-parameter form can edit. */
export interface TemplateParamValues {
  asset: string;
  borrowAsset: string;
  collateralAsset: string;
  amount: string;
  collateralAmount: string;
  healthFactor: number;
  cycles: number;
  fromChain: ChainId;
  toChain: ChainId;
  fromProtocol: ProtocolId;
  toProtocol: ProtocolId;
  ptAddress: string;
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

/** Problems with the fields `templateId` uses, keyed by field. Empty when the form can submit. */
export function validateTemplateParams(
  templateId: TemplateId,
  values: TemplateParamValues,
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

  check('amount', positiveAmountSchema);
  checkOption('fromChain', FORM_CHAINS);

  if (repayProtocols) {
    check('collateralAmount', positiveAmountSchema);
    checkToken('borrowAsset', values.fromChain);
    checkToken('collateralAsset', values.fromChain);
    checkOption('fromProtocol', FORM_PROTOCOLS);
    if (!errors.fromProtocol && !repayProtocols.includes(values.fromProtocol)) {
      const supported = repayProtocols.map(getProtocolDisplayName).join(' or ');
      errors.fromProtocol = `This sequence cannot repay ${getProtocolDisplayName(values.fromProtocol)} loans. Choose ${supported}.`;
    }
    if (!(values.healthFactor > 0)) {
      errors.healthFactor = 'Enter a health factor greater than 0.';
    }
    if (templateId === 'deleverageAave' && !(values.cycles >= 1 && values.cycles <= MAX_CYCLES)) {
      errors.cycles = `Enter between 1 and ${MAX_CYCLES} cycles.`;
    }
    return errors;
  }

  checkToken('asset', values.fromChain);
  checkToken('asset', values.toChain);
  checkOption('toChain', FORM_CHAINS);
  if (templateId !== 'exitPendle') checkOption('toProtocol', FORM_PROTOCOLS);
  if (templateId === 'crossChainRebalance') {
    checkOption('fromProtocol', FORM_PROTOCOLS);
    if (values.fromChain === values.toChain && values.fromProtocol === values.toProtocol) {
      errors.toProtocol = 'The funds are already there. Choose another protocol or chain.';
    }
  }
  return errors;
}
