import { z } from 'zod';
import type { BridgeQuoteParams, TxBuildParams } from '@/types/shared';
import { chainSchema, slippagePercentSchema } from './primitives';

const bridgeParamsSchema = z.looseObject({
  fromChain: chainSchema,
  toChain: chainSchema,
  token: z.string(),
  amount: z.string(),
  recipientAddress: z.string(),
  slippagePercent: slippagePercentSchema,
  feeUsd: z.number().optional(),
}) satisfies z.ZodType<BridgeQuoteParams>;

const txParamsSchema = z.looseObject({
  action: z.enum(['supply', 'withdraw', 'borrow', 'repay', 'stake', 'unstake', 'claim', 'swap']),
  protocol: z.string(),
  chain: chainSchema,
  asset: z.string(),
  amount: z.string(),
  userAddress: z.string(),
  extraParams: z.record(z.string(), z.unknown()).optional(),
}) satisfies z.ZodType<TxBuildParams>;

export const buildParamsSchema = z.union([bridgeParamsSchema, txParamsSchema], {
  error: 'Invalid step configuration',
});
