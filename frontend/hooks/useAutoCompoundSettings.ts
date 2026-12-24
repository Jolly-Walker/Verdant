'use client';

import { useCallback } from 'react';
import { useDemoAutoCompoundSettings } from '@/hooks/useDemoHarvest';
import { useFetchedList } from '@/hooks/useFetchedList';
import type { AutoCompoundSetting } from '@/lib/data/autoCompoundSettings';
import { isDemoMode } from '@/lib/demo/wallet';

export interface UseAutoCompoundSettingsReturn {
  settings: AutoCompoundSetting[];
  isLoading: boolean;
  error: string | null;
  /** Rejects when the change was not saved. */
  setEnabled: (setting: AutoCompoundSetting, enabled: boolean) => Promise<void>;
}

export const useAutoCompoundSettings: (address: string) => UseAutoCompoundSettingsReturn =
  isDemoMode() ? useDemoAutoCompoundSettings : useRealAutoCompoundSettings;

function useRealAutoCompoundSettings(address: string): UseAutoCompoundSettingsReturn {
  const {
    items: settings,
    setItems: setSettings,
    isLoading,
    error,
  } = useFetchedList<AutoCompoundSetting>({
    url: `/api/harvest/settings?address=${address}`,
    field: 'settings',
    failureMessage: 'Could not load auto-compound settings. Please try again.',
  });

  const setEnabled = useCallback(
    async (setting: AutoCompoundSetting, enabled: boolean) => {
      const { protocol, chain, asset } = setting;
      const res = await fetch('/api/harvest/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, protocol, chain, asset, enabled }),
      });
      if (!res.ok) throw new Error('Could not save the setting. Please try again.');
      setSettings((prev) =>
        prev.map((s) =>
          s.protocol === protocol && s.chain === chain && s.asset === asset ? { ...s, enabled } : s,
        ),
      );
    },
    [address, setSettings],
  );

  return { settings, isLoading, error, setEnabled };
}
