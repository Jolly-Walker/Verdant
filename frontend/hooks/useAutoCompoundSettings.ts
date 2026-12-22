'use client';

import { useCallback, useEffect, useState } from 'react';
import { useDemoAutoCompoundSettings } from '@/hooks/useDemoHarvest';
import type { AutoCompoundSetting } from '@/lib/data/autoCompoundSettings';

// process.env.NEXT_PUBLIC_DEMO_MODE is a build-time constant — it never
// changes between renders, so branching on it is safe and the eslint
// rules-of-hooks suppression below is intentional and documented.
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export interface UseAutoCompoundSettingsReturn {
  settings: AutoCompoundSetting[];
  isLoading: boolean;
  error: string | null;
  /** Rejects when the change was not saved, so the caller can revert its switch. */
  setEnabled: (setting: AutoCompoundSetting, enabled: boolean) => Promise<void>;
}

export function useAutoCompoundSettings(
  address: string | undefined,
): UseAutoCompoundSettingsReturn {
  if (IS_DEMO) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useDemoAutoCompoundSettings();
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useRealAutoCompoundSettings(address);
}

function useRealAutoCompoundSettings(address: string | undefined): UseAutoCompoundSettingsReturn {
  const [settings, setSettings] = useState<AutoCompoundSetting[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!address) return;
    setIsLoading(true);
    setError(null);
    fetch(`/api/harvest/settings?address=${address}`)
      .then((r) => {
        if (!r.ok) throw new Error(`Harvest settings API error: ${r.status}`);
        return r.json();
      })
      .then((d) => setSettings(d.settings ?? []))
      .catch((err) => {
        console.error(err);
        setError('Could not load auto-compound settings. Please try again.');
      })
      .finally(() => setIsLoading(false));
  }, [address]);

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
    [address],
  );

  return { settings, isLoading, error, setEnabled };
}
