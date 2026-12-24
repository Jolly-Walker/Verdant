'use client';

import { useCallback, useMemo, useState } from 'react';
import { useDestinations } from '@/hooks/useDestinations';
import { usePositions } from '@/hooks/usePositions';
import { isDemoMode } from '@/lib/demo/wallet';
import { readHeldLoan } from '@/lib/sequencer/loanSafety';
import { computeOptimalCycles } from '@/lib/sequencer/templates/deleverageAave';
import { toTokenBaseUnits } from '@/lib/utils/units';
import {
  pickVault,
  type TemplateParamValues,
  type VaultChoices,
} from '@/lib/validation/templateParams';
import type { TemplateId, TemplateParams } from '@/types/sequencer';
import type { ChainId, ProtocolId } from '@/types/shared';

/** Typed single-field setter handed to `TemplateParamsForm`. */
export type SetTemplateParam = <K extends keyof TemplateParamValues>(
  key: K,
  value: TemplateParamValues[K],
) => void;

const DEFAULT_CYCLES = 2;

const DEFAULTS: TemplateParamValues = {
  asset: 'USDC',
  borrowAsset: 'USDC',
  collateralAsset: 'WETH',
  amount: '100',
  collateralAmount: '1',
  cycles: DEFAULT_CYCLES,
  fromChain: 'ethereum',
  toChain: 'arbitrum',
  fromProtocol: 'aave',
  toProtocol: 'aave',
  ptAddress: '',
  fromVault: '',
  toVault: '',
};

/**
 * Owns the template-parameter form state shared by the sequence modal
 * (`components/sequence/SequenceModal.tsx`) and the standalone sequence page
 * (`app/sequence/page.tsx`). The two call sites differ only in where the
 * initial values come from — modal props vs. `useSearchParams()` — so both
 * hand `hydrate` a plain string record and render `TemplateParamsForm`.
 *
 * `buildParams` is the single source of truth for the state -> `TemplateParams`
 * mapping that `/api/sequencer/plan` turns into real transactions; keep any
 * change to it in step with the matching template builder in `lib/sequencer/templates/`.
 */
