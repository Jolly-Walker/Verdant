'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { DemoNotice } from '@/components/layout/DemoNotice';
import { MossGround, MossPath } from '@/components/moss/MossGround';
import { Clearing } from '@/components/ui/Clearing';
import { Figure } from '@/components/ui/Figure';
import { HealthMeter } from '@/components/ui/HealthFactor';
import { Row } from '@/components/ui/Row';
import { Spinner } from '@/components/ui/Spinner';
import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import { useChainMetadata } from '@/hooks/useChainMetadata';
import { useHarvest } from '@/hooks/useHarvest';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { formatPercent, formatToken, formatUsd } from '@/lib/utils/formatting';
import { computePortfolioTotals, type PortfolioTotals } from '@/lib/utils/portfolio';
import type { Position } from '@/types/position';

const DETAIL = 'position-detail';
const rowId = (p: Position) => `position-${p.id}`;

/** Below this a health factor is a risk worth colouring. */
const HF_WATCH = 2;

/** Whole dollars when there are no cents to show; every cent when there are. */
function money(value: number): string {
  return formatUsd(value).replace(/\.00$/, '').replace('-', '\u2212');
}

const isDebt = (p: Position) => p.positionType === 'borrow';
const isPendle = (p: Position) => p.positionType === 'pendle-pt' || p.positionType === 'pendle-yt';

/** What the position is, in the words of someone who holds it. */
function describe(p: Position): string {
  const venue = getProtocolDisplayName(p.protocol);
  if (p.positionType === 'wallet') return 'In your wallet';
  if (isDebt(p)) return `Borrowed from ${venue}`;
  if (p.positionType === 'pendle-pt') return `Fixed rate on ${venue}`;
  return `Supplied to ${venue}`;
}

interface WorkspaceProps {
  positions: Position[];
  totals: PortfolioTotals;
  isRefreshing: boolean;
  /** Set when the last load failed. Whatever was loaded before it is still shown. */
  error: string | null;
  onRefresh: () => void;
  onOpenBuilder: (positionId?: string) => void;
  onOpenLoop: (position: Position, collateral?: Position) => void;
}

