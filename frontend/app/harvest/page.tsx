'use client';

import { useEffect, useState } from 'react';
import { AutoCompound } from '@/components/harvest/AutoCompound';
import { Claims } from '@/components/harvest/Claims';
import { HarvestHistory } from '@/components/harvest/HarvestHistory';
import { AppHeader } from '@/components/layout/AppHeader';
import { DemoNotice } from '@/components/layout/DemoNotice';
import { Page } from '@/components/layout/Page';
import { MossGround, MossPath } from '@/components/moss/MossGround';
import { money } from '@/components/positions/describe';
import { BigFigure } from '@/components/ui/BigFigure';
import { Clearing } from '@/components/ui/Clearing';
import { Spinner } from '@/components/ui/Spinner';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useRewards } from '@/hooks/useRewards';
import { useWallet } from '@/hooks/useWallet';

const READY = 'rewards-ready';
const CLAIMED = 'rewards-claimed';
/** `lg`. From here what is ready and what was claimed stand side by side. */
const SIDE_BY_SIDE = '(min-width: 1024px)';

export default function HarvestPage() {
  const { evmAddress, isConnected, isMounted } = useWallet();

  // Whether a wallet is connected is not known before mount.
  if (!isMounted) return null;
  if (!isConnected) {
    return (
      <Page>
        <h1 className="mt-16 font-display text-4xl font-black">Connect your wallet</h1>
        <p className="mt-3 text-lichen-soft">
          Connect a wallet to see and claim the rewards your positions have earned.
        </p>
      </Page>
    );
  }
  return <Harvest address={evmAddress} />;
}

/** What is ready in its clearing, and the path to where it goes once it is claimed. */
function Harvest({ address }: { address?: string }) {
  const { rewards, totalRewardsUsd, isLoading, error, refetch } = useRewards();
  const sideBySide = useMediaQuery(SIDE_BY_SIDE);

  // The first load starts in this effect, so the first render is loading too
  // even though `isLoading` does not say so yet.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    setAsked(true);
    if (address) refetch();
  }, [address, refetch]);

  const none = rewards.length === 0;
  const isFirstLoad = none && (!asked || isLoading);
  const failed = none && !isFirstLoad && error !== null;
  const heading = failed
    ? 'Your rewards did not load'
    : none && !isFirstLoad
      ? 'Nothing to claim right now'
      : 'Ready to claim';

  return (
    <MossGround edges={{ bottom: 170 }} className="min-h-dvh">
      <AppHeader />
      <MossPath from={READY} to={CLAIMED} />

      <main className="lg:flex lg:min-h-[calc(100dvh-80px)]">
        <div className="flex min-w-0 flex-col lg:flex-1 lg:pb-[130px]">
          <Clearing
            id={READY}
            bleed={sideBySide ? 'top left' : 'top left right'}
            bank={sideBySide ? { right: 104, 'bottom left': 180 } : { bottom: 110 }}
            flush
            aria-live="polite"
            className="flex-1 px-5 pb-14 pt-6 sm:px-10 lg:pb-[200px] lg:pr-16 lg:pt-10"
          >
            <h1
              className={
                none && !isFirstLoad
                  ? 'max-w-lg font-display text-[34px] font-black leading-tight sm:text-5xl'
                  : 'font-display text-2xl font-bold sm:text-[28px]'
              }
            >
              {heading}
            </h1>

            {isFirstLoad && (
              <div role="status" className="mt-4 flex items-center gap-3 text-[19px] font-semibold">
                <Spinner size="sm" />
                Loading your rewards
              </div>
            )}
            {none && !isFirstLoad && (
              <p className="mt-3 max-w-md text-[17px] text-lichen-soft">
                {failed
                  ? 'Nothing on chain has changed. Verdant could not read it just now.'
                  : 'Rewards show here as your positions earn them.'}
              </p>
            )}
            {!none && (
              <>
                <div className="mt-2">
                  <BigFigure max={152}>{money(totalRewardsUsd)}</BigFigure>
                </div>
                {error && (
                  <div className="mt-5 max-w-xl">
                    <WarningBanner message={error} variant="error" />
                  </div>
                )}
                <div className="mt-7 max-w-2xl">
                  <Claims rewards={rewards} onClaimed={refetch} />
                </div>
              </>
            )}

            {!isFirstLoad && (
              <button
                type="button"
                id="harvest-refresh-btn"
                onClick={refetch}
                disabled={isLoading}
                className={failed ? 'btn btn-primary btn-lg mt-8' : 'btn btn-quiet -ml-5 mt-6'}
              >
                {isLoading ? 'Refreshing' : failed ? 'Try again' : 'Refresh'}
              </button>
            )}
          </Clearing>
        </div>

        <Clearing
          tone="fern"
          bleed={sideBySide ? 'top right' : 'left right'}
          flush
          className="mb-[100px] mt-[92px] space-y-11 px-2 pb-12 sm:mt-[136px] sm:px-7 lg:mb-10 lg:ml-[86px] lg:mt-0 lg:w-[clamp(400px,38vw,600px)] lg:shrink-0 lg:pt-10"
        >
          {address && (
            <div className="relative">
              {/* The path stops here, short of the text. */}
              <span
                id={CLAIMED}
                aria-hidden="true"
                className="absolute inset-x-0 -top-14 h-0.5 lg:inset-x-auto lg:inset-y-0 lg:-left-11 lg:h-auto lg:w-0.5"
              />
              <HarvestHistory address={address} />
            </div>
          )}
          {address && <AutoCompound address={address} />}
          <DemoNotice className="px-3" />
        </Clearing>
      </main>
    </MossGround>
  );
}
