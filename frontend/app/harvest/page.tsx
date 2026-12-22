'use client';

import { useEffect, useState } from 'react';
import { HarvestButton } from '@/components/harvest/HarvestButton';
import { RewardsList } from '@/components/harvest/RewardsList';
import { Page } from '@/components/layout/Page';
import { Badge } from '@/components/ui/Badge';
import { Clearing } from '@/components/ui/Clearing';
import { Spinner } from '@/components/ui/Spinner';
import { TxLink } from '@/components/ui/TxLink';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useAutoCompoundSettings } from '@/hooks/useAutoCompoundSettings';
import { useHarvestHistory } from '@/hooks/useHarvestHistory';
import { type AggregatedReward, useRewards } from '@/hooks/useRewards';
import { useWallet } from '@/hooks/useWallet';
import type { AutoCompoundSetting } from '@/lib/data/autoCompoundSettings';
import { ALL_CHAINS, type ChainId } from '@/types/shared';

// ─── Sub-components ───────────────────────────────────────────────────────────

const PROTOCOL_LABELS: Record<string, string> = {
  aave: 'Aave V3',
  morpho: 'Morpho',
  euler: 'Euler',
  pendle: 'Pendle',
};

const CHAIN_LABELS: Record<string, string> = {
  ethereum: 'Ethereum',
  arbitrum: 'Arbitrum',
  base: 'Base',
};

/** Muted chain identity tints (see `verdant.chain` in tailwind.config.ts). */
const CHAIN_COLORS: Record<string, string> = {
  ethereum: 'text-lichen-soft bg-floor-step/50 border-floor-step',
  arbitrum: 'text-lichen-soft bg-floor-step/50 border-floor-step',
  base: 'text-lichen-soft bg-floor-step/50 border-floor-step',
};

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Clearing className="flex flex-col gap-1">
      <p className="text-sm text-lichen-soft">{label}</p>
      <p className="text-2xl font-bold text-lichen">{value}</p>
      {sub && <p className="text-sm text-lichen-soft">{sub}</p>}
    </Clearing>
  );
}

