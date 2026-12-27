import type { ReactNode } from 'react';
import { FilterChip } from '@/components/ui/FilterChip';
import { CAUTION_BELOW } from '@/components/ui/HealthFactor';
import { Row } from '@/components/ui/Row';
import { CHAIN_DISPLAY_MAP } from '@/lib/plugins/chains/metadata';
import { formatPercent, formatToken } from '@/lib/utils/formatting';
import { computePortfolioTotals } from '@/lib/utils/portfolio';
import type { Position } from '@/types/position';
import { ALL_CHAINS } from '@/types/shared';
import {
  canHarvest,
  describe,
  isDebt,
  KIND_LABELS,
  KINDS,
  type Kind,
  kindOf,
  money,
  rewardsUsd,
  worth,
} from './describe';

const healthOf = (p: Position) =>
  isDebt(p) && p.healthFactor !== undefined && Number.isFinite(p.healthFactor)
    ? p.healthFactor.toFixed(2)
    : null;

export const rowId = (p: Position) => `position-${p.id}`;

const FEWEST_WORTH_FILTERING = 9;

export function filterable(positions: readonly Position[]): Kind[] {
  const held = KINDS.filter((kind) => positions.some((p) => kindOf(p) === kind));
  return positions.length >= FEWEST_WORTH_FILTERING && held.length > 1 ? held : [];
}

interface KindFilterProps {
  kinds: Kind[];
  chosen: Kind | null;
  onChoose: (kind: Kind | null) => void;
}

export function KindFilter({ kinds, chosen, onChoose }: KindFilterProps) {
  return (
    <fieldset className="flex flex-wrap gap-2 px-3">
      <legend className="sr-only">Show positions by type</legend>
      <FilterChip pressed={chosen === null} onClick={() => onChoose(null)}>
        All
      </FilterChip>
      {kinds.map((kind) => (
        <FilterChip key={kind} pressed={chosen === kind} onClick={() => onChoose(kind)}>
          {KIND_LABELS[kind]}
        </FilterChip>
      ))}
    </fieldset>
  );
}

interface PositionIndexProps {
  positions: Position[];
  chosen?: Position;
  onChoose: (position: Position) => void;
  action?: (position: Position) => ReactNode;
}

export function PositionIndex({ positions, chosen, onChoose, action }: PositionIndexProps) {
  const chains = ALL_CHAINS.map((id) => ({
    id,
    name: CHAIN_DISPLAY_MAP[id].displayName,
    held: positions.filter((p) => p.chain === id),
  })).filter((chain) => chain.held.length > 0);

  return (
    <div className="space-y-5">
      {chains.map((chain) => (
        <section key={chain.id} aria-label={chain.name}>
          <div className="flex items-baseline gap-3 px-3 pb-1">
            <h2 className="flex-1 font-display text-[16px] font-bold text-lichen-soft">
              {chain.name}
            </h2>
            <span className="text-[16px] font-medium text-lichen-soft">
              {money(computePortfolioTotals(chain.held).netUsd)}
            </span>
            <span aria-hidden="true" className={action ? 'w-[108px]' : 'w-[9px]'} />
          </div>
          <ul>
            {chain.held.map((p) => {
              const on = p.id === chosen?.id;
              const earns =
                p.currentApy === null
                  ? 'rate not available'
                  : `${isDebt(p) ? 'costs' : 'earns'} ${formatPercent(p.currentApy)}`;
              return (
                <Row
                  key={p.id}
                  id={rowId(p)}
                  title={p.asset}
                  detail={
                    <>
                      {canHarvest(p)
                        ? `${describe(p)}, ${money(rewardsUsd(p))} claimable`
                        : describe(p)}
                      {healthOf(p) && (
                        <>
                          ,{' '}
                          <span
                            className={`whitespace-nowrap ${(p.healthFactor ?? 0) < CAUTION_BELOW ? 'text-primrose' : ''}`}
                          >
                            health {healthOf(p)}
                          </span>
                        </>
                      )}
                    </>
                  }
                  value={worth(p)}
                  valueDetail={
                    p.positionType === 'wallet' ? `${formatToken(p.amount)} ${p.asset}` : earns
                  }
                  owed={isDebt(p)}
                  select={{
                    label: [
                      p.asset,
                      describe(p),
                      money(p.amountUsd),
                      healthOf(p) && `health factor ${healthOf(p)}`,
                    ]
                      .filter(Boolean)
                      .join(', '),
                    pressed: on,
                    onSelect: () => onChoose(p),
                    opens: !action,
                  }}
                  action={action && (on ? null : action(p))}
                />
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function PendingRows() {
  return (
    <div aria-hidden="true" className="space-y-7 px-3 pt-3">
      {[72, 104, 56, 88, 64].map((width) => (
        <div key={width} className="flex justify-between lg:pr-[120px]">
          <span className="h-4 rounded-full bg-floor-step/60" style={{ width }} />
          <span className="h-4 w-20 rounded-full bg-floor-step/60" />
        </div>
      ))}
    </div>
  );
}
