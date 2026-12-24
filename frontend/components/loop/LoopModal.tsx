'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { parseUnits } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { useSequencer } from '@/hooks/useSequencer';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { computeOptimalCycles, SAFE_TARGET_HF } from '@/lib/sequencer/templates/deleverageAave';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent, formatToken } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import type { TemplateParams } from '@/types/sequencer';
import { money } from '../positions/describe';
import { HealthFactor } from '../ui/HealthFactor';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { WarningBanner } from '../ui/WarningBanner';

interface LoopModalProps {
  isOpen: boolean;
  onClose: () => void;
  position: Position;
  collateralPosition?: Position;
}

/**
 * De-leverage (loop unwind) modal — the single action this component offers.
 *
 * A "Leverage" tab used to live here. It was wired to the `crossChainRebalance`
 * template with identical from/to chain *and* protocol, which emits exactly two
 * steps — withdraw the collateral, deposit the same asset straight back — so the
 * user signed twice, paid gas twice, and ended with an unchanged position while
 * the summary quoted a new debt and health factor that could never materialise.
 * Real leverage needs its own template in `lib/sequencer/templates/` (supply →
 * borrow → swap → re-supply, with a per-cycle health-factor projection and the
 * protocol's real liquidation threshold). Until that template exists, the action
 * is not offered rather than faked.
 *
 * Every number rendered below is read from the `position` / `collateralPosition`
 * props or derived from them; cost estimates deliberately live downstream, where
 * `lib/costPreview/calculator.ts` itemizes them from the actual plan steps.
 */
