'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppHeader } from '@/components/layout/AppHeader';
import { DemoNotice } from '@/components/layout/DemoNotice';
import { MossGround, MossPath } from '@/components/moss/MossGround';
import { Chevron } from '@/components/ui/Chevron';
import { Clearing } from '@/components/ui/Clearing';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import { useHarvest } from '@/hooks/useHarvest';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { CHAIN_DISPLAY_MAP } from '@/lib/plugins/chains/metadata';
import type { PortfolioTotals } from '@/lib/utils/portfolio';
import type { Position } from '@/types/position';
import {
  actionName,
  backingOf,
  canDeleverage,
  collateralFor,
  debtsBackedBy,
  type Kind,
  kindOf,
  money,
  riskiestDebt,
} from './describe';
import { PositionDetail } from './PositionDetail';
import { filterable, KindFilter, PendingRows, PositionIndex, rowId } from './PositionIndex';
import { Totals } from './Totals';

const DETAIL = 'position-detail';
const BACK = 'all-positions';
/** `lg`. From here the list and the chosen position stand side by side. */
const SIDE_BY_SIDE = '(min-width: 1024px)';
/** Room for the moss that parts two clearings when they are stacked. */
const MOSS_ABOVE = 'max-lg:mt-[92px] sm:max-lg:mt-[152px]';
const OPENED = '?view=position';
const NO_CLAIM = { isSimulating: false, isSigning: false, error: null };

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

/**
 * The list on open ground, and the chosen position in the clearing its path
 * leads to. Below `lg` they are two views, and choosing a row opens the second.
 */