export function Workspace({
  positions,
  totals,
  isRefreshing,
  error,
  onRefresh,
  onOpenBuilder,
  onOpenLoop,
}: WorkspaceProps) {
  const { chainIds, getChainMetadata } = useChainMetadata();
  const still = useReducedMotion() ?? false;

  // The first load starts in an effect, so the first render is loading too even
  // though `isRefreshing` does not say so yet.
  const [asked, setAsked] = useState(false);
  useEffect(() => setAsked(true), []);
  // No positions means $0 only once a load has said so.
  const known = positions.length > 0 || (asked && !isRefreshing && !error);

  // Open on whatever needs watching: a debt first, otherwise the largest holding.
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen =
    positions.find((p) => p.id === chosenId) ??
    positions.find(isDebt) ??
    [...positions].sort((a, b) => b.amountUsd - a.amountUsd)[0];

  const chains = useMemo(
    () =>
      chainIds
        .map((id) => ({
          id,
          name: getChainMetadata(id).displayName,
          held: positions.filter((p) => p.chain === id),
        }))
        .filter((c) => c.held.length > 0),
    [chainIds, getChainMetadata, positions],
  );

  const collateralFor = (debt: Position) =>
    positions
      .filter(
        (p) =>
          p.chain === debt.chain && p.protocol === debt.protocol && p.positionType === 'supply',
      )
      .sort((a, b) => b.amountUsd - a.amountUsd)[0];

  const act = (p: Position) =>
    isDebt(p) && p.healthFactor !== undefined
      ? onOpenLoop(p, collateralFor(p))
      : onOpenBuilder(p.id);

  return (
    <MossGround edges={{ bottom: 190 }} className="min-h-dvh">
      <AppHeader onSequence={() => onOpenBuilder()} />
      {chosen && <MossPath from={rowId(chosen)} to={DETAIL} />}

      <div className="flex min-h-[calc(100dvh-80px)]">
        {/* ---------- the list, on open ground ---------- */}
        <Clearing
          tone="fern"
          bleed="top left"
          flush
          className="mb-10 w-[566px] shrink-0 pb-10 pl-7 pr-3.5 pt-2"
        >
          <div className="pl-3">
            <h1 className="text-[15px] font-medium text-lichen-soft">Net value</h1>
            {known ? (
              <NetValue totals={totals} />
            ) : (
              <div role="status" className="mt-3 flex items-center gap-3 text-[19px] font-semibold">
                {error && !isRefreshing ? (
                  'Not known. Your positions did not load.'
                ) : (
                  <>
                    <Spinner size="sm" />
                    Loading your positions
                  </>
                )}
              </div>
            )}
          </div>

          <div className="mt-6 space-y-[18px]">
            {chains.map((chain) => (
              <section key={chain.id} aria-label={chain.name}>
                <div className="flex items-baseline justify-between px-3 pb-1 text-[15px]">
                  <h2 className="font-display text-[17px] font-bold">{chain.name}</h2>
                  <span className="pr-[114px] text-lichen-soft">
                    {money(computePortfolioTotals(chain.held).netUsd)}
                  </span>
                </div>
                <ul>
                  {chain.held.map((p) => {
                    const on = p.id === chosen?.id;
                    return (
                      <Row
                        key={p.id}
                        id={rowId(p)}
                        title={p.asset}
                        detail={describe(p)}
                        value={`${isDebt(p) ? '\u2212' : ''}${money(p.amountUsd)}`}
                        valueDetail={
                          p.positionType === 'wallet'
                            ? `${formatToken(p.amount)} ${p.asset}`
                            : `${isDebt(p) ? 'costs' : 'earns'} ${formatPercent(p.currentApy)}`
                        }
                        owed={isDebt(p)}
                        select={{
                          label: `${p.asset}, ${describe(p)}, ${money(p.amountUsd)}`,
                          pressed: on,
                          onSelect: () => setChosenId(p.id),
                        }}
                        action={
                          !on && (
                            <button
                              type="button"
                              onClick={() => act(p)}
                              className="btn btn-quiet btn-sm"
                            >
                              {actionName(p)}
                            </button>
                          )
                        }
                      />
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          <div className="max-w-[470px] pl-3 pt-6 text-sm">
            <DemoNotice className="inline" />{' '}
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="font-semibold text-lichen underline-offset-4 hover:underline"
            >
              {isRefreshing ? 'Refreshing' : 'Refresh'}
            </button>
          </div>
        </Clearing>

        {/* ---------- the chosen position, in its clearing ---------- */}
        <div className="flex min-w-0 flex-1 flex-col pb-[140px] pl-[86px]">
          <Clearing
            id={DETAIL}
            bleed="top right"
            bank={{ left: 104, 'bottom right': 262 }}
            flush
            aria-live="polite"
            className="relative flex-1"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              {chosen && (
                <motion.div
                  key={chosen.id}
                  initial={still ? false : { opacity: 0, x: -56, scale: 0.97 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.12 } }}
                  transition={{ type: 'spring', stiffness: 170, damping: 24 }}
                  style={{ transformOrigin: 'left center' }}
                >
                  <Detail
                    position={chosen}
                    chainName={getChainMetadata(chosen.chain).displayName}
                    collateral={isDebt(chosen) ? collateralFor(chosen) : undefined}
                    debt={
                      chosen.positionType === 'supply'
                        ? positions.find(
                            (p) =>
                              isDebt(p) &&
                              p.chain === chosen.chain &&
                              p.protocol === chosen.protocol,
                          )
                        : undefined
                    }
                    onAct={() => act(chosen)}
                    onBuild={() => onOpenBuilder(chosen.id)}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </Clearing>
        </div>
      </div>
    </MossGround>
  );
}

function NetValue({ totals }: { totals: PortfolioTotals }) {
  return (
    <>
      <p className="font-display text-[60px] font-black leading-[1.05] tracking-[-0.015em]">
        {money(totals.netUsd)}
      </p>
      <p className="mt-1 text-[15px] text-lichen-soft">
        <span className="font-semibold text-lichen">{money(totals.assetsUsd)}</span> in assets
        {totals.debtUsd > 0 && (
          <>
            , <span className="font-semibold text-primrose">{money(totals.debtUsd)}</span> in debt
          </>
        )}
        {totals.rewardsUsd > 1 && (
          <>
            , <span className="font-semibold text-lichen">{money(totals.rewardsUsd)}</span>{' '}
            claimable
          </>
        )}
      </p>
    </>
  );
}

function actionName(p: Position): string {
  if (p.positionType === 'wallet') return 'Deposit';
  if (isDebt(p)) return p.healthFactor !== undefined ? 'De-leverage' : 'Repay';
  return isPendle(p) ? 'Exit' : 'Sequence';
}

function Detail({
  position: p,
  chainName,
  collateral,
  debt,
  onAct,
  onBuild,
}: {
  position: Position;
  chainName: string;
  collateral?: Position;
  debt?: Position;
  onAct: () => void;
  onBuild: () => void;
}) {
  const { harvest, isSimulating, isSigning, error } = useHarvest();
  const owed = isDebt(p);
  const rewardsUsd = p.claimableRewards.reduce((sum, r) => sum + r.amountUsd, 0);
  const matures = p.maturityDate ? new Date(p.maturityDate) : null;
  const health = owed ? p.healthFactor : debt?.healthFactor;

  return (
    <article className="px-14 pb-10 pt-10">
      <h2 className="font-display text-[28px] font-bold">
        {p.asset}{' '}
        <span className="font-medium text-lichen-soft">
          {describe(p).charAt(0).toLowerCase() + describe(p).slice(1)}, {chainName}
        </span>
      </h2>
      <p
        className={`mt-2 font-display whitespace-nowrap text-[clamp(84px,14vw-56px,152px)] font-black leading-[1] tracking-normal ${owed ? '-ml-2 text-primrose' : ''}`}
      >
        {owed && '\u2212'}
        {money(p.amountUsd)}
      </p>

      <dl className="mt-9 flex gap-x-[3.9vw] whitespace-nowrap text-[16px] min-[1440px]:gap-x-14">
        <Figure
          label={
            owed
              ? 'You owe'
              : debt || p.priceUsd === 1
                ? 'You hold'
                : `You hold, at ${money(p.priceUsd)} each`
          }
        >
          {formatToken(p.amount)} {p.asset}
        </Figure>
        {p.positionType !== 'wallet' && (
          <Figure label={owed ? 'Costs' : isPendle(p) ? 'Earns, fixed' : 'Earns'}>
            {formatPercent(p.currentApy)} a year
          </Figure>
        )}
        {collateral && (
          <Figure label="Backed by">
            {formatToken(collateral.amount)} {collateral.asset}
          </Figure>
        )}
        {debt && (
          <Figure label="Backs a debt of">
            <span className="text-primrose">{money(debt.amountUsd)}</span>
          </Figure>
        )}
        {matures && (
          <Figure label="Matures">
            {matures.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </Figure>
        )}
        {rewardsUsd > 0 && <Figure label="Claimable">{money(rewardsUsd)}</Figure>}
      </dl>

      {health !== undefined && (
        <Health
          value={health}
          asset={(owed ? collateral : p)?.asset}
          price={(owed ? collateral : p)?.priceUsd}
          liquidation={owed ? p.liquidationPrice : debt?.liquidationPrice}
        />
      )}

      <div className="mt-12 flex gap-3">
        {rewardsUsd >= DEFAULT_MIN_USD_THRESHOLD && (
          <button
            type="button"
            className="btn btn-primary btn-lg"
            disabled={isSimulating || isSigning}
            onClick={() => {
              // useHarvest keeps the message; it renders under the buttons.
              harvest(p.protocol, p.chain).catch(() => {});
            }}
          >
            {isSimulating ? 'Simulating' : isSigning ? 'Signing' : 'Harvest'}
          </button>
        )}
        <button
          type="button"
          className={`btn btn-lg ${rewardsUsd >= DEFAULT_MIN_USD_THRESHOLD ? 'btn-secondary' : 'btn-primary'}`}
          onClick={onAct}
        >
          {actionName(p)}
        </button>
        {owed && p.healthFactor !== undefined && (
          <button type="button" className="btn btn-secondary btn-lg" onClick={onBuild}>
            Repay
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[15px] font-semibold text-primrose">
          {error}
        </p>
      )}
    </article>
  );
}

/** Health factor: the number, and moss that thickens the further it is from liquidation. */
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
  const shown = Number.isFinite(value) ? value.toFixed(2) : 'No debt';
  return (
    <div className="mt-11 flex items-center gap-9">
      <div className="shrink-0">
        <p className="text-[15px] text-lichen-soft">Health factor</p>
        <p
          className={`font-display text-[68px] font-black leading-none tracking-[-0.01em] ${value < HF_WATCH ? 'text-primrose' : ''}`}
        >
          {shown}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3 text-[15px] text-lichen-soft">
          <span aria-hidden="true">1.00</span>
          <HealthMeter value={value} className="h-14 flex-1" />
          <span aria-hidden="true">3.00</span>
        </div>
        <p className="mt-2 text-[15px] text-lichen-soft">
          {liquidation && asset && price ? (
            <>
              Liquidated if {asset} falls to{' '}
              <span className="font-semibold text-lichen">{money(liquidation)}</span>. It is{' '}
              {money(price)} now.
            </>
          ) : (
            'Liquidated at 1.00'
          )}
        </p>
      </div>
    </div>
  );
}
