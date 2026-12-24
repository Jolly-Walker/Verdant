import type { TemplateId } from '@/types/sequencer';

export const TEMPLATE_REGISTRY: Record<
  Exclude<TemplateId, 'custom'>,
  {
    id: Exclude<TemplateId, 'custom'>;
    displayName: string;
    description: string;
  }
> = {
  bridgeAndDeposit: {
    id: 'bridgeAndDeposit',
    displayName: 'Bridge & Deposit',
    description: 'Bridge an asset to another chain and deposit it into a protocol.',
  },
  repayAndWithdraw: {
    id: 'repayAndWithdraw',
    displayName: 'Repay & Withdraw',
    description: 'Repay a borrow and withdraw the collateral on the same chain.',
  },
  crossChainRebalance: {
    id: 'crossChainRebalance',
    displayName: 'Cross-Chain Rebalance',
    description: 'Withdraw an asset, bridge it, and deposit it into a protocol on another chain.',
  },
  deleverageAave: {
    id: 'deleverageAave',
    displayName: 'De-leverage Aave Loop',
    description: 'Compute optimal repay/withdraw cycles to unwind a leveraged position.',
  },
  exitPendle: {
    id: 'exitPendle',
    displayName: 'Exit Pendle',
    description: 'Redeem PT/YT and move proceeds to another protocol or chain.',
  },
};

export function getTemplateDisplayName(templateId: TemplateId): string {
  return templateId === 'custom' ? 'Custom' : TEMPLATE_REGISTRY[templateId].displayName;
}

export * from './bridgeAndDeposit';
export * from './crossChainRebalance';
export * from './deleverageAave';
export * from './exitPendle';
export * from './repayAndWithdraw';
