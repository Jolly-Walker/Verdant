import { describe, expect, it } from 'vitest';
import { type TemplateParamValues, validateTemplateParams } from '../templateParams';

const VALID: TemplateParamValues = {
  asset: 'USDC',
  borrowAsset: 'USDC',
  collateralAsset: 'wstETH',
  amount: '100',
  collateralAmount: '1',
  healthFactor: 2.5,
  cycles: 2,
  fromChain: 'ethereum',
  toChain: 'arbitrum',
  fromProtocol: 'aave',
  toProtocol: 'aave',
  ptAddress: '',
};

const errorsFor = (
  template: Parameters<typeof validateTemplateParams>[0],
  overrides: Partial<TemplateParamValues> = {},
) => Object.keys(validateTemplateParams(template, { ...VALID, ...overrides }));

describe('validateTemplateParams', () => {
  it.each([
    'bridgeAndDeposit',
    'crossChainRebalance',
    'repayAndWithdraw',
    'deleverageAave',
  ] as const)('accepts valid %s parameters', (template) => {
    expect(errorsFor(template)).toEqual([]);
  });

  it.each(['-5', '0', '0.00', '', 'abc', '1e3', '1.2.3'])('rejects the amount "%s"', (amount) => {
    expect(errorsFor('bridgeAndDeposit', { amount })).toEqual(['amount']);
  });

  it.each(['0.5', '.5', '5.', '1000'])('accepts the amount "%s"', (amount) => {
    expect(errorsFor('bridgeAndDeposit', { amount })).toEqual([]);
  });

  it('rejects a rebalance to the place the funds are already in', () => {
    expect(errorsFor('crossChainRebalance', { toChain: 'ethereum' })).toEqual(['toProtocol']);
  });

  it('accepts a rebalance that changes only the protocol', () => {
    expect(errorsFor('crossChainRebalance', { toChain: 'ethereum', toProtocol: 'morpho' })).toEqual(
      [],
    );
  });

  it('rejects chains and protocols that did not come from the form', () => {
    const forged = { fromChain: 'dogecoin', toProtocol: 'ponzi' } as unknown as TemplateParamValues;
    expect(errorsFor('crossChainRebalance', forged)).toEqual(['fromChain', 'toProtocol']);
  });

  it('rejects a token that does not exist on the chosen chain', () => {
    const wbtc = { collateralAsset: 'WBTC' };
    expect(errorsFor('repayAndWithdraw', { ...wbtc, fromChain: 'base' })).toEqual([
      'collateralAsset',
    ]);
    expect(errorsFor('repayAndWithdraw', { ...wbtc, fromChain: 'arbitrum' })).toEqual([]);
  });

  it('rejects protocols that cannot repay', () => {
    expect(errorsFor('repayAndWithdraw', { fromProtocol: 'morpho' })).toEqual(['fromProtocol']);
    expect(errorsFor('repayAndWithdraw', { fromProtocol: 'euler' })).toEqual([]);
    expect(errorsFor('deleverageAave', { fromProtocol: 'euler' })).toEqual(['fromProtocol']);
  });

  it('checks the collateral, health factor and cycles of a deleverage', () => {
    expect(
      errorsFor('deleverageAave', { collateralAmount: '-1', healthFactor: -1, cycles: 21 }),
    ).toEqual(['collateralAmount', 'healthFactor', 'cycles']);
  });

  it('ignores fields the template does not show', () => {
    expect(errorsFor('bridgeAndDeposit', { collateralAmount: '-1', cycles: 0 })).toEqual([]);
  });
});
