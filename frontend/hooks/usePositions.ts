'use client';

import { createContext, useContext } from 'react';
import type { PortfolioTotals } from '@/lib/utils/portfolio';
import type { Position } from '@/types/position';

export interface PositionsState {
  positions: Position[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
  totals: PortfolioTotals;
}

export const PositionsContext = createContext<PositionsState | null>(null);

export function usePositions(): PositionsState {
  const shared = useContext(PositionsContext);
  if (shared === null) {
    throw new Error('usePositions must be rendered inside a PositionsProvider');
  }
  return shared;
}
