import { describe, expect, it } from 'vitest';
import { DEMO_POSITIONS } from '@/lib/demo/positions';
import { buildDemoPlan } from '@/lib/demo/sequencer';
import { readHeldLoan } from '@/lib/sequencer/loanSafety';
import { SAFE_TARGET_HF } from '@/lib/sequencer/templates/deleverageAave';
import { toTokenBaseUnits } from '@/lib/utils/units';
import type { Position } from '@/types/position';
import type { TemplateId } from '@/types/sequencer';
import {
  isWait,
  type TemplateParamValues,
  type VaultChoices,
  validateTemplateParams,
} from '../templateParams';

const VALID: TemplateParamValues = {
  asset: 'USDC',
  borrowAsset: 'USDC',
  collateralAsset: 'WETH',
  amount: '100',
  collateralAmount: '1',
  cycles: 2,
  fromChain: 'ethereum',
  toChain: 'arbitrum',
  fromProtocol: 'aave',
  toProtocol: 'aave',
  ptAddress: '',
  fromVault: '',
  toVault: '',
};

/** The demo loan: 42,000 USDC against 28.13 WETH ($95,000) at health factor 1.82. */
const loanOf = (values: TemplateParamValues, positions: Position[] = DEMO_POSITIONS) =>
  readHeldLoan(positions, {
    protocol: values.fromProtocol,
    chain: values.fromChain,
    borrowAsset: values.borrowAsset,
    collateralAsset: values.collateralAsset,
  });

const errorsFor = (
  template: Parameters<typeof validateTemplateParams>[0],
  overrides: Partial<TemplateParamValues> = {},
  positions?: Position[],
) => {
  const values = { ...VALID, ...overrides };
  return Object.keys(validateTemplateParams(template, values, loanOf(values, positions)));
};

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
    expect(errorsFor('repayAndWithdraw', { collateralAsset: 'WBTC', fromChain: 'base' })).toEqual([
      'collateralAsset',
    ]);
  });

  it('rejects protocols that cannot repay', () => {
    expect(errorsFor('repayAndWithdraw', { fromProtocol: 'morpho' })).toEqual(['fromProtocol']);
    expect(errorsFor('deleverageAave', { fromProtocol: 'euler' })).toEqual(['fromProtocol']);
  });

  it('checks the collateral and cycles of a deleverage', () => {
    expect(errorsFor('deleverageAave', { collateralAmount: '-1', cycles: 21 })).toEqual([
      'collateralAmount',
      'cycles',
    ]);
  });

  it('ignores fields the template does not show', () => {
    expect(errorsFor('bridgeAndDeposit', { collateralAmount: '-1', cycles: 0 })).toEqual([]);
  });
});

