'use client';

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import type { UseAutoCompoundSettingsReturn } from '@/hooks/useAutoCompoundSettings';
import type { UseHarvestReturn } from '@/hooks/useHarvest';
import type { UseHarvestHistoryReturn } from '@/hooks/useHarvestHistory';
import type { UseRewardsReturn } from '@/hooks/useRewards';
import type { AutoCompoundSetting } from '@/lib/data/autoCompoundSettings';
import {
  claimDemoRewards,
  type DemoHarvestState,
  demoAutoCompoundSettings,
  demoHistory,
  demoRewards,
  getDemoHarvest,
  INITIAL_DEMO_HARVEST,
  setDemoAutoCompound,
  subscribeDemoHarvest,
  updateDemoHarvest,
} from '@/lib/demo/harvest';
import { delay, demoTxHash } from '@/lib/demo/simulate';
import type { ChainId } from '@/types/shared';

const SIMULATION_MS = 900;
const SIGNING_MS = 800;

export function useDemoHarvestState(): DemoHarvestState {
  return useSyncExternalStore(subscribeDemoHarvest, getDemoHarvest, () => INITIAL_DEMO_HARVEST);
}

export function useDemoHarvest(): UseHarvestReturn {
  const [phase, setPhase] = useState<'idle' | 'simulating' | 'signing'>('idle');
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);

  const harvest = useCallback(async (protocol: string, chain: ChainId) => {
    setPhase('simulating');
    await delay(SIMULATION_MS);
    setPhase('signing');
    await delay(SIGNING_MS);
    const txHash = demoTxHash(`${protocol}${chain}`);
    updateDemoHarvest((state) => claimDemoRewards(state, protocol, chain, txHash));
    setLastTxHash(txHash);
    setPhase('idle');
    return true;
  }, []);

  return {
    harvest,
    isSimulating: phase === 'simulating',
    isSigning: phase === 'signing',
    error: null,
    lastTxHash,
  };
}

export function useDemoRewards(): UseRewardsReturn {
  const state = useDemoHarvestState();
  const rewards = useMemo(() => demoRewards(state), [state]);
  return { rewards, isLoading: false, error: null, refetch: noop };
}

export function useDemoHarvestHistory(): UseHarvestHistoryReturn {
  const state = useDemoHarvestState();
  return { history: useMemo(() => demoHistory(state), [state]), isLoading: false, error: null };
}

export function useDemoAutoCompoundSettings(): UseAutoCompoundSettingsReturn {
  const state = useDemoHarvestState();
  return {
    settings: useMemo(() => demoAutoCompoundSettings(state), [state]),
    isLoading: false,
    error: null,
    setEnabled: saveDemoSetting,
  };
}

function noop() {}

async function saveDemoSetting(setting: AutoCompoundSetting, enabled: boolean): Promise<void> {
  updateDemoHarvest((state) => setDemoAutoCompound(state, setting, enabled));
}
