'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { MossGround, MossPath } from '@/components/moss/MossGround';
import { Clearing } from '@/components/ui/Clearing';
import { ConnectButton } from '@/components/wallet/ConnectButton';
import { useWallet } from '@/hooks/useWallet';
import { isDemoMode } from '@/lib/demo/wallet';

/** One sequence, start to finish. The figures are the sample portfolio's. */
const EXAMPLE = [
  { id: 'withdraw', name: 'Withdraw', what: 'USDC from Aave on Arbitrum, where it earns 4.20%' },
  { id: 'bridge', name: 'Bridge', what: 'The USDC from Arbitrum to Base' },
  { id: 'supply', name: 'Supply', what: 'USDC to Morpho on Base, where it earns 6.80%' },
];

/** Stacked on a phone, the steps need moss of their own to walk between. Side by side they stand in it. */
const BANK = { top: 84, bottom: 170 };
/** The trail climbs as it goes. */
const RISE = ['lg:mt-[68px]', 'lg:mt-[34px]', ''];

export default function Home() {
  const { isConnected, isMounted, enableDebug } = useWallet();
  const router = useRouter();

  // The demo wallet is always connected, so redirecting on it would skip this page.
  const isDemo = isDemoMode();

  useEffect(() => {
    if (!isDemo && isMounted && isConnected) {
      router.push('/dashboard');
    }
  }, [isDemo, isConnected, isMounted, router]);

  if (!isMounted) return null;

  return (
    <MossGround edges={{ bottom: 270, 'bottom right': 340 }} className="flex min-h-dvh flex-col">
      <main className="flex flex-1 flex-col justify-between">
        <Clearing
          tone="fern"
          bleed="top left right"
          flush
          className="px-5 pb-8 pt-12 sm:px-10 lg:px-16 lg:pt-12"
        >
          <h1 className="-ml-[0.04em] font-display text-[clamp(76px,20.5vw,400px)] font-black leading-[0.86] tracking-[-0.035em]">
            Verdant
          </h1>
          <div className="mt-8 flex flex-col gap-8 lg:mt-10 lg:flex-row lg:items-end lg:justify-between">
            <p className="max-w-[24em] text-xl font-medium leading-snug sm:text-[26px]">
              Every allocation is yours to decide. Verdant makes executing it fast, simulated, and
              transparent.
            </p>
            {isDemo ? (
              <div className="shrink-0 lg:text-right">
                <Link href="/dashboard" className="btn btn-primary btn-lg w-full sm:w-auto">
                  Open the demo dashboard
                </Link>
                <p className="mt-3 text-[15px] text-lichen-soft">
                  Sample portfolio, simulated transactions. No wallet needed.
                </p>
              </div>
            ) : (
              <div className="flex shrink-0 flex-col items-start gap-2 sm:flex-row sm:items-center">
                <ConnectButton />
                <button type="button" onClick={enableDebug} className="btn btn-quiet -ml-5 sm:ml-0">
                  Enter Debug Mode
                </button>
              </div>
            )}
          </div>
          <p className="mt-14 text-[17px] text-lichen-soft lg:mt-10">
            For example, this sequence moves USDC to a better rate.
          </p>
        </Clearing>

        <section
          aria-label="An example sequence"
          className="px-5 pb-24 pt-16 sm:px-10 lg:px-16 lg:pb-7 lg:pt-20"
        >
          <ol className="flex flex-col gap-24 lg:flex-row lg:items-start lg:justify-between">
            {EXAMPLE.map(({ id, name, what }, i) => (
              <li key={id} className={`lg:w-[30%] ${RISE[i]}`}>
                <Clearing id={id} bank={BANK} radius={60} flush className="py-8 sm:px-10 lg:py-10">
                  <h2 className="font-display text-[32px] font-black leading-tight">{name}</h2>
                  <p className="mt-1.5 max-w-[17em] text-[17px] leading-snug text-lichen-soft">
                    {what}
                  </p>
                </Clearing>
              </li>
            ))}
          </ol>
          <MossPath from="withdraw" to="bridge" />
          <MossPath from="bridge" to="supply" />
        </section>
      </main>
    </MossGround>
  );
}