export function useTemplateParams() {
  const [values, setValues] = useState<TemplateParamValues>(DEFAULTS);
  const { positions, isLoading } = usePositions();

  /**
   * The held loan the form names: the source of every health factor it shows or
   * submits. `null` while the positions load.
   */
  const loan = useMemo(
    () =>
      isLoading
        ? null
        : readHeldLoan(positions, {
            protocol: values.fromProtocol,
            chain: values.fromChain,
            borrowAsset: values.borrowAsset,
            collateralAsset: values.collateralAsset,
          }),
    [
      isLoading,
      positions,
      values.fromProtocol,
      values.fromChain,
      values.borrowAsset,
      values.collateralAsset,
    ],
  );

  const { asset, fromChain, toChain, toProtocol } = values;
  const needsVaultList = !isDemoMode() && toProtocol === 'morpho';
  const {
    destinations,
    isLoading: isLoadingVaults,
    error: vaultError,
  } = useDestinations(needsVaultList ? asset : '', toChain);

  /** The Morpho vaults to choose from. The demo names no vaults, so it has none. */
  const vaults = useMemo<VaultChoices | undefined>(() => {
    if (isDemoMode()) return undefined;
    // Until the new list arrives, the last one may be for another token or chain.
    const isStale = destinations.some((d) => d.token !== asset || d.chain !== toChain);
    return {
      from: isLoading
        ? null
        : positions.flatMap((p) =>
            p.protocol === 'morpho' &&
            p.positionType === 'supply' &&
            p.chain === fromChain &&
            p.asset === asset &&
            typeof p.metadata.vaultAddress === 'string'
              ? [
                  {
                    address: p.metadata.vaultAddress,
                    name: String(p.metadata.vaultName ?? p.metadata.vaultAddress),
                  },
                ]
              : [],
          ),
      to:
        isLoadingVaults || isStale
          ? null
          : destinations.flatMap((d) =>
              d.protocol === 'morpho' && d.vaultAddress
                ? [{ address: d.vaultAddress, name: d.displayName.replace(/^Morpho — /, '') }]
                : [],
            ),
      toFailed: !!vaultError,
    };
  }, [isLoading, positions, asset, fromChain, toChain, destinations, isLoadingVaults, vaultError]);

  const setValue = useCallback<SetTemplateParam>((key, value) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  }, []);

  /**
   * Reset to defaults, then apply whatever the caller supplies. Unknown keys are
   * ignored, and a blank/absent value always falls back to the default.
   */
  const hydrate = useCallback(
    (raw: Partial<Record<string, string>>, template?: TemplateId | null) => {
      const next: TemplateParamValues = { ...DEFAULTS };

      if (raw.asset) next.asset = raw.asset;
      if (raw.amount) next.amount = raw.amount;
      if (raw.ptAddress) next.ptAddress = raw.ptAddress;
      if (raw.chain) {
        next.fromChain = raw.chain as ChainId;
        next.toChain = raw.chain as ChainId; // default to same chain unless overridden
      }
      if (raw.protocol) next.fromProtocol = raw.protocol as ProtocolId;
      if (raw.borrowAsset) next.borrowAsset = raw.borrowAsset;
      if (raw.collateralAsset) next.collateralAsset = raw.collateralAsset;
      if (raw.collateralAmount) next.collateralAmount = raw.collateralAmount;

      const resolvedTemplate = template ?? undefined;

      if (raw.cycles) {
        next.cycles = parseInt(raw.cycles, 10) || DEFAULT_CYCLES;
      } else if (resolvedTemplate === 'deleverageAave' || resolvedTemplate === undefined) {
        // Deliberately permissive (this is the old SequenceModal behaviour, kept
        // over the stricter `=== 'deleverageAave'` check the page used): when no
        // template is pre-selected the user may still pick deleverageAave in the
        // selector, and by then the position's debt/collateral figures are gone.
        // Deriving cycles up front costs nothing for the other templates, which
        // never read the field.
        if (raw.totalDebtUsd && raw.totalCollateralUsd) {
          const debtUsd = parseFloat(raw.totalDebtUsd);
          const collUsd = parseFloat(raw.totalCollateralUsd);
          if (debtUsd > 0 && collUsd > 0) {
            const lt = (parseFloat(raw.healthFactor ?? '') * debtUsd) / collUsd;
            next.cycles = computeOptimalCycles(debtUsd, collUsd, lt);
          }
        }
      }

      setValues(next);
    },
    [],
  );

  /**
   * Map the current form state onto the `TemplateParams` shape for `templateId`.
   * The form holds token units, as typed; the params carry base units.
   */
  const buildParams = useCallback(
    (templateId: TemplateId): TemplateParams => {
      const {
        asset,
        borrowAsset,
        collateralAsset,
        amount,
        collateralAmount,
        cycles,
        fromChain,
        toChain,
        fromProtocol,
        toProtocol,
        ptAddress,
      } = values;
      const toVaultAddress =
        toProtocol === 'morpho' ? pickVault(values.toVault, vaults?.to ?? null) : undefined;

      if (templateId === 'bridgeAndDeposit') {
        return {
          asset,
          amount: toTokenBaseUnits(amount, asset),
          fromChain,
          toChain,
          fromProtocol: 'wallet',
          toProtocol,
          toVaultAddress,
        };
      }

      if (templateId === 'repayAndWithdraw') {
        return {
          borrowAsset,
          borrowAmount: toTokenBaseUnits(amount, borrowAsset),
          collateralAsset,
          collateralAmount: toTokenBaseUnits(collateralAmount, collateralAsset),
          protocol: fromProtocol,
          chain: fromChain,
        };
      }

      if (templateId === 'crossChainRebalance') {
        return {
          asset,
          amount: toTokenBaseUnits(amount, asset),
          fromProtocol,
          fromVaultAddress:
            fromProtocol === 'morpho'
              ? pickVault(values.fromVault, vaults?.from ?? null)
              : undefined,
          fromChain,
          toProtocol,
          toVaultAddress,
          toChain,
        };
      }

      if (templateId === 'deleverageAave') {
        return {
          borrowAsset,
          collateralAsset,
          totalDebt: toTokenBaseUnits(amount, borrowAsset),
          totalCollateral: toTokenBaseUnits(collateralAmount, collateralAsset),
          // Validation blocks submit while this is unknown.
          initialHealthFactor:
            loan?.sliceHealthFactor(Number(amount), Number(collateralAmount)) ?? 0,
          cycles,
          protocol: fromProtocol,
          chain: fromChain,
        };
      }

      if (templateId === 'exitPendle') {
        // A Pendle position links here with the PT itself; the select offers underlyings.
        const isPt = asset.startsWith('PT-');
        const underlyingAsset = isPt ? asset.slice('PT-'.length) : asset;
        const ptAsset = isPt ? asset : asset === 'ETH' ? 'PT-eETH' : 'PT-USDC';

        return {
          ptAsset,
          ptAddress,
          amount: toTokenBaseUnits(amount, ptAsset),
          underlyingAsset,
          fromChain,
          toChain,
          toProtocol,
        };
      }

      return {};
    },
    [values, loan, vaults],
  );

  return { values, setValue, hydrate, buildParams, loan, vaults };
}
