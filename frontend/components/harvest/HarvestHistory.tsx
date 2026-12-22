'use client';

import { useState } from 'react';
import { money } from '@/components/positions/describe';
import { Row } from '@/components/ui/Row';
import { Spinner } from '@/components/ui/Spinner';
import { TxLink } from '@/components/ui/TxLink';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useHarvestHistory } from '@/hooks/useHarvestHistory';
import { isChainId, place } from './place';

/** Enough to recognise the last few claims without pushing the settings off the page. */
const SHOWN = 4;

export function HarvestHistory({ address }: { address: string }) {
  const { history, isLoading, error } = useHarvestHistory(address);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? history : history.slice(0, SHOWN);

  return (
    <section aria-labelledby="harvest-history">
      <h2 id="harvest-history" className="px-3 font-display text-[22px] font-bold">
        Harvest history
      </h2>
      {isLoading ? (
        <div role="status" className="mt-3 flex items-center gap-3 px-3 text-[15px] font-medium">
          <Spinner size="sm" />
          Loading your past claims
        </div>
      ) : error ? (
        <div className="mt-3 px-3">
          <WarningBanner message={error} variant="error" />
        </div>
      ) : history.length === 0 ? (
        <p className="mt-1 px-3 text-[15px] text-lichen-soft">
          Nothing claimed yet. Each claim is listed here with its transaction.
        </p>
      ) : (
        <>
          <ul className="mt-2">
            {shown.map((rec) => (
              <Row
                key={rec.id}
                title={rec.reward_token ?? 'Rewards'}
                detail={
                  <>
                    {place(rec.protocol, rec.chain)}
                    {rec.created_at && (
                      <span className="block">
                        {new Date(rec.created_at).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                  </>
                }
                value={rec.reward_amount_usd != null ? money(rec.reward_amount_usd) : 'Unknown'}
                action={
                  rec.tx_hash && isChainId(rec.chain) ? (
                    <TxLink
                      chain={rec.chain}
                      txHash={rec.tx_hash}
                      className="btn btn-quiet btn-sm -mr-3"
                    >
                      View tx
                    </TxLink>
                  ) : null
                }
              />
            ))}
          </ul>
          {history.length > shown.length && (
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="btn btn-quiet btn-sm mt-1"
            >
              Show all {history.length}
            </button>
          )}
        </>
      )}
    </section>
  );
}
