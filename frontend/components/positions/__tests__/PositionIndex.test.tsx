/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { mockPositions } from '@/lib/sequenceBuilder/__tests__/fixtures';
import { PositionDetail } from '../PositionDetail';
import { PositionIndex } from '../PositionIndex';

afterEach(cleanup);

function show(currentApy: number | null) {
  const position = { ...mockPositions[0], currentApy };
  render(
    <>
      <PositionIndex positions={[position]} onChoose={() => {}} />
      <PositionDetail
        position={position}
        chainName="Arbitrum One"
        backing={[]}
        debts={[]}
        claim={{ isSimulating: false, isSigning: false, error: null }}
        isBusy={false}
        onClaim={() => {}}
        onAct={() => {}}
        onBuild={() => {}}
      />
    </>,
  );
}

it('says an unknown rate is not available, in the list and the detail', () => {
  show(null);
  expect(screen.getByText('rate not available')).toBeTruthy();
  expect(screen.getByText('Rate not available')).toBeTruthy();
  expect(document.body.textContent).not.toContain('%');
});

it('shows a real zero as 0%', () => {
  show(0);
  expect(screen.getByText('earns 0.00%')).toBeTruthy();
  expect(screen.getByText('0.00% a year')).toBeTruthy();
});
