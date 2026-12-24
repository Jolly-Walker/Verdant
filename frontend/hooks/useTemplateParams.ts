'use client';

import { useCallback, useMemo, useState } from 'react';
import { useDestinations } from '@/hooks/useDestinations';
import { usePositions } from '@/hooks/usePositions';
import { isDemoMode } from '@/lib/demo/wallet';
import type { DepositDestination } from '@/lib/sequenceBuilder/types';
import { readHeldLoan } from '@/lib/sequencer/loanSafety';
import { computeOptimalCycles } from '@/lib/sequencer/templates/deleverageAave';
import { toTokenBaseUnits } from '@/lib/utils/units';
import {
  pickVault,
  type TemplateParamValues,
  type VaultChoices,
} from '@/lib/validation/templateParams';
import type { Position } from '@/types/position';
import type { TemplateId, TemplateParams } from '@/types/sequencer';
import type { ChainId, ProtocolId } from '@/types/shared';

export type SetTemplateParam = <K extends keyof TemplateParamValues>(
  key: K,
  value: TemplateParamValues[K],
) => void;

/** The query of a link to the form. Anything can be in it, so the form validates what it holds. */
type TemplateLink = Partial<Record<string, string>>;

type VaultChoice = NonNullable<VaultChoices['to']>[number];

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

/** The Morpho vaults that hold `asset` on `chain` for this user. */
function heldVaults(positions: Position[], asset: string, chain: ChainId): VaultChoice[] {
  return positions.flatMap((p) => {
    const { vaultAddress, vaultName } = p.metadata;
    const isMatch =
      p.protocol === 'morpho' &&
      p.positionType === 'supply' &&
      p.chain === chain &&
      p.asset === asset;
    return isMatch && typeof vaultAddress === 'string'
      ? [{ address: vaultAddress, name: String(vaultName ?? vaultAddress) }]
      : [];
  });
}

function morphoVaults(destinations: DepositDestination[]): VaultChoice[] {
  return destinations.flatMap((d) =>
    d.protocol === 'morpho' && d.vaultAddress
      ? [{ address: d.vaultAddress, name: d.displayName.replace(/^Morpho — /, '') }]
      : [],
  );
}

function linkedCycles(link: TemplateLink, template: TemplateId | null): number {
  if (link.cycles) return parseInt(link.cycles, 10) || DEFAULT_CYCLES;

  const canBeDeleverage = template === null || template === 'deleverageAave';
  const debtUsd = parseFloat(link.totalDebtUsd ?? '');
  const collateralUsd = parseFloat(link.totalCollateralUsd ?? '');
  if (!canBeDeleverage || !(debtUsd > 0) || !(collateralUsd > 0)) return DEFAULT_CYCLES;

  const liquidationThreshold = (parseFloat(link.healthFactor ?? '') * debtUsd) / collateralUsd;
  return computeOptimalCycles(debtUsd, collateralUsd, liquidationThreshold);
}

function valuesFromLink(link: TemplateLink, template: TemplateId | null): TemplateParamValues {
  const chain = link.chain as ChainId | undefined;
  return {
    ...DEFAULTS,
    asset: link.asset || DEFAULTS.asset,
    amount: link.amount || DEFAULTS.amount,
    ptAddress: link.ptAddress || DEFAULTS.ptAddress,
    fromChain: chain || DEFAULTS.fromChain,
    toChain: chain || DEFAULTS.toChain,
    fromProtocol: (link.protocol as ProtocolId | undefined) || DEFAULTS.fromProtocol,
    borrowAsset: link.borrowAsset || DEFAULTS.borrowAsset,
    collateralAsset: link.collateralAsset || DEFAULTS.collateralAsset,
    collateralAmount: link.collateralAmount || DEFAULTS.collateralAmount,
    cycles: linkedCycles(link, template),
  };
}

export function useTemplateParams() {
  const [values, setValues] = useState<TemplateParamValues>(DEFAULTS);
  const { positions, isLoading } = usePositions();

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

  const vaults = useMemo<VaultChoices | undefined>(() => {
    if (isDemoMode()) return undefined;
    return {
      from: isLoading ? null : heldVaults(positions, asset, fromChain),
      to: isLoadingVaults ? null : morphoVaults(destinations),
      toFailed: vaultError !== null,
    };
  }, [isLoading, positions, asset, fromChain, destinations, isLoadingVaults, vaultError]);

  const setValue = useCallback<SetTemplateParam>((key, value) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  }, []);

  const hydrate = useCallback(
    (link: TemplateLink, template: TemplateId | null) => setValues(valuesFromLink(link, template)),
    [],
  );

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
          initialHealthFactor:
            loan?.sliceHealthFactor(Number(amount), Number(collateralAmount)) ?? 0,
          cycles,
          protocol: fromProtocol,
          chain: fromChain,
        };
      }

      if (templateId === 'exitPendle') {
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
