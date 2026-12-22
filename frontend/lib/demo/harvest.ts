import type { AutoCompoundSetting } from '@/lib/data/autoCompoundSettings';
import type { HarvestRecord } from '@/lib/data/harvestHistory';
import type { Position } from '@/types/position';
import type { ChainId, Reward } from '@/types/shared';
import { DEMO_POSITIONS } from './positions';
import { readSession, writeSession } from './session';

/**
 * The one record of what the demo user has claimed. The dashboard and /harvest
 * both derive their rewards from it, so they cannot disagree after a claim.
 */
export interface DemoHarvestState {
  /** Claims made in this session, newest first. */
  claims: HarvestRecord[];
  /** Auto-compound switches the user has moved, keyed by position id. */
  autoCompound: Record<string, boolean>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY = 'verdant:demo-harvest';
export const INITIAL_DEMO_HARVEST: DemoHarvestState = { claims: [], autoCompound: {} };

/** Sample claims that predate the session, so the history has something to show. */
const PAST_CLAIMS: HarvestRecord[] = [
  { token: 'EULER', protocol: 'euler', usd: 64.15, daysAgo: 16 },
  { token: 'MORPHO', protocol: 'morpho', usd: 112.4, daysAgo: 31 },
].map(({ token, protocol, usd, daysAgo }) => ({
  id: `demo-past-${daysAgo}`,
  protocol,
  chain: 'base',
  reward_token: token,
  reward_amount_usd: usd,
  tx_hash: `0xdemopast${daysAgo}`,
  created_at: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
}));

export function demoPositions({ claims }: DemoHarvestState): Position[] {
  return DEMO_POSITIONS.map((p) =>
    claims.some((c) => c.protocol === p.protocol && c.chain === p.chain)
      ? { ...p, claimableRewards: [] }
      : p,
  );
}

export function demoRewards(
  state: DemoHarvestState,
): (Reward & { protocol: string; chain: ChainId })[] {
  return demoPositions(state).flatMap((p) =>
    p.claimableRewards.map((r) => ({ ...r, protocol: p.protocol, chain: p.chain })),
  );
}

export function demoHistory({ claims }: DemoHarvestState): HarvestRecord[] {
  return [...claims, ...PAST_CLAIMS];
}

export function demoAutoCompoundSettings({
  autoCompound,
}: DemoHarvestState): AutoCompoundSetting[] {
  return DEMO_POSITIONS.filter((p) => p.positionType === 'supply').map((p) => ({
    protocol: p.protocol,
    chain: p.chain,
    asset: p.asset,
    enabled: autoCompound[p.id] ?? false,
    min_threshold_usd: null,
  }));
}

/** Claims everything a protocol owes on a chain. Claiming again changes nothing. */
export function claimDemoRewards(
  state: DemoHarvestState,
  protocol: string,
  chain: ChainId,
  txHash: string,
): DemoHarvestState {
  const claimed = demoRewards(state)
    .filter((r) => r.protocol === protocol && r.chain === chain)
    .map((r) => ({
      id: `${txHash}-${r.token}`,
      protocol,
      chain,
      reward_token: r.token,
      reward_amount_usd: r.amountUsd,
      tx_hash: txHash,
      created_at: new Date().toISOString(),
    }));
  return { ...state, claims: [...claimed, ...state.claims] };
}

export function setDemoAutoCompound(
  state: DemoHarvestState,
  setting: Pick<AutoCompoundSetting, 'protocol' | 'chain' | 'asset'>,
  enabled: boolean,
): DemoHarvestState {
  const position = DEMO_POSITIONS.find(
    (p) =>
      p.positionType === 'supply' &&
      p.protocol === setting.protocol &&
      p.chain === setting.chain &&
      p.asset === setting.asset,
  );
  if (!position) return state;
  return { ...state, autoCompound: { ...state.autoCompound, [position.id]: enabled } };
}

// ---------------------------------------------------------------------------
// Store (React reads it through `useSyncExternalStore`)
// ---------------------------------------------------------------------------

let current: DemoHarvestState | null = null;
const listeners = new Set<() => void>();

export function getDemoHarvest(): DemoHarvestState {
  current ??= readSession<DemoHarvestState>(STORAGE_KEY) ?? INITIAL_DEMO_HARVEST;
  return current;
}

export function updateDemoHarvest(change: (state: DemoHarvestState) => DemoHarvestState): void {
  current = change(getDemoHarvest());
  writeSession(STORAGE_KEY, current);
  for (const notify of listeners) notify();
}

export function subscribeDemoHarvest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