export function Workspace({
  positions,
  totals,
  isRefreshing,
  error,
  onRefresh,
  onOpenBuilder,
  onOpenLoop,
}: WorkspaceProps) {
  const sideBySide = useMediaQuery(SIDE_BY_SIDE);
  const still = useReducedMotion() ?? false;
  const harvest = useHarvest();
  const [claimedId, setClaimedId] = useState<string | null>(null);
  const [wantedKind, setKind] = useState<Kind | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);

  // The first load starts in an effect, so the first render is loading too even
  // though `isRefreshing` does not say so yet.
  const [asked, setAsked] = useState(false);
  useEffect(() => setAsked(true), []);
  const none = positions.length === 0;
  const isLoading = none && (!asked || isRefreshing);
  const failed = none && !isLoading && error !== null;

  const kinds = filterable(positions);
  const kind = wantedKind && kinds.includes(wantedKind) ? wantedKind : null;
  const listed = kind ? positions.filter((p) => kindOf(p) === kind) : positions;
  // Open on whatever needs watching: the riskiest debt, otherwise the largest holding.
  const chosen =
    listed.find((p) => p.id === chosenId) ??
    riskiestDebt(listed) ??
    [...listed].sort((a, b) => b.amountUsd - a.amountUsd)[0];

  const { opened, open, close, back } = useOpenedView(chosen, chosenId !== null);
  const { detail, drop, level } = useKeepLevel(sideBySide);

  const choose = (p: Position) => {
    setChosenId(p.id);
    if (sideBySide) level();
    else open();
  };
  const act = (p: Position) =>
    canDeleverage(p) ? onOpenLoop(p, collateralFor(p, positions)) : onOpenBuilder(p.id);
  const claim = (p: Position) => {
    setClaimedId(p.id);
    choose(p);
    // useHarvest keeps the message; it renders under the buttons.
    harvest.harvest(p.protocol, p.chain).catch(() => {});
  };
  /** From the totals, whose button goes once the position is shown, so focus moves to its row. */
  const claimFromTotals = (p: Position) => {
    if (kind && kindOf(p) !== kind) setKind(null);
    claim(p);
    if (sideBySide) requestAnimationFrame(() => focusRow(rowId(p), { preventScroll: true }));
  };
  const isClaiming = harvest.isSimulating || harvest.isSigning;

  const refresh = (label: string, className: string) => (
    <button type="button" onClick={onRefresh} disabled={isRefreshing} className={className}>
      {isRefreshing ? 'Refreshing' : label}
    </button>
  );

  return (
    <MossGround edges={{ bottom: 190 }} className="min-h-dvh">
      <AppHeader onSequence={() => onOpenBuilder()} />
      {chosen && <MossPath from={opened ? BACK : rowId(chosen)} to={DETAIL} />}

      <main className="lg:flex lg:min-h-[calc(100dvh-80px)]">
        <div
          className={`flex flex-col lg:mb-10 lg:w-[clamp(452px,39.3vw,566px)] lg:shrink-0 ${opened ? 'max-lg:hidden' : ''} ${none && !isLoading ? '' : 'max-lg:min-h-[calc(100dvh-80px)] max-lg:pb-[76px] sm:max-lg:pb-[130px]'}`}
        >
          <Clearing
            tone="fern"
            bleed={sideBySide ? 'top left' : 'top left right'}
            flush
            className="px-2 pt-2 max-lg:pb-7 sm:px-7 lg:pr-6 min-[1440px]:pr-3.5"
          >
            <Totals
              positions={positions}
              totals={totals}
              state={isLoading ? 'loading' : failed ? 'unknown' : 'known'}
              shown={sideBySide ? chosen : undefined}
              isClaiming={isClaiming}
              onClaim={claimFromTotals}
              onRepay={(debt) => onOpenBuilder(debt.id)}
              onShowDebts={() => setKind('borrow')}
            />
            {error && !failed && (
              <div className="mt-5 px-3">
                <WarningBanner message={error} variant="error" />
              </div>
            )}
          </Clearing>

          {(isLoading || !none) && (
            <Clearing
              tone={sideBySide ? 'fern' : 'wet'}
              bleed={sideBySide ? 'left' : 'left right'}
              bank={sideBySide ? undefined : { top: 110 }}
              flush
              className={`flex-1 px-2 pb-8 max-lg:pt-9 sm:px-7 lg:pb-10 lg:pr-6 lg:pt-6 min-[1440px]:pr-3.5 ${MOSS_ABOVE}`}
            >
              {kinds.length > 0 && (
                <div className="mb-6">
                  <KindFilter kinds={kinds} chosen={kind} onChoose={setKind} />
                </div>
              )}
              {isLoading ? (
                <PendingRows />
              ) : (
                <PositionIndex
                  positions={listed}
                  chosen={chosen}
                  onChoose={choose}
                  action={
                    sideBySide
                      ? (p) => (
                          <button
                            type="button"
                            onClick={() => act(p)}
                            className="btn btn-quiet btn-sm"
                          >
                            {actionName(p)}
                          </button>
                        )
                      : undefined
                  }
                />
              )}
              {/* After the list, not under its placeholder, or the list would push it down. */}
              {!isLoading && (
                <div className="max-w-[482px] px-3 pt-6 text-sm">
                  <DemoNotice className="inline" />{' '}
                  {refresh(
                    'Refresh',
                    'font-semibold text-lichen underline-offset-4 hover:underline [@media(pointer:coarse)]:min-h-[44px]',
                  )}
                </div>
              )}
            </Clearing>
          )}
        </div>

        <div
          className={`flex min-w-0 flex-1 flex-col pb-[84px] max-lg:min-h-[calc(100dvh-80px)] lg:pb-[140px] lg:pl-[64px] xl:pl-[86px] ${opened || (none && !isLoading) ? '' : 'max-lg:hidden'}`}
        >
          {opened && (
            <Clearing tone="fern" bleed="top left right" flush className="px-5 sm:px-10 lg:hidden">
              <button
                id={BACK}
                ref={back}
                type="button"
                onClick={close}
                className="btn btn-quiet -ml-5"
              >
                <Chevron back />
                All positions
              </button>
            </Clearing>
          )}
          <Clearing
            id={DETAIL}
            bleed={sideBySide ? 'top right' : 'left right'}
            bank={
              sideBySide ? { left: 104, 'bottom right': 262 } : { top: 110, 'bottom right': 210 }
            }
            flush
            aria-live="polite"
            className={`relative flex-1 ${MOSS_ABOVE}`}
          >
            {/* The key makes a move show up as new content, which is what the moss watches for. */}
            <div key={drop} aria-hidden="true" style={{ height: drop }} />
            <div ref={detail}>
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
                    <PositionDetail
                      position={chosen}
                      chainName={CHAIN_DISPLAY_MAP[chosen.chain].displayName}
                      backing={backingOf(chosen, positions)}
                      debts={debtsBackedBy(chosen, positions)}
                      claim={claimedId === chosen.id ? harvest : NO_CLAIM}
                      isBusy={isClaiming}
                      onClaim={() => claim(chosen)}
                      onAct={() => act(chosen)}
                      onBuild={() => onOpenBuilder(chosen.id)}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
              {none && !isLoading && (
                <NothingHere failed={failed}>
                  {refresh(failed ? 'Try again' : 'Refresh', 'btn btn-primary btn-lg')}
                </NothingHere>
              )}
            </div>
          </Clearing>
        </div>
      </main>
    </MossGround>
  );
}

