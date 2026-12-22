'use client';

import { useEffect, useState } from 'react';
import { useDestinations } from '@/hooks/useDestinations';
import type { DepositDestination, TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent } from '@/lib/utils/formatting';

interface DepositCardProps {
  tokenIn: TokenState;
  selectedDestination?: DepositDestination;
  isActive: boolean;
  onSelect: (dest: DepositDestination) => void;
  onFocus: () => void;
}

export function DepositCard({
  tokenIn,
  selectedDestination,
  isActive,
  onSelect,
  onFocus,
}: DepositCardProps) {
  const { destinations, isLoading, error, refetch } = useDestinations(tokenIn.token, tokenIn.chain);
  const [selectedId, setSelectedId] = useState<string | null>(selectedDestination?.id || null);

  // Keep selectedId in sync with selectedDestination when selectedDestination changes
  useEffect(() => {
    if (selectedDestination) {
      setSelectedId(selectedDestination.id);
    } else {
      setSelectedId(null);
    }
  }, [selectedDestination]);

  const handleRowClick = (dest: DepositDestination) => {
    setSelectedId(dest.id);
    onSelect(dest);
  };

  // Complete (read-only) view
  if (!isActive && selectedDestination) {
    return (
      <button
        type="button"
        onClick={onFocus}
        className="w-56 min-h-48 text-left bg-floor-bank/40 border border-floor-step rounded-xl p-4 cursor-pointer hover:border-lichen transition-all flex flex-col justify-between"
      >
        <div>
          <div className="text-sm text-lichen-soft mb-2">Deposit</div>
          <div className="font-semibold text-lichen text-sm leading-snug">
            {selectedDestination.displayName}
          </div>
          <div className="text-sm text-lichen-soft mt-1">
            {getChainDisplayName(selectedDestination.chain)} ·{' '}
            <span className="font-semibold text-lichen">
              {formatPercent(selectedDestination.apy)}
            </span>
            {selectedDestination.apyMean30d != null && (
              <span className="text-lichen-soft ml-1">
                ({formatPercent(selectedDestination.apyMean30d)} 30d avg)
              </span>
            )}
            {selectedDestination.lockPeriodDays != null && (
              <span className="ml-1 text-primrose">
                · 🔒 {selectedDestination.lockPeriodDays}d lock
              </span>
            )}
          </div>
        </div>
        <div className="mt-4 pt-2 border-t border-floor-step text-sm text-lichen-soft">
          → {selectedDestination.outputTokenSymbol}
        </div>
      </button>
    );
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
          {isLoading && (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 bg-floor-bank/60 rounded animate-pulse" />
              ))}
            </div>
          )}

          {error && !isLoading && (
            <div className="text-sm text-rowan-pale text-center py-4">
              Failed to load destinations.{' '}
              <button
                type="button"
                onClick={() => refetch()}
                className="underline font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {!isLoading &&
            !error &&
            destinations.map((dest) => {
              const isSel = dest.id === selectedId;
              return (
                <button
                  type="button"
                  key={dest.id}
                  onClick={() => handleRowClick(dest)}
                  className={`w-full text-left p-2 rounded text-sm cursor-pointer border transition-colors ${
                    isSel
                      ? 'bg-floor-step/50 border-lichen border-l-2'
                      : 'border-floor-step hover:bg-floor-step/50'
                  }`}
                >
                  {/* Name row */}
                  <div className="font-medium text-lichen leading-snug flex items-center gap-1 flex-wrap">
                    {dest.displayName}
                    {dest.lockPeriodDays != null && (
                      <span
                        className="text-sm bg-primrose/10 text-primrose border border-primrose/25
                                     px-1 py-0.5 rounded font-semibold  "
                      >
                        🔒 {dest.lockPeriodDays}d
                      </span>
                    )}
                    {dest.lockDescription && dest.lockPeriodDays == null && (
                      <span
                        className="text-sm bg-primrose/10 text-primrose border border-primrose/25
                                     px-1 py-0.5 rounded font-semibold  "
                      >
                        🔒 Locked
                      </span>
                    )}
                  </div>

                  {/* APY row */}
                  <div className="flex items-center justify-between mt-1 text-sm">
                    <span className="text-lichen-soft">{getChainDisplayName(dest.chain)}</span>
                    <div className="flex items-center gap-1.5">
                      {dest.apyMean30d != null && (
                        <span className="text-lichen-soft">
                          {formatPercent(dest.apyMean30d)} 30d
                        </span>
                      )}
                      <span className="font-semibold text-lichen">{formatPercent(dest.apy)}</span>
                    </div>
                  </div>

                  {/* Reward tokens */}
                  {dest.rewardTokens.length > 0 && (
                    <div className="flex gap-1 mt-1 flex-wrap">
                      {dest.rewardTokens.slice(0, 3).map((addr) => (
                        <span
                          key={addr}
                          className="text-sm bg-floor-bank/40 text-lichen-soft
                                   border border-floor-step px-1 py-0.5 rounded "
                        >
                          +{addr.slice(0, 6)}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}

          {!isLoading && !error && destinations.length === 0 && (
            <div className="text-sm text-lichen-soft text-center py-6">
              No supported destinations for {tokenIn.token} on {getChainDisplayName(tokenIn.chain)}.
              {tokenIn.token === 'ETH' &&
                ' Lending markets take WETH, so add a swap to WETH first.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
