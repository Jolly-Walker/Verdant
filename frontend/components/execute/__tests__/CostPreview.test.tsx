/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CostPreviewResult } from '@/types/quote';
import { CostPreview } from '../CostPreview';

afterEach(cleanup);

function show(rates: Partial<CostPreviewResult>) {
  const result: CostPreviewResult = {
    steps: [],
    totalCostUsd: 3.5,
    totalGasUsd: 2.6,
    totalBridgeFeeUsd: 0.9,
    totalSlippageUsd: 0,
    currentApyDecimal: 0.042,
    targetApyDecimal: 0.068,
    netUpliftDecimal: 0.026,
    dailyYieldGainUsd: (180_000 * 0.026) / 365,
    breakEvenDays: 0.273,
    targetUtilisationDecimal: null,
    quoteFetchedAt: new Date(),
    warnings: [],
    ...rates,
  };
  render(
    <CostPreview
      result={result}
      plannedTotalUsd={12}
      isLoading={false}
      error={null}
      staleStepIds={new Set()}
      expiredStepIds={new Set()}
      onRefetch={() => {}}
    />,
  );
}

it('says when the cost is earned back and what follows', () => {
  show({});
  expect(screen.getByText('in about 7 hours')).toBeTruthy();
  for (const gain of ['+$387', '+$1,167', '+$4,677']) expect(screen.getByText(gain)).toBeTruthy();
});

it('says a move to a lower rate never earns its cost back', () => {
  show({ targetApyDecimal: 0.041, dailyYieldGainUsd: -0.4932 });
  expect(screen.getByText('Never')).toBeTruthy();
  expect(screen.getByText('-$18.50')).toBeTruthy();
});

it('claims nothing when the rates were not looked up', () => {
  show({ currentApyDecimal: null, targetApyDecimal: null, dailyYieldGainUsd: null });
  expect(screen.getByText('$3.50')).toBeTruthy();
  expect(screen.queryByText('Breaks even')).toBeNull();
  expect(screen.queryByText(/not available/)).toBeNull();
});

it('says so when only the current rate is unknown', () => {
  show({
    currentApyDecimal: null,
    netUpliftDecimal: null,
    dailyYieldGainUsd: null,
    breakEvenDays: null,
  });
  expect(screen.getByText(/The rate you earn now is not available/)).toBeTruthy();
  expect(screen.queryByText('Breaks even')).toBeNull();
  expect(screen.queryByText('0.00%')).toBeNull();
});

it('compares with a real zero rate', () => {
  show({ currentApyDecimal: 0, netUpliftDecimal: 0.068 });
  expect(screen.getByText('Breaks even')).toBeTruthy();
  expect(screen.getByText('0.00%')).toBeTruthy();
});

it('says a stored total is an estimate from when the plan was made', () => {
  const onRefetch = vi.fn();
  const notLoaded = (plannedTotalUsd: number) => (
    <CostPreview
      result={null}
      plannedTotalUsd={plannedTotalUsd}
      isLoading={false}
      error="Request failed"
      staleStepIds={new Set()}
      expiredStepIds={new Set()}
      onRefetch={onRefetch}
    />
  );
  const { rerender } = render(notLoaded(12));
  expect(screen.getByRole('status').textContent).toContain(
    'The current costs did not load. When you made this plan, its total cost was estimated at $12.00.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Load costs again' }));
  expect(onRefetch).toHaveBeenCalledTimes(1);

  rerender(notLoaded(0)); // no estimate was stored, so there is no figure to show
  expect(screen.getByRole('status').textContent).not.toContain('$');
});
