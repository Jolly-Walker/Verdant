import { AlertIcon } from '@/components/ui/AlertIcon';
import { BigFigure } from '@/components/ui/BigFigure';
import { Figure } from '@/components/ui/Figure';
import { HealthMeter } from '@/components/ui/HealthFactor';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import type { UseHarvestReturn } from '@/hooks/useHarvest';
import { formatPercent, formatToken } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import {
  actionName,
  canDeleverage,
  canHarvest,
  describe,
  HF_WATCH,
  isDebt,
  money,
  rewardsUsd,
  riskiestDebt,
  worth,
} from './describe';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A maturity closer than this needs a decision soon. */
const MATURES_SOON_DAYS = 30;
/** Below this it is said in words too, with the same mark HealthFactor uses. */
const HF_CRITICAL = 1.2;

const sumUsd = (positions: Position[]) => positions.reduce((sum, p) => sum + p.amountUsd, 0);

export type Claim = Pick<UseHarvestReturn, 'isSimulating' | 'isSigning' | 'error'>;

interface PositionDetailProps {
  position: Position;
  chainName: string;
  /** What is known to back it, when it is a debt. */
  backing: Position[];
  /** The debts it is known to back, when it is a supply. */
  debts: Position[];
  claim: Claim;
  /** Another position is being claimed. */
  isBusy: boolean;
  onClaim: () => void;
  onAct: () => void;
  onBuild: () => void;
}

/** One position in full: what it is worth, what it does for you, and what you can do about it. */
export function PositionDetail({
  position: p,
  chainName,
  backing,
  debts,
  claim,
  isBusy,
  onClaim,
  onAct,
  onBuild,
}: PositionDetailProps) {
  const owed = isDebt(p);
  const about = describe(p);
  const rewards = rewardsUsd(p);
  const harvestable = canHarvest(p);
  const atRisk = owed ? p : riskiestDebt(debts);
  const health = atRisk?.healthFactor;
  // One price decides it only when one asset does.
  const sole = owed ? (backing.length === 1 ? backing[0] : undefined) : p;
  const liquidation = sole && atRisk?.liquidationPrice;
  // The health factor's own sentence already gives the price.
  const showPrice = !owed && p.priceUsd > 0 && p.priceUsd !== 1 && !liquidation;

  return (
    <article className="px-5 pb-[172px] pt-9 sm:px-10 lg:pb-[110px] lg:pt-10 xl:px-14">
      <h2 className="font-display text-2xl font-bold sm:text-[28px]">
        {p.asset}{' '}
        <span className="font-medium text-lichen-soft">
          {about.charAt(0).toLowerCase() + about.slice(1)}, {chainName}
        </span>
      </h2>
      <div className="mt-2">
        <BigFigure max={152} owed={owed}>
          {worth(p)}
        </BigFigure>
      </div>

      <dl className="mt-7 flex flex-wrap gap-x-8 gap-y-5 text-[16px] lg:mt-9 min-[1440px]:gap-x-14">
        <Figure
          label={
            owed ? 'You owe' : showPrice ? `You hold, at ${money(p.priceUsd)} each` : 'You hold'
          }
        >
          {formatToken(p.amount)} {p.asset}
        </Figure>
        {p.positionType !== 'wallet' && (
          <Figure
            label={owed ? 'Costs' : p.positionType === 'pendle-pt' ? 'Earns, fixed' : 'Earns'}
          >
            {p.currentApy === null ? 'Rate not available' : `${formatPercent(p.currentApy)} a year`}
          </Figure>
        )}
        {backing.length > 0 && (
          <Figure label="Backed by">
            {sole
              ? `${formatToken(sole.amount)} ${sole.asset}`
              : `${money(sumUsd(backing))} in ${backing.length} assets`}
          </Figure>
        )}
        {debts.length > 0 && (
          <Figure label={debts.length === 1 ? 'Backs a debt of' : 'Backs debts of'} owed>
            {money(sumUsd(debts))}
          </Figure>
        )}
        {p.maturityDate && <Maturity date={new Date(p.maturityDate)} />}
        {rewards > 0 && <Figure label="Claimable">{money(rewards)}</Figure>}
      </dl>

      {health !== undefined && (
        <Health
          value={health}
          asset={sole?.asset}
          price={sole?.priceUsd}
          liquidation={liquidation}
        />
      )}

      <div className="mt-9 flex flex-wrap gap-3 lg:mt-12">
        {harvestable && (
          <button
            type="button"
            className="btn btn-primary btn-lg"
            disabled={isBusy || claim.isSimulating || claim.isSigning}
            onClick={onClaim}
          >
            {claim.isSimulating ? 'Simulating' : claim.isSigning ? 'Signing' : 'Harvest'}
          </button>
        )}
        <button
          type="button"
          className={`btn btn-lg ${harvestable ? 'btn-secondary' : 'btn-primary'}`}
          onClick={onAct}
        >
          {actionName(p)}
        </button>
        {canDeleverage(p) && (
          <button type="button" className="btn btn-secondary btn-lg" onClick={onBuild}>
            Repay
          </button>
        )}
      </div>
      {rewards > 0 && !harvestable && (
        <p className="mt-3 text-[15px] text-lichen-soft">
          Rewards can be harvested once they reach {money(DEFAULT_MIN_USD_THRESHOLD)}.
        </p>
      )}
      {claim.error && (
        <div className="mt-5 max-w-xl">
          <WarningBanner message={claim.error} variant="error" />
        </div>
      )}
    </article>
  );
}