describe('validateTemplateParams against the held loan', () => {
  it('holds back debt templates, and only those, until the positions have loaded', () => {
    expect(Object.keys(validateTemplateParams('deleverageAave', VALID, null))).toEqual([
      'borrowAsset',
    ]);
    expect(validateTemplateParams('bridgeAndDeposit', VALID, null)).toEqual({});
  });

  it('needs a loan and collateral the user holds, no larger than they are', () => {
    expect(errorsFor('deleverageAave', { fromChain: 'arbitrum' })).toEqual(['borrowAsset']);
    expect(errorsFor('deleverageAave', { collateralAsset: 'wstETH' })).toEqual(['collateralAsset']);
    expect(errorsFor('deleverageAave', { amount: '42001' })).toEqual(['amount']);
    expect(errorsFor('deleverageAave', { collateralAmount: '28.14' })).toEqual([
      'collateralAmount',
    ]);
  });

  it('rejects withdrawing collateral the rest of the loan still needs', () => {
    const unsafe = { amount: '100', collateralAmount: '28.13' };
    expect(errorsFor('repayAndWithdraw', unsafe)).toEqual(['collateralAmount']);
    expect(errorsFor('deleverageAave', unsafe)).toEqual(['collateralAmount']);
  });

  it('rejects more cycles than the collateral can carry', () => {
    const thin = { amount: '40000', collateralAmount: '6' };
    expect(errorsFor('deleverageAave', { ...thin, cycles: 1 })).toEqual([]);
    expect(errorsFor('deleverageAave', { ...thin, cycles: 5 })).toEqual(['cycles']);
  });

  it('allows only a full repay when the loan reports no health factor', () => {
    const positions = DEMO_POSITIONS.map((p) => ({ ...p, healthFactor: undefined, metadata: {} }));
    const all = { amount: '42000', collateralAmount: '28.13' };
    expect(errorsFor('repayAndWithdraw', { amount: '100' }, positions)).toEqual(['amount']);
    expect(errorsFor('repayAndWithdraw', all, positions)).toEqual([]);
    expect(errorsFor('deleverageAave', all, positions)).toEqual(['borrowAsset']);
  });

  it('never accepts a deleverage whose steps leave the loan below the safe limit', () => {
    const price = 95_000 / 28.13;
    const threshold = (1.82 * 42_000) / 95_000;
    let accepted = 0;
    for (const amount of [100, 5_000, 21_000, 41_000, 42_000]) {
      for (const collateralAmount of [0.5, 3, 10, 20, 28.13]) {
        for (const cycles of [1, 2, 3, 7, 20]) {
          const values = {
            ...VALID,
            amount: String(amount),
            collateralAmount: String(collateralAmount),
            cycles,
          };
          const loan = loanOf(values);
          if (Object.keys(validateTemplateParams('deleverageAave', values, loan)).length > 0)
            continue;
          accepted++;
          const plan = buildDemoPlan('deleverageAave', {
            borrowAsset: 'USDC',
            collateralAsset: 'WETH',
            totalDebt: toTokenBaseUnits(values.amount, 'USDC'),
            totalCollateral: toTokenBaseUnits(values.collateralAmount, 'WETH'),
            initialHealthFactor: loan.sliceHealthFactor(amount, collateralAmount) ?? 0,
            cycles,
            protocol: 'aave',
            chain: 'ethereum',
          });
          let debt = 42_000;
          let collateral = 28.13;
          for (const { buildParams } of plan.steps) {
            if (!('action' in buildParams)) throw new Error('unexpected bridge step');
            if (buildParams.action === 'repay') debt -= Number(buildParams.amount) / 1e6;
            else collateral -= Number(buildParams.amount) / 1e18;
            const health = debt > 0.01 ? (collateral * price * threshold) / debt : Infinity;
            expect(health, JSON.stringify(values)).toBeGreaterThan(SAFE_TARGET_HF - 0.001);
          }
        }
      }
    }
    expect(accepted).toBeGreaterThan(20);
  });
});

describe('validateTemplateParams with live vaults', () => {
  const A = { address: '0xa', name: 'A' };
  const B = { address: '0xb', name: 'B' };
  const check = (
    overrides: Partial<TemplateParamValues>,
    vaults: Partial<VaultChoices> = {},
    template: TemplateId = 'crossChainRebalance',
  ) =>
    validateTemplateParams(template, { ...VALID, ...overrides }, null, {
      from: [],
      to: [],
      toFailed: false,
      ...vaults,
    });

  it('takes the only vault, and asks when there are more', () => {
    expect(check({ toProtocol: 'morpho' }, { to: [A] })).toEqual({});
    expect(check({ toProtocol: 'morpho' }, { to: [A, B] })).toEqual({ toVault: 'Choose a vault.' });
    expect(check({ toProtocol: 'morpho', toVault: '0xb' }, { to: [A, B] })).toEqual({});
  });

  it('does not accept a vault left over from another token or chain', () => {
    expect(Object.keys(check({ toProtocol: 'morpho', toVault: '0xold' }, { to: [A, B] }))).toEqual([
      'toVault',
    ]);
  });

  it('needs a vault to withdraw from', () => {
    expect(check({ fromProtocol: 'morpho' }).fromProtocol).toContain('no USDC in a Morpho vault');
    expect(check({ fromProtocol: 'morpho' }, { from: [A] })).toEqual({});
  });

  it('waits for the vaults, and says when they did not load', () => {
    expect(isWait(check({ toProtocol: 'morpho' }, { to: null }).toVault)).toBe(true);
    expect(check({ toProtocol: 'morpho' }, { toFailed: true }).toVault).toContain('did not load');
  });

  it('withholds Euler, on either side', () => {
    expect(check({ toProtocol: 'euler' }).toProtocol).toContain('Not available yet');
    expect(check({ fromProtocol: 'euler' }, {}, 'repayAndWithdraw').fromProtocol).toContain(
      'Not available yet',
    );
  });
});
