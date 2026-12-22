import Link from 'next/link';
import type { ReactNode } from 'react';
import { BigFigure } from '@/components/ui/BigFigure';
import { Spinner } from '@/components/ui/Spinner';
import type { PortfolioTotals } from '@/lib/utils/portfolio';
import type { Position } from '@/types/position';
import { canHarvest, isDebt, money, rewardsUsd } from './describe';

interface TotalsProps {
  positions: Position[];
  totals: PortfolioTotals;
  /** `unknown` when nothing has ever loaded. Only `known` may print a figure. */
  state: 'loading' | 'unknown' | 'known';
  /** On screen next to the totals with its own buttons, so they are not repeated here. */
  shown?: Position;
  isClaiming: boolean;
  onClaim: (position: Position) => void;
  onRepay: (debt: Position) => void;
  onShowDebts: () => void;
}

/** What it all comes to, and the two jobs that should never need hunting for. */
export function Totals({
  positions,
  totals,
  state,
  shown,
  isClaiming,
  onClaim,
  onRepay,
  onShowDebts,
}: TotalsProps) {
  const debts = positions.filter(isDebt);
  const claims = positions.filter(canHarvest);
  const claimUsd = claims.reduce((sum, p) => sum + rewardsUsd(p), 0);
  const onlyDebt = debts.length === 1 ? debts[0] : undefined;
  const onlyClaim = claims.length === 1 ? claims[0] : undefined;

  const act = 'btn btn-sm max-lg:btn-secondary lg:btn-quiet';
  const actions: ReactNode[] = [];
  if (onlyDebt && onlyDebt !== shown) {
    actions.push(
      <button key="repay" type="button" className={act} onClick={() => onRepay(onlyDebt)}>
        Repay {money(onlyDebt.amountUsd)}
      </button>,
    );
  } else if (debts.length > 1) {
    actions.push(
      <button key="repay" type="button" className={act} onClick={onShowDebts}>
        See {debts.length} debts
      </button>,
    );
  }
  if (onlyClaim && onlyClaim !== shown) {
    actions.push(
      <button
        key="harvest"
        type="button"
        className={act}
        disabled={isClaiming}
        onClick={() => onClaim(onlyClaim)}
      >
        Harvest {money(claimUsd)}
      </button>,
    );
  } else if (claims.length > 1) {
    actions.push(
      <Link key="harvest" href="/harvest" className={act}>
        Harvest {money(claimUsd)}
      </Link>,
    );
  }

  return (
    <div className="flex flex-col gap-x-3 gap-y-4 px-3 lg:flex-row lg:items-end">
      <div className="min-w-0 flex-1">
        <h1 className="text-[15px] font-medium text-lichen-soft">Net value</h1>
        {state === 'known' ? (
          <>
            <BigFigure max={60}>{money(totals.netUsd)}</BigFigure>
            <p className="mt-1 text-[15px] text-lichen-soft">
              <Amount>{totals.assetsUsd}</Amount> in assets
              {totals.debtUsd > 0 && (
                <>
                  , <Amount owed>{totals.debtUsd}</Amount> in debt
                </>
              )}
              {totals.rewardsUsd > 1 && (
                <>
                  , <Amount>{totals.rewardsUsd}</Amount> claimable
                </>
              )}
            </p>
          </>
        ) : (
          <div
            role="status"
            // Loading holds the room the figure and its buttons will need.
            className={`flex items-start gap-3 pt-3 text-[19px] font-semibold ${state === 'loading' ? 'min-h-[160px] lg:min-h-[109px] min-[1440px]:min-h-[87px]' : ''}`}
          >
            {state === 'loading' && <Spinner size="sm" />}
            {state === 'loading' ? 'Loading your positions' : 'Not known'}
          </div>
        )}
      </div>
      {actions.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-2 lg:flex-col lg:items-end lg:gap-0">
          {actions}
        </div>
      )}
    </div>
  );
}

function Amount({ children, owed = false }: { children: number; owed?: boolean }) {
  return (
    <span className={`font-semibold ${owed ? 'text-primrose' : 'text-lichen'}`}>
      {money(children)}
    </span>
  );
}