function Maturity({ date }: { date: Date }) {
  const days = Math.ceil((date.getTime() - Date.now()) / DAY_MS);
  if (Number.isNaN(days)) return null;
  const on = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  if (days <= 0) {
    return (
      <Figure label="Matured" owed>
        {on}
      </Figure>
    );
  }
  const soon = days < MATURES_SOON_DAYS;
  return (
    <Figure
      label={soon ? `Matures in ${days} ${days === 1 ? 'day' : 'days'}` : 'Matures'}
      owed={soon}
    >
      {on}
    </Figure>
  );
}

/** Health factor: the number, and how far along the bar it is from liquidation. */
function Health({
  value,
  asset,
  price,
  liquidation,
}: {
  value: number;
  asset?: string;
  price?: number;
  liquidation?: number;
}) {
  const inDebt = Number.isFinite(value);
  return (
    <div className="mt-8 flex max-w-[800px] flex-col gap-x-9 gap-y-3 sm:flex-row sm:items-center lg:mt-11">
      <div className="shrink-0">
        <p className="text-[15px] text-lichen-soft">Health factor</p>
        <p
          className={`font-display text-[56px] font-black leading-none tracking-[-0.01em] sm:text-[68px] ${value < HF_WATCH ? 'text-primrose' : ''}`}
        >
          {inDebt ? value.toFixed(2) : 'No debt'}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <HealthMeter value={value} />
        <div aria-hidden="true" className="mt-2 flex justify-between text-[15px] text-lichen-soft">
          <span>1.00, liquidated</span>
          <span>3.00 or more</span>
        </div>
        {value < HF_CRITICAL && (
          <p className="mt-2 flex items-center gap-1.5 text-[15px] font-semibold text-primrose">
            <AlertIcon kind="warning" />
            Close to liquidation
          </p>
        )}
        <p className="mt-2 text-[15px] text-lichen-soft">
          {liquidation && asset && price ? (
            <>
              Liquidated if {asset} falls to{' '}
              <span className="font-semibold text-lichen">{money(liquidation)}</span>. It is{' '}
              {money(price)} now.
            </>
          ) : inDebt && value > 1 ? (
            // Debt and threshold held, health falls in step with the collateral's
            // value and reaches 1 when 1 / HF of it is left.
            <>
              Liquidated if the collateral loses{' '}
              <span className="font-semibold text-lichen">{formatPercent(1 - 1 / value)}</span> of
              its value.
            </>
          ) : (
            'Liquidated at 1.00.'
          )}
        </p>
      </div>
    </div>
  );
}
