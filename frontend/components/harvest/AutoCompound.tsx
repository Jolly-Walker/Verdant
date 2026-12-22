'use client';

import { useEffect, useState } from 'react';
import { FieldError } from '@/components/ui/FieldError';
import { Spinner } from '@/components/ui/Spinner';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useAutoCompoundSettings } from '@/hooks/useAutoCompoundSettings';
import type { AutoCompoundSetting } from '@/lib/data/autoCompoundSettings';
import { place } from './place';

export function AutoCompound({ address }: { address: string }) {
  const { settings, isLoading, error, setEnabled } = useAutoCompoundSettings(address);
  // The load starts in an effect, so the first render is loading too even though
  // `isLoading` does not say so yet.
  const [asked, setAsked] = useState(false);
  useEffect(() => setAsked(true), []);

  return (
    <section aria-labelledby="auto-compound">
      <h2 id="auto-compound" className="px-3 font-display text-[22px] font-bold">
        Auto-compound
      </h2>
      <p className="mt-1 px-3 text-[15px] text-lichen-soft">
        When on, harvested rewards are re-deposited into the same position.
      </p>
      {settings.length > 0 ? (
        <ul className="mt-2">
          {settings.map((setting) => (
            <AutoCompoundSwitch
              key={`${setting.protocol}-${setting.chain}-${setting.asset}`}
              setting={setting}
              onToggle={(enabled) => setEnabled(setting, enabled)}
            />
          ))}
        </ul>
      ) : isLoading || !asked ? (
        <div role="status" className="mt-3 flex items-center gap-3 px-3 text-[15px] font-medium">
          <Spinner size="sm" />
          Loading your settings
        </div>
      ) : error ? (
        <div className="mt-3 px-3">
          <WarningBanner message={error} variant="error" />
        </div>
      ) : (
        <p className="mt-3 px-3 text-[15px] font-medium">
          You have no positions that can compound.
        </p>
      )}
    </section>
  );
}

interface AutoCompoundSwitchProps {
  setting: AutoCompoundSetting;
  /** Rejects when the change was not saved. */
  onToggle: (enabled: boolean) => Promise<void>;
}

function AutoCompoundSwitch({ setting, onToggle }: AutoCompoundSwitchProps) {
  const [isUpdating, setIsUpdating] = useState(false);
  const [enabled, setEnabled] = useState(setting.enabled);
  const [error, setError] = useState<string | null>(null);
  const where = place(setting.protocol, setting.chain);

  const handleToggle = async () => {
    const next = !enabled;
    setIsUpdating(true);
    setError(null);
    setEnabled(next);
    try {
      await onToggle(next);
    } catch (e) {
      setEnabled(!next);
      setError(e instanceof Error ? e.message : 'Could not save the setting. Please try again.');
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <li className="px-3">
      <div className="flex min-h-[58px] items-center justify-between gap-4 leading-tight">
        <div>
          <p className="text-[16px] font-semibold">{setting.asset}</p>
          <p className="text-[14px] font-medium text-lichen-soft">{where}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={`Auto-compound ${setting.asset}, ${where}`}
          id={`autocompound-toggle-${setting.protocol}-${setting.chain}-${setting.asset}`}
          onClick={handleToggle}
          disabled={isUpdating}
          className="flex min-h-[44px] items-center gap-3 text-[15px] font-semibold disabled:cursor-not-allowed"
        >
          {enabled ? 'On' : 'Off'}
          <span
            className={`flex h-7 w-12 items-center rounded-full p-1 transition-colors duration-200 ${enabled ? 'bg-lichen' : 'bg-floor-bank'} ${isUpdating ? 'opacity-50' : ''}`}
          >
            <span
              className={`h-5 w-5 rounded-full transition-transform duration-200 ${enabled ? 'translate-x-5 bg-floor-bank' : 'bg-lichen-soft'}`}
            />
          </span>
        </button>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </li>
  );
}