function focusRow(id: string, options?: FocusOptions) {
  document.getElementById(id)?.querySelector('button')?.focus(options);
}

function NothingHere({ failed, children }: { failed: boolean; children: React.ReactNode }) {
  const chains = Object.values(CHAIN_DISPLAY_MAP).map((c) => c.displayName);
  const list = new Intl.ListFormat('en', { type: 'disjunction' }).format(chains);
  return (
    <div className="max-w-xl px-5 pb-8 pt-10 sm:px-10 xl:px-14">
      <h2 className="font-display text-3xl font-black sm:text-4xl">
        {failed ? 'Your positions did not load' : 'No active positions'}
      </h2>
      <p className="mb-8 mt-3 text-[17px] text-lichen-soft">
        {failed
          ? 'Nothing on chain has changed. Verdant could not read it just now.'
          : `This wallet holds nothing worth ${money(DEFAULT_MIN_USD_THRESHOLD)} or more on ${list}. Tokens you hold, supply or borrow there will show here.`}
      </p>
      {children}
    </div>
  );
}

/**
 * Below `lg` the chosen position is a view with its own place in the browser's
 * history, so Back leaves it. Focus follows from the row to the view and back.
 */
function useOpenedView(chosen: Position | undefined, hasChosen: boolean) {
  const inView = useSearchParams().get('view') === 'position';
  const opened = inView && hasChosen && chosen !== undefined;
  const back = useRef<HTMLButtonElement>(null);
  const was = useRef(opened);
  const row = chosen && rowId(chosen);

  // After a reload nothing is chosen, so the page starts from the list again.
  useEffect(() => {
    if (inView && !hasChosen) window.history.replaceState(null, '', window.location.pathname);
  }, [inView, hasChosen]);

  useEffect(() => {
    if (was.current === opened) return;
    was.current = opened;
    if (opened) {
      window.scrollTo(0, 0);
      back.current?.focus({ preventScroll: true });
    } else if (row) {
      focusRow(row);
    }
  }, [opened, row]);

  return {
    opened,
    back,
    open: () => {
      if (!opened) window.history.pushState(null, '', OPENED);
    },
    close: () => window.history.back(),
  };
}

/**
 * Beside a list longer than the window, the detail stands where the reader is:
 * placed on choosing, and again once it has been scrolled out of sight. It never
 * moves while it can be seen.
 */
function useKeepLevel(on: boolean) {
  const detail = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState(0);

  const level = useCallback(() => {
    const el = detail.current;
    const ground = el?.parentElement;
    if (!el || !ground) return;
    const above = -ground.getBoundingClientRect().top;
    setDrop(Math.round(Math.max(0, Math.min(above, ground.offsetHeight - el.offsetHeight))));
  }, []);

  useEffect(() => {
    if (!on) return;
    const check = () => {
      const box = detail.current?.getBoundingClientRect();
      if (box && (box.bottom < 0 || box.top > window.innerHeight)) level();
    };
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, [on, level]);

  return { detail, drop: on ? drop : 0, level };
}
