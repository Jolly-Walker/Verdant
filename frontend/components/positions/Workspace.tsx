'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MossBed, type MossLayout } from '@/components/moss/MossBed';
import type { Box } from '@/components/moss/scene';
import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import { useChainMetadata } from '@/hooks/useChainMetadata';
import { useHarvest } from '@/hooks/useHarvest';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { formatPercent, formatToken, formatUsd } from '@/lib/utils/formatting';
import { computePortfolioTotals, type PortfolioTotals } from '@/lib/utils/portfolio';
import type { Position } from '@/types/position';

/** Right edge of the list's open ground, and where the clearing starts, in px. */
const COLUMN = 566;
const CLEARING_LEFT = 652;
const CLEARING_TOP = 92;
const CLEARING_RIGHT = 'clamp(28px, 100vw - 1376px, 64px)';

/** Health factor scale: growth starts at liquidation and is full at 3. */
const HF_BARE = 1;
const HF_FULL = 3;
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
  onRefresh: () => void;
  onOpenBuilder: (positionId?: string) => void;
  onOpenLoop: (position: Position, collateral?: Position) => void;
  notice?: ReactNode;
}

export function Workspace({
  positions,
  totals,
  isRefreshing,
  onRefresh,
  onOpenBuilder,
  onOpenLoop,
  notice,
}: WorkspaceProps) {
  const { chainIds, getChainMetadata } = useChainMetadata();
  const still = useReducedMotion() ?? false;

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

  // ---------- tell the moss where the ground is open ----------
  const frame = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  const detail = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<MossLayout | null>(null);
  const chosenKey = chosen?.id;

  useLayoutEffect(() => {
    const host = frame.current;
    const panel = detail.current;
    const row = chosenKey ? rows.current.get(chosenKey) : undefined;
    if (!host || !panel || !row) return;
    const measure = () => {
      const origin = host.getBoundingClientRect();
      const boxOf = (el: Element): Box => {
        const r = el.getBoundingClientRect();
        return [r.left - origin.left, r.top - origin.top, r.width, r.height];
      };
      const content = panel.querySelector<HTMLElement>(`[data-detail="${chosenKey}"]`);
      const bed = content?.querySelector('[data-meter]');
      setLayout({
        column: COLUMN,
        clearing: [CLEARING_LEFT, CLEARING_TOP, panel.offsetWidth, content?.offsetHeight ?? 400],
        row: boxOf(row),
        meter: bed
          ? [
              // offset* ignores the entrance transform, so the bed lands where the panel settles.
              panel.offsetLeft + offsetWithin(bed as HTMLElement, panel).x,
              panel.offsetTop + offsetWithin(bed as HTMLElement, panel).y,
              (bed as HTMLElement).offsetWidth,
              (bed as HTMLElement).offsetHeight,
            ]
          : [0, 0, 0, 0],
        meterTo: bed ? Number((bed as HTMLElement).dataset.meter) : 0,
      });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(host);
    watch.observe(panel);
    return () => watch.disconnect();
  }, [chosenKey]);

  return (
    <div
      ref={frame}
      className="relative min-h-screen w-full overflow-hidden bg-floor-fern text-lichen tabular-nums"
    >
      <MossBed frame={frame} layout={layout} />

      <div className="relative min-h-screen">
        {/* ---------- the list, on open ground ---------- */}
        <div className="flex min-h-screen flex-col px-7 pb-16 pt-6" style={{ width: COLUMN - 14 }}>
          <div className="flex items-baseline gap-8 pl-3">
            <Link href="/dashboard" className="font-display text-[26px] font-black tracking-tight">
              Verdant
            </Link>
            <nav aria-label="Primary" className="flex gap-6 text-[15px] font-medium">
              <Link href="/dashboard" aria-current="page" className="font-bold">
                Positions
              </Link>
              <Link href="/sequence" className="text-lichen-soft hover:text-lichen">
                Sequences
              </Link>
              <Link href="/harvest" className="text-lichen-soft hover:text-lichen">
                Harvest
              </Link>
            </nav>
          </div>

          <div className="mt-8 pl-3">
            <h1 className="text-[15px] font-medium text-lichen-soft">Net value</h1>
            <p className="font-display text-[60px] font-black leading-[1.05] tracking-[-0.015em]">
              {money(totals.netUsd)}
            </p>
            <p className="mt-1 text-[15px] text-lichen-soft">
              <span className="font-semibold text-lichen">{money(totals.assetsUsd)}</span> in assets
              {totals.debtUsd > 0 && (
                <>
                  , <span className="font-semibold text-primrose">{money(totals.debtUsd)}</span> in
                  debt
                </>
              )}
              {totals.rewardsUsd > 1 && (
                <>
                  , <span className="font-semibold text-lichen">{money(totals.rewardsUsd)}</span>{' '}
                  claimable
                </>
              )}
            </p>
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
                    const on = p.id === chosenKey;
                    return (
                      <li
                        key={p.id}
                        ref={(el) => {
                          if (el) rows.current.set(p.id, el);
                          else rows.current.delete(p.id);
                        }}
                        className={`relative flex h-[58px] items-center rounded-2xl px-3 transition-colors ${on ? '' : 'hover:bg-floor-step/50'}`}
                      >
                        <button
                          type="button"
                          aria-pressed={on}
                          aria-label={`${p.asset}, ${describe(p)}, ${money(p.amountUsd)}`}
                          onClick={() => setChosenId(p.id)}
                          className="absolute inset-0 rounded-2xl focus-visible:outline-lichen"
                        />
                        <div className="pointer-events-none min-w-0 flex-1 leading-tight">
                          <span className="block text-[16px] font-semibold">{p.asset}</span>
                          <span className="block text-[14px] font-medium text-lichen-soft">
                            {describe(p)}
                          </span>
                        </div>
                        <div className="pointer-events-none text-right leading-tight">
                          <span
                            className={`block text-[17px] font-semibold ${isDebt(p) ? 'text-primrose' : ''}`}
                          >
                            {isDebt(p) && '\u2212'}
                            {money(p.amountUsd)}
                          </span>
                          <span className="block text-[14px] font-medium text-lichen-soft">
                            {p.positionType === 'wallet'
                              ? `${formatToken(p.amount)} ${p.asset}`
                              : `${isDebt(p) ? 'costs' : 'earns'} ${formatPercent(p.currentApy)}`}
                          </span>
                        </div>
                        <div className="relative flex w-[114px] justify-end">
                          {!on && (
                            <button
                              type="button"
                              onClick={() => act(p)}
                              className="rounded-lg px-2.5 py-1.5 text-[14px] font-semibold text-foxglove-deep hover:bg-foxglove hover:text-foxglove-ink focus-visible:outline-lichen"
                            >
                              {actionName(p)}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          <p className="max-w-[470px] pl-3 pt-6 text-[14px] leading-snug text-lichen-soft">
            {notice}{' '}
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="font-semibold text-lichen underline-offset-4 hover:underline"
            >
              {isRefreshing ? 'Refreshing' : 'Refresh'}
            </button>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenBuilder()}
          className="absolute right-16 top-6 rounded-xl bg-foxglove px-5 py-2.5 text-[15px] font-bold text-foxglove-ink transition-colors hover:bg-foxglove-deep focus-visible:outline-lichen"
        >
          New sequence
        </button>

        {/* ---------- the chosen position, in its clearing ---------- */}
        <div
          ref={detail}
          aria-live="polite"
          className="absolute"
          style={{ left: CLEARING_LEFT, top: CLEARING_TOP, right: CLEARING_RIGHT }}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            {chosen && (
              <motion.div
                key={chosen.id}
                data-detail={chosen.id}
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
                            isDebt(p) && p.chain === chosen.chain && p.protocol === chosen.protocol,
                        )
                      : undefined
                  }
                  onAct={() => act(chosen)}
                  onBuild={() => onOpenBuilder(chosen.id)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function offsetWithin(el: HTMLElement, ancestor: HTMLElement) {
  let x = 0;
  let y = 0;
  let at: HTMLElement | null = el;
  while (at && at !== ancestor) {
    x += at.offsetLeft;
    y += at.offsetTop;
    at = at.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

function actionName(p: Position): string {
  if (p.positionType === 'wallet') return 'Deposit';
  if (isDebt(p)) return p.healthFactor !== undefined ? 'De-leverage' : 'Repay';
  return isPendle(p) ? 'Exit' : 'Sequence';
}

const PRIMARY =
  'rounded-xl bg-foxglove px-7 py-3.5 text-[17px] font-bold text-foxglove-ink transition-colors hover:bg-foxglove-deep focus-visible:outline-lichen disabled:opacity-60';
const SECONDARY =
  'rounded-xl bg-floor-step px-7 py-3.5 text-[17px] font-bold text-lichen transition-colors hover:bg-[#3a7d58] focus-visible:outline-lichen';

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
    <article className="px-14 pb-12 pt-12">
      <h2 className="font-display text-[24px] font-bold">
        {p.asset}{' '}
        <span className="font-medium text-lichen-soft">
          {describe(p).charAt(0).toLowerCase() + describe(p).slice(1)}, {chainName}
        </span>
      </h2>
      <p
        className={`mt-2 font-display whitespace-nowrap text-[clamp(84px,12.5vw-56px,124px)] font-black leading-[1] tracking-normal ${owed ? '-ml-2 text-primrose' : ''}`}
      >
        {owed && '\u2212'}
        {money(p.amountUsd)}
      </p>

      <dl className="mt-6 flex gap-x-[3.9vw] whitespace-nowrap text-[16px] min-[1440px]:gap-x-14">
        <Fact
          label={
            owed
              ? 'You owe'
              : debt || p.priceUsd === 1
                ? 'You hold'
                : `You hold, at ${money(p.priceUsd)} each`
          }
        >
          {formatToken(p.amount)} {p.asset}
        </Fact>
        {p.positionType !== 'wallet' && (
          <Fact label={owed ? 'Costs' : isPendle(p) ? 'Earns, fixed' : 'Earns'}>
            {formatPercent(p.currentApy)} a year
          </Fact>
        )}
        {collateral && (
          <Fact label="Backed by">
            {formatToken(collateral.amount)} {collateral.asset}
          </Fact>
        )}
        {debt && (
          <Fact label="Backs a debt of">
            <span className="text-primrose">{money(debt.amountUsd)}</span>
          </Fact>
        )}
        {matures && (
          <Fact label="Matures">
            {matures.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })}
          </Fact>
        )}
        {rewardsUsd > 0 && <Fact label="Claimable">{money(rewardsUsd)}</Fact>}
      </dl>

      {health !== undefined && (
        <Health
          value={health}
          asset={(owed ? collateral : p)?.asset}
          price={(owed ? collateral : p)?.priceUsd}
          liquidation={owed ? p.liquidationPrice : debt?.liquidationPrice}
        />
      )}

      <div className="mt-9 flex gap-3">
        {rewardsUsd >= DEFAULT_MIN_USD_THRESHOLD && (
          <button
            type="button"
            className={PRIMARY}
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
          className={rewardsUsd >= DEFAULT_MIN_USD_THRESHOLD ? SECONDARY : PRIMARY}
          onClick={onAct}
        >
          {actionName(p)}
        </button>
        {owed && p.healthFactor !== undefined && (
          <button type="button" className={SECONDARY} onClick={onBuild}>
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[15px] text-lichen-soft">{label}</dt>
      <dd className="mt-0.5 text-[20px] font-semibold">{children}</dd>
    </div>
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
  const to = Math.min(1, Math.max(0, (value - HF_BARE) / (HF_FULL - HF_BARE)));
  const shown = Number.isFinite(value) ? value.toFixed(2) : 'No debt';
  return (
    <div className="mt-8 flex items-center gap-8">
      <div className="shrink-0">
        <p className="text-[15px] text-lichen-soft">Health factor</p>
        <p
          className={`font-display text-[56px] font-black leading-none tracking-[-0.01em] ${value < HF_WATCH ? 'text-primrose' : ''}`}
        >
          {shown}
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3 text-[15px] text-lichen-soft">
          <span aria-hidden="true">{HF_BARE.toFixed(2)}</span>
          {/* biome-ignore lint/a11y/useSemanticElements: the moss is the fill, which a native <meter> cannot show */}
          <div
            data-meter={to}
            role="meter"
            aria-label="Health factor"
            aria-valuemin={0}
            aria-valuemax={HF_FULL}
            aria-valuenow={Number.isFinite(value) ? value : HF_FULL}
            className="h-[48px] min-w-0 flex-1"
          />
          <span aria-hidden="true">{HF_FULL.toFixed(2)}</span>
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
