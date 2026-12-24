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

const onClose = vi.fn();
const show = (debt: Position, collateral?: Position) =>
  render(<LoopModal isOpen onClose={onClose} position={debt} collateralPosition={collateral} />);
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
  const fewest = Number(cycles.options[0].value);
  expect(cycles.options).toHaveLength(11 - fewest);
  expect(cycles.value).toBe(String(fewest));
  fireEvent.change(cycles, { target: { value: String(fewest + 2) } });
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
        cycles: fewest + 2,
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
