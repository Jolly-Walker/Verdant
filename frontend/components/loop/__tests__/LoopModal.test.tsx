/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Position } from '@/types/position';
import { LoopModal } from '../LoopModal';

const push = vi.fn();
const createPlan = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/useSequencer', () => ({ useSequencer: () => ({ createPlan }) }));

const position = (fields: Partial<Position>): Position => ({
  id: 'p',
  protocol: 'aave',
  chain: 'ethereum',
  asset: 'USDC',
  assetAddress: '0x1',
  amount: 1,
  amountUsd: 1,
  currentApy: 0.05,
  positionType: 'supply',
  priceUsd: 1,
  claimableRewards: [],
  metadata: {},
  ...fields,
});
const DEBT = position({
  positionType: 'borrow',
  amount: 42000.5,
  amountUsd: 42000,
  healthFactor: 1.1,
});
const COLLATERAL = position({ asset: 'WETH', amount: 20, amountUsd: 60000 });
const USDC_COLLATERAL = position({ amount: 60000, amountUsd: 60000 });
const USDC_ON_ETHEREUM = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const inWallet = (amount: number, fields: Partial<Position> = {}) =>
  position({
    protocol: 'wallet',
    positionType: 'wallet',
    assetAddress: USDC_ON_ETHEREUM,
    amount,
    amountUsd: amount,
    ...fields,
  });

const onClose = vi.fn();
const show = (debt: Position, collateral?: Position, held: Position[] = []) =>
  render(<LoopModal onClose={onClose} debt={debt} collateral={collateral} positions={held} />);
const offered = () =>
  [...screen.getByLabelText<HTMLSelectElement>('Repay and withdraw in').options].map((o) =>
    Number(o.value),
  );
const submit = () => screen.getByRole('button', { name: 'Review unwind plan' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(cleanup);

it('unwinds the whole debt against the whole collateral, in base units', async () => {
  createPlan.mockResolvedValue({ id: 'plan' });
  show(DEBT, COLLATERAL);
  const cycles = screen.getByLabelText<HTMLSelectElement>('Repay and withdraw in');
  expect(cycles.value).toBe('1');
  fireEvent.change(cycles, { target: { value: '3' } });
  fireEvent.click(submit());
  await waitFor(() => expect(push).toHaveBeenCalledWith('/sequence/plan'));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(createPlan.mock.calls).toEqual([
    [
      'deleverageAave',
      expect.objectContaining({
        borrowAsset: 'USDC',
        collateralAsset: 'WETH',
        totalDebt: '42000500000',
        totalCollateral: '20000000000000000000',
        totalDebtUsd: 42000,
        totalCollateralUsd: 60000,
        initialHealthFactor: 1.1,
        cycles: 3,
        protocol: 'aave',
        chain: 'ethereum',
        amountUsd: 42000,
      }),
    ],
  ]);
});

it.each([
  [{ currentApy: 0.05, borrowApy: 0.061 }, 'The debt costs 6.10% a year and is backed by 20 WETH'],
  [{ currentApy: 0 }, 'The debt costs 0.00% a year and is backed by 20 WETH'],
  [{ currentApy: null }, 'The rate on this debt is not available. It is backed by 20 WETH'],
])('says what the debt costs, or that its rate is unknown: %o', (rates, words) => {
  show({ ...DEBT, ...rates }, COLLATERAL);
  expect(document.body.textContent).toContain(words);
});

it('says what is kept once the debt is repaid', () => {
  show(DEBT, COLLATERAL);
  expect(screen.getByText('You keep, about').nextSibling?.textContent).toBe('6 WETH');
  expect(document.body.textContent).toContain('is the difference, $18,000 at');
});

it('starts at the fewest cycles the wallet can pay for when withdrawals fund the next repayment', () => {
  show(DEBT, USDC_COLLATERAL, [inWallet(10000)]);
  expect(offered()).toEqual([5, 6, 7, 8, 9, 10]);
  expect(document.body.textContent).toContain('holds 10,000 USDC, so at least 5 cycles are needed');
  expect(screen.queryByRole('alert')).toBeNull();
});

it.each([COLLATERAL, USDC_COLLATERAL])('needs one cycle when the wallet holds the debt', (c) => {
  show(DEBT, c, [inWallet(42000.5)]);
  expect(offered()[0]).toBe(1);
  expect(document.body.textContent).toContain('One cycle is enough');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says that more cycles do not help when the collateral cannot repay the debt', () => {
  show(DEBT, COLLATERAL, [inWallet(10000)]);
  expect(offered()).toHaveLength(10);
  const warning = screen.getByRole('alert').textContent;
  expect(warning).toContain('holds 10,000 USDC');
  expect(warning).toContain('WETH you withdraw cannot repay USDC');
  expect(submit()).toHaveProperty('disabled', false);
});

it.each([
  ['nothing', []],
  ['the token on another chain', [inWallet(50000, { chain: 'base' })]],
  ['another token with the same name', [inWallet(50000, { assetAddress: '0xbad' })]],
  ['the token in a protocol', [inWallet(50000, { protocol: 'aave', positionType: 'supply' })]],
])('does not count %s as money to repay with', (_, held) => {
  show(DEBT, USDC_COLLATERAL, held);
  expect(screen.getByRole('alert').textContent).toContain('holds 0 USDC');
});

it.each([
  ['there is no collateral', DEBT, undefined, /No supply was found/],
  [
    'the health factor is unknown',
    { ...DEBT, healthFactor: undefined },
    COLLATERAL,
    /health factor/,
  ],
  [
    'the health factor is not a number',
    { ...DEBT, healthFactor: Number.NaN },
    COLLATERAL,
    /size safe/,
  ],
  ['the debt is an unknown token', { ...DEBT, asset: 'XYZ' }, COLLATERAL, /metadata for XYZ/],
  ['the collateral is an unknown token', DEBT, { ...COLLATERAL, asset: 'ABC' }, /metadata for ABC/],
])('does not unwind when %s', (_, debt, collateral, reason) => {
  show(debt, collateral);
  expect(screen.getByRole('alert').textContent).toMatch(reason);
  fireEvent.click(submit());
  expect(createPlan).not.toHaveBeenCalled();
});

it('stays open and says why when the plan could not be made', async () => {
  createPlan.mockRejectedValue(new Error('Prices are down'));
  show(DEBT, COLLATERAL);
  fireEvent.click(submit());
  expect(await screen.findByText('Prices are down')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
});