function ProtocolRewardGroup({
  protocol,
  rewards,
  onClaimed,
}: {
  protocol: string;
  rewards: AggregatedReward[];
  onClaimed: () => void;
}) {
  const protocolLabel = PROTOCOL_LABELS[protocol] ?? protocol;
  const chains = [...new Set(rewards.map((r) => r.chain))] as ChainId[];
  const totalUsd = rewards.reduce((s, r) => s + r.amountUsd, 0);

  return (
    <div className="bg-floor-wet border border-floor-step rounded-xl overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-floor-step bg-floor-bank/30">
        <div className="flex items-center gap-3">
          <span className="font-display font-bold text-lg text-lichen">{protocolLabel}</span>
          <div className="flex gap-1">
            {chains.map((c) => (
              <span
                key={c}
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-sm font-semibold border ${CHAIN_COLORS[c] ?? 'text-lichen-soft bg-floor-bank/40 border-floor-step'}`}
              >
                {CHAIN_LABELS[c] ?? c}
              </span>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-lichen font-semibold">${totalUsd.toFixed(2)}</span>
          {chains.map((chain) => {
            const chainRewards = rewards.filter((r) => r.chain === chain);
            const chainUsd = chainRewards.reduce((s, r) => s + r.amountUsd, 0);
            return (
              <HarvestButton
                key={chain}
                protocol={protocol}
                chain={chain}
                rewardsUsd={chainUsd}
                onSuccess={onClaimed}
              />
            );
          })}
        </div>
      </div>

      {/* Reward rows */}
      <div className="px-5 py-4">
        <RewardsList rewards={rewards} />
      </div>
    </div>
  );
}

/** `harvest_history.chain` is an unconstrained text column. */
function isChainId(chain: string): chain is ChainId {
  return ALL_CHAINS.some((c) => c === chain);
}

function HarvestHistory({ address }: { address: string }) {
  const { history, isLoading, error } = useHarvestHistory(address);

  if (isLoading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner size="md" />
      </div>
    );
  }

  if (error) return <WarningBanner message={error} variant="error" />;

  if (history.length === 0) {
    return (
      <div className="text-center py-8 text-lichen-soft text-sm">
        No harvest history yet. Claim your first rewards above.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-lichen-soft text-sm border-b border-floor-step">
            <th className="text-left pb-3 pr-4">Protocol</th>
            <th className="text-left pb-3 pr-4">Chain</th>
            <th className="text-left pb-3 pr-4">Token</th>
            <th className="text-right pb-3 pr-4">Amount (USD)</th>
            <th className="text-left pb-3 pr-4">Tx</th>
            <th className="text-left pb-3">Date</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-floor-step/60">
          {history.map((rec) => (
            <tr key={rec.id} className="hover:bg-floor-step/50 transition-colors">
              <td className="py-3 pr-4">
                <Badge variant="default">{PROTOCOL_LABELS[rec.protocol] ?? rec.protocol}</Badge>
              </td>
              <td className="py-3 pr-4 text-lichen-soft">{CHAIN_LABELS[rec.chain] ?? rec.chain}</td>
              <td className="py-3 pr-4 text-lichen">{rec.reward_token ?? '—'}</td>
              <td className="py-3 pr-4 text-right text-lichen font-medium">
                {rec.reward_amount_usd != null ? `$${rec.reward_amount_usd.toFixed(2)}` : '—'}
              </td>
              <td className="py-3 pr-4">
                {rec.tx_hash && isChainId(rec.chain) ? (
                  <TxLink
                    chain={rec.chain}
                    txHash={rec.tx_hash}
                    className="text-foxglove-pale hover:underline text-sm"
                  >
                    {rec.tx_hash.slice(0, 10)}…
                  </TxLink>
                ) : (
                  '—'
                )}
              </td>
              <td className="py-3 text-lichen-soft text-sm">
                {rec.created_at ? new Date(rec.created_at).toLocaleDateString() : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AutoCompoundToggle({
  setting,
  onToggle,
}: {
  setting: AutoCompoundSetting;
  onToggle: (enabled: boolean) => Promise<void>;
}) {
  const [isUpdating, setIsUpdating] = useState(false);
  const [enabled, setEnabled] = useState(setting.enabled);

  const handleToggle = async () => {
    setIsUpdating(true);
    const next = !enabled;
    setEnabled(next);
    try {
      await onToggle(next);
    } catch {
      setEnabled(!next); // revert on failure
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="flex items-center justify-between py-3 border-b border-floor-step/60 last:border-0">
      <div>
        <p className="text-lichen text-sm font-medium">
          {PROTOCOL_LABELS[setting.protocol] ?? setting.protocol}
          {' · '}
          <span className="text-lichen-soft">{setting.asset}</span>
        </p>
        <p className="text-lichen-soft text-sm capitalize">
          {CHAIN_LABELS[setting.chain] ?? setting.chain}
        </p>
      </div>
      <button
        type="button"
        id={`autocompound-toggle-${setting.protocol}-${setting.chain}-${setting.asset}`}
        onClick={handleToggle}
        disabled={isUpdating}
        className={`
          relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200
          ${enabled ? 'bg-lichen' : 'bg-floor-step'}
          ${isUpdating ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
        `}
        role="switch"
        aria-checked={enabled}
      >
        <span
          className={`
            inline-block h-4 w-4 transform rounded-full bg-floor-bank  transition-transform duration-200
            ${enabled ? 'translate-x-6' : 'translate-x-1'}
          `}
        />
      </button>
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function HarvestPage() {
  const { evmAddress, isConnected, isMounted } = useWallet();
  const { rewards, totalRewardsUsd, byProtocol, isLoading, error, refetch } = useRewards();
  const [activeTab, setActiveTab] = useState<'rewards' | 'history' | 'settings'>('rewards');
  const {
    settings: autoCompoundSettings,
    isLoading: isLoadingSettings,
    error: settingsError,
    setEnabled: setAutoCompoundEnabled,
  } = useAutoCompoundSettings(evmAddress);

  // Kick off rewards fetch when mounted
  useEffect(() => {
    if (isMounted && isConnected && evmAddress) {
      refetch();
    }
  }, [isMounted, isConnected, evmAddress, refetch]);

  const protocols = Object.keys(byProtocol);
  const rewardCount = rewards.length;
  // A failed load is unknown, not zero.
  const rewardsUnknown = error !== null && rewardCount === 0;

  // ── Not connected state ──────────────────────────────────────────────────
  if (!isMounted || !isConnected) {
    return (
      <Page>
        <h1 className="mt-16 font-display text-4xl font-black">Connect your wallet</h1>
        <p className="mt-3 text-lichen-soft">
          Connect a wallet to view and claim your protocol rewards
        </p>
      </Page>
    );
  }

  return (
    <Page>
      <div className="flex flex-col gap-8 pt-4">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl font-black md:text-5xl">Harvest</h1>
            <p className="text-lichen-soft text-sm mt-2">
              Claim rewards from your DeFi positions across all protocols
            </p>
          </div>
          <button
            type="button"
            id="harvest-refresh-btn"
            onClick={refetch}
            disabled={isLoading}
            className="btn btn-secondary"
          >
            {isLoading ? (
              <Spinner size="sm" />
            ) : (
              <svg
                aria-hidden="true"
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
            )}
            Refresh
          </button>
        </header>

        {/* ── Stats row ───────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <StatCard
            label="Total Claimable"
            value={rewardsUnknown ? '—' : `$${totalRewardsUsd.toFixed(2)}`}
            sub={
              isLoading
                ? 'Fetching…'
                : rewardsUnknown
                  ? 'could not load'
                  : `across ${protocols.length} protocol${protocols.length !== 1 ? 's' : ''}`
            }
          />
          <StatCard
            label="Reward Entries"
            value={rewardsUnknown ? '—' : String(rewardCount)}
            sub={
              isLoading ? 'Fetching…' : rewardsUnknown ? 'could not load' : 'distinct reward tokens'
            }
          />
          <StatCard
            label="Auto-compound"
            value={
              settingsError
                ? '—'
                : `${autoCompoundSettings.filter((s) => s.enabled).length} / ${autoCompoundSettings.length}`
            }
            sub={settingsError ? 'could not load' : 'positions enabled'}
          />
        </div>

        {/* ── Error banner ────────────────────────────────────────────────── */}
        {error && <WarningBanner message={error} variant="error" />}

        {/* ── Tabs ────────────────────────────────────────────────────────── */}
        <div className="flex border-b border-floor-step">
          {(['rewards', 'history', 'settings'] as const).map((tab) => (
            <button
              type="button"
              key={tab}
              id={`harvest-tab-${tab}`}
              onClick={() => setActiveTab(tab)}
              className={`
                px-5 py-3 text-sm font-medium capitalize transition-colors border-b-2 -mb-px
                ${
                  activeTab === tab
                    ? 'text-lichen border-lichen'
                    : 'text-lichen-soft border-transparent hover:text-lichen'
                }
              `}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* ── Tab: Rewards ────────────────────────────────────────────────── */}
        {activeTab === 'rewards' && (
          <div className="flex flex-col gap-4">
            {isLoading && protocols.length === 0 ? (
              <div className="flex flex-col gap-4">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-48 bg-floor-wet border border-floor-step rounded-xl animate-pulse"
                  />
                ))}
              </div>
            ) : rewardsUnknown ? null : protocols.length === 0 ? (
              <div className="text-center py-16">
                <div className="text-5xl mb-4">🌱</div>
                <p className="text-lichen font-medium">No claimable rewards</p>
                <p className="text-lichen-soft text-sm mt-1">
                  Your positions will start accruing rewards over time
                </p>
              </div>
            ) : (
              protocols.map((protocol) => (
                <ProtocolRewardGroup
                  key={protocol}
                  protocol={protocol}
                  rewards={byProtocol[protocol]}
                  onClaimed={refetch}
                />
              ))
            )}
          </div>
        )}

        {/* ── Tab: History ────────────────────────────────────────────────── */}
        {activeTab === 'history' && evmAddress && (
          <Clearing>
            <h2 className="font-display font-bold text-xl text-lichen mb-5">Harvest History</h2>
            <HarvestHistory address={evmAddress} />
          </Clearing>
        )}

        {/* ── Tab: Settings ───────────────────────────────────────────────── */}
        {activeTab === 'settings' && (
          <Clearing>
            <h2 className="font-display font-bold text-xl text-lichen mb-1">
              Auto-Compound Settings
            </h2>
            <p className="text-lichen-soft text-sm mb-5">
              When enabled, harvested rewards are automatically re-deposited into the same position.
            </p>
            {isLoadingSettings ? (
              <div className="flex justify-center py-6">
                <Spinner size="md" />
              </div>
            ) : settingsError ? (
              <WarningBanner message={settingsError} variant="error" />
            ) : autoCompoundSettings.length === 0 ? (
              <p className="text-lichen-soft text-sm text-center py-6">
                No positions available for auto-compounding
              </p>
            ) : (
              <div>
                {autoCompoundSettings.map((setting) => (
                  <AutoCompoundToggle
                    key={`${setting.protocol}-${setting.chain}-${setting.asset}`}
                    setting={setting}
                    onToggle={(enabled) => setAutoCompoundEnabled(setting, enabled)}
                  />
                ))}
              </div>
            )}
          </Clearing>
        )}
      </div>
    </Page>
  );
}