export function LoopModal({ isOpen, onClose, position, collateralPosition }: LoopModalProps) {
  const router = useRouter();
  const { createPlan } = useSequencer();
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cycles, setCycles] = useState<number>(1);

  const debtUsd = position.amountUsd;
  const collateralUsd = collateralPosition?.amountUsd ?? 0;
  const debtRate = position.borrowApy ?? position.currentApy;
  const healthFactor = position.healthFactor;

  // Invert Aave's aggregate health-factor formula to recover the position's real
  // blended liquidation threshold: HF = (collateralUsd × LT) / debtUsd, so
  // LT = HF × debtUsd / collateralUsd. `healthFactor` is the one risk field the
  // Aave fetcher reliably populates on borrow positions; without it there is no
  // honest way to size the cycles, so we block instead of assuming a threshold.
  const hasRiskInputs =
    typeof healthFactor === 'number' &&
    Number.isFinite(healthFactor) &&
    healthFactor > 0 &&
    debtUsd > 0 &&
    collateralUsd > 0;
  const liquidationThreshold = hasRiskInputs ? (healthFactor * debtUsd) / collateralUsd : null;

  // Smallest cycle count that keeps the health factor above SAFE_TARGET_HF at
  // every intermediate step — the same function the server-side builder uses as
  // its floor, so anything lower would be silently raised there anyway.
  const minCycles =
    liquidationThreshold !== null
      ? computeOptimalCycles(debtUsd, collateralUsd, liquidationThreshold, SAFE_TARGET_HF)
      : 1;
  const effectiveCycles = Math.max(cycles, minCycles);
  const cycleOptions = Array.from({ length: Math.max(1, 11 - minCycles) }, (_, i) => minCycles + i);

  // Plan amounts must be atomic units: the API divides them by 10**decimals to
  // re-price the position, and the template forwards them with `isWei: true`.
  const debtDecimals = SUPPORTED_TOKENS[position.asset]?.decimals;
  const collateralDecimals = collateralPosition
    ? SUPPORTED_TOKENS[collateralPosition.asset]?.decimals
    : undefined;

  const market = `${getProtocolDisplayName(position.protocol)}, ${getChainDisplayName(position.chain)}`;

  let blockedReason: string | null = null;
  if (!collateralPosition) {
    blockedReason = `No supply was found on ${market} to unwind this debt against.`;
  } else if (!hasRiskInputs) {
    blockedReason =
      'Verdant could not read the health factor and value it needs to size safe repay and withdraw cycles.';
  } else if (debtDecimals === undefined || collateralDecimals === undefined) {
    blockedReason = `Verdant has no token metadata for ${debtDecimals === undefined ? position.asset : collateralPosition.asset} yet, so it cannot size the amounts.`;
  }

  // Reset the cycle count and any stale error each time the modal is opened.
  useEffect(() => {
    if (!isOpen) return;
    setCycles(minCycles);
    setError(null);
  }, [isOpen, minCycles]);

  // Unwinding repays the whole debt and withdraws the whole collateral, so what
  // the user keeps is the position's equity: collateral minus the debt it backs.
  // Priced at the collateral's current price from the same position payload.
  const collateralPrice =
    collateralPosition && collateralPosition.amount > 0
      ? collateralPosition.amountUsd / collateralPosition.amount
      : 0;
  const debtAmountInCollateral = collateralPrice > 0 ? debtUsd / collateralPrice : 0;
  const freedCollateralAmount = collateralPosition
    ? Math.max(collateralPosition.amount - debtAmountInCollateral, 0)
    : 0;
  const freedCollateralUsd = collateralPosition
    ? Math.max(collateralPosition.amountUsd - debtUsd, 0)
    : 0;

  const handleExecuteDeleverage = async () => {
    if (!collateralPosition || !hasRiskInputs) return;
    if (debtDecimals === undefined || collateralDecimals === undefined) return;

    setIsExecuting(true);
    setError(null);

    try {
      const params: TemplateParams = {
        borrowAsset: position.asset,
        collateralAsset: collateralPosition.asset,
        totalDebt: parseUnits(position.amount.toFixed(debtDecimals), debtDecimals).toString(),
        totalCollateral: parseUnits(
          collateralPosition.amount.toFixed(collateralDecimals),
          collateralDecimals,
        ).toString(),
        // The API re-prices both legs from live prices and overrides these.
        totalDebtUsd: debtUsd,
        totalCollateralUsd: collateralPosition.amountUsd,
        initialHealthFactor: healthFactor,
        cycles: effectiveCycles,
        protocol: position.protocol,
        chain: position.chain,
        walletAddress: '',
        amountUsd: debtUsd,
      };

      const plan = await createPlan('deleverageAave', params);
      if (plan) {
        onClose();
        router.push(`/sequence/${plan.id}`);
      }
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : 'Could not build the de-leverage plan.');
    } finally {
      setIsExecuting(false);
    }
  };

  const plural = (n: number) => `${n} ${n === 1 ? 'cycle' : 'cycles'}`;

  // The error sits by the button that caused it, which the body can scroll away from.
  const footer = (
    <div className="space-y-4">
      {error && <WarningBanner message={error} variant="error" />}
      <div className="flex items-center justify-end gap-3">
        <button type="button" onClick={onClose} disabled={isExecuting} className="btn btn-quiet">
          Cancel
        </button>
        <button
          type="button"
          onClick={handleExecuteDeleverage}
          disabled={isExecuting || blockedReason !== null}
          className="btn btn-primary"
        >
          {isExecuting && <Spinner size="sm" />}
          {isExecuting ? 'Building plan' : 'Review unwind plan'}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="De-leverage"
      subtitle={`${position.asset} borrowed from ${market}`}
      size="md"
      footer={footer}
    >
      <div className="space-y-7 pt-1">
        {blockedReason && <WarningBanner message={blockedReason} />}

        <div>
          <dl className="flex flex-wrap gap-x-10 gap-y-5">
            <Amount label="You repay" owed>
              {formatToken(position.amount)} {position.asset}
            </Amount>
            {collateralPosition && (
              <Amount label="You keep, about">
                {formatToken(freedCollateralAmount)} {collateralPosition.asset}
              </Amount>
            )}
          </dl>
          <p className="mt-4 text-[15px] text-lichen-soft">
            {debtRate === null
              ? 'The rate on this debt is not available'
              : `The debt costs ${formatPercent(debtRate)} a year`}
            {collateralPosition && (
              <>
                {debtRate === null ? '. It' : ' and'} is backed by{' '}
                {formatToken(collateralPosition.amount)} {collateralPosition.asset}, worth{' '}
                {money(collateralPosition.amountUsd)}. What you keep is the difference,{' '}
                {money(freedCollateralUsd)} at today&apos;s prices
              </>
            )}
            .
          </p>
        </div>

        {typeof healthFactor === 'number' && (
          <div className="flex items-center justify-between gap-4">
            <p className="text-[15px] font-medium">Health factor now</p>
            <HealthFactor value={healthFactor} showLabel={false} />
          </div>
        )}

        <div>
          <label htmlFor="loop-cycles" className="field-label">
            Repay and withdraw in
          </label>
          <select
            id="loop-cycles"
            value={effectiveCycles}
            onChange={(e) => setCycles(Number.parseInt(e.target.value, 10))}
            disabled={blockedReason !== null}
            aria-describedby="loop-cycles-why"
            className="field-input sm:w-48"
          >
            {cycleOptions.map((c) => (
              <option key={c} value={c}>
                {plural(c)}
              </option>
            ))}
          </select>
          <p id="loop-cycles-why" className="mt-2 text-[15px] text-lichen-soft">
            {effectiveCycles > 1 &&
              `Each cycle repays ${formatToken(position.amount / effectiveCycles)} ${position.asset}. `}
            {liquidationThreshold !== null &&
              (minCycles === 1
                ? `One cycle is enough to keep the health factor above ${SAFE_TARGET_HF}.`
                : `At least ${minCycles} cycles are needed to keep the health factor above ${SAFE_TARGET_HF} at every step, so fewer are not offered.`)}
          </p>
        </div>

        <p className="text-[15px] text-lichen-soft">
          The next screen simulates every step and itemizes its cost before you sign anything.
        </p>
      </div>
    </Modal>
  );
}

function Amount({
  label,
  owed = false,
  children,
}: {
  label: string;
  owed?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[15px] text-lichen-soft">{label}</dt>
      <dd
        className={`font-display text-[32px] font-black leading-tight ${owed ? 'text-primrose' : ''}`}
      >
        {children}
      </dd>
    </div>
  );
}
