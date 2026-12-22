'use client';

import type { SetTemplateParam } from '@/hooks/useTemplateParams';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import type { HeldLoan } from '@/lib/sequencer/loanSafety';
import { getChainDisplayName } from '@/lib/utils/chains';
import {
  FORM_CHAINS,
  FORM_PROTOCOLS,
  isDebtTemplate,
  MAX_CYCLES,
  type TemplateParamErrors,
  type TemplateParamValues,
} from '@/lib/validation/templateParams';
import type { TemplateId } from '@/types/sequencer';
import type { ChainId, ProtocolId } from '@/types/shared';

interface TemplateParamsFormProps {
  /** Which template's fields to show — drives every conditional below. */
  templateId: TemplateId;
  values: TemplateParamValues;
  /** Problems to show under their fields, from `validateTemplateParams`. */
  errors: TemplateParamErrors;
  /** The held loan the values name, whose health the debt templates show. */
  loan: HeldLoan | null;
  setValue: SetTemplateParam;
}

/**
 * The template parameter fields, shared verbatim by the sequence modal and the
 * standalone /sequence page. Purely presentational: state lives in
 * `useTemplateParams`, which also owns the state -> `TemplateParams` mapping.
 */
export function TemplateParamsForm({
  templateId,
  values,
  errors,
  loan,
  setValue,
}: TemplateParamsFormProps) {
  const errorProps = (field: keyof TemplateParamValues) => ({
    'aria-invalid': field in errors,
    'aria-describedby': field in errors ? `seq-${field}-error` : undefined,
  });
  const errorText = (field: keyof TemplateParamValues) =>
    errors[field] && (
      <p id={`seq-${field}-error`} role="alert" className="mt-1 text-xs text-verdant-loss">
        {errors[field]}
      </p>
    );

  // Debt-unwind templates swap the single asset picker for a borrow/collateral pair.
  const isDebt = isDebtTemplate(templateId);
  const healthAfter =
    Object.keys(errors).length === 0
      ? loan?.healthFactorAfter(Number(values.amount), Number(values.collateralAmount))
      : undefined;
  const isDeleverage = templateId === 'deleverageAave';
  const showToChain =
    templateId === 'bridgeAndDeposit' ||
    templateId === 'crossChainRebalance' ||
    templateId === 'exitPendle';
  const showFromProtocol = templateId === 'crossChainRebalance' || isDebt;
  const showToProtocol = !isDebt && templateId !== 'exitPendle';

  return (
    <div className="space-y-4">
      {isDebt ? (
        <>
          <div>
            <label htmlFor="seq-borrow-asset" className="field-label">
              Borrow Asset (to repay)
            </label>
            <select
              id="seq-borrow-asset"
              className="field-input"
              value={values.borrowAsset}
              onChange={(e) => setValue('borrowAsset', e.target.value)}
              {...errorProps('borrowAsset')}
            >
              <option value="USDC">USDC</option>
              <option value="USDT">USDT</option>
              <option value="DAI">DAI</option>
            </select>
            {errorText('borrowAsset')}
          </div>
          <div>
            <label htmlFor="seq-collateral-asset" className="field-label">
              Collateral Asset (to withdraw)
            </label>
            <select
              id="seq-collateral-asset"
              className="field-input"
              value={values.collateralAsset}
              onChange={(e) => setValue('collateralAsset', e.target.value)}
              {...errorProps('collateralAsset')}
            >
              <option value="WETH">WETH</option>
              <option value="wstETH">wstETH</option>
              <option value="WBTC">WBTC</option>
            </select>
            {errorText('collateralAsset')}
          </div>
        </>
      ) : (
        <div>
          <label htmlFor="seq-asset" className="field-label">
            Asset
          </label>
          <select
            id="seq-asset"
            className="field-input"
            value={values.asset}
            onChange={(e) => setValue('asset', e.target.value)}
            {...errorProps('asset')}
          >
            <option value="USDC">USDC</option>
            <option value="ETH">ETH</option>
            {values.asset.startsWith('PT-') && <option value={values.asset}>{values.asset}</option>}
          </select>
          {errorText('asset')}
        </div>
      )}

      <div>
        <label htmlFor="seq-amount" className="field-label">
          {isDeleverage ? 'Total Debt Amount' : 'Amount'}
        </label>
        <input
          id="seq-amount"
          type="number"
          min="0"
          step="any"
          className="field-input font-mono"
          value={values.amount}
          onChange={(e) => setValue('amount', e.target.value)}
          {...errorProps('amount')}
        />
        {errorText('amount')}
      </div>

      {isDeleverage && (
        <div>
          <label htmlFor="seq-cycles" className="field-label">
            Unwind Cycles
          </label>
          <input
            id="seq-cycles"
            type="number"
            min="1"
            max={MAX_CYCLES}
            className="field-input font-mono"
            value={values.cycles}
            onChange={(e) => setValue('cycles', parseInt(e.target.value, 10) || 1)}
            {...errorProps('cycles')}
          />
          {errorText('cycles')}
          <p className="mt-1 text-xs text-verdant-text-muted">
            Higher cycles are safer but cost more gas.
          </p>
        </div>
      )}

      {isDebt && (
        <>
          <div>
            <label htmlFor="seq-collateral-amount" className="field-label">
              Total Collateral Amount
            </label>
            <input
              id="seq-collateral-amount"
              type="number"
              min="0"
              step="any"
              className="field-input font-mono"
              value={values.collateralAmount}
              onChange={(e) => setValue('collateralAmount', e.target.value)}
              {...errorProps('collateralAmount')}
            />
            {errorText('collateralAmount')}
          </div>
          {loan?.healthFactor !== undefined && (
            <p className="text-sm text-verdant-text-muted">
              Health factor{' '}
              <span className="font-mono font-semibold text-verdant-text-primary">
                {loan.healthFactor.toFixed(2)}
              </span>{' '}
              now{healthAfter !== undefined && ', '}
              {healthAfter === Infinity && 'and no debt left after this sequence'}
              {healthAfter !== undefined && healthAfter !== Infinity && (
                <>
                  <span className="font-mono font-semibold text-verdant-text-primary">
                    {healthAfter.toFixed(2)}
                  </span>{' '}
                  after this sequence
                </>
              )}
            </p>
          )}
        </>
      )}

      <div>
        <label htmlFor="seq-from-chain" className="field-label">
          From Chain
        </label>
        <select
          id="seq-from-chain"
          className="field-input"
          value={values.fromChain}
          onChange={(e) => setValue('fromChain', e.target.value as ChainId)}
          {...errorProps('fromChain')}
        >
          {FORM_CHAINS.map((c) => (
            <option key={c} value={c}>
              {getChainDisplayName(c)}
            </option>
          ))}
        </select>
        {errorText('fromChain')}
      </div>

      {showFromProtocol && (
        <div>
          <label htmlFor="seq-from-protocol" className="field-label">
            From Protocol
          </label>
          <select
            id="seq-from-protocol"
            className="field-input"
            value={values.fromProtocol}
            onChange={(e) => setValue('fromProtocol', e.target.value as ProtocolId)}
            {...errorProps('fromProtocol')}
          >
            {FORM_PROTOCOLS.map((p) => (
              <option key={p} value={p}>
                {getProtocolDisplayName(p)}
              </option>
            ))}
          </select>
          {errorText('fromProtocol')}
        </div>
      )}

      {showToChain && (
        <div>
          <label htmlFor="seq-to-chain" className="field-label">
            To Chain
          </label>
          <select
            id="seq-to-chain"
            className="field-input"
            value={values.toChain}
            onChange={(e) => setValue('toChain', e.target.value as ChainId)}
            {...errorProps('toChain')}
          >
            {FORM_CHAINS.map((c) => (
              <option key={c} value={c}>
                {getChainDisplayName(c)}
              </option>
            ))}
          </select>
          {errorText('toChain')}
        </div>
      )}

      {showToProtocol && (
        <div>
          <label htmlFor="seq-to-protocol" className="field-label">
            Destination Protocol
          </label>
          <select
            id="seq-to-protocol"
            className="field-input"
            value={values.toProtocol}
            onChange={(e) => setValue('toProtocol', e.target.value as ProtocolId)}
            {...errorProps('toProtocol')}
          >
            {FORM_PROTOCOLS.map((p) => (
              <option key={p} value={p}>
                {getProtocolDisplayName(p)}
              </option>
            ))}
          </select>
          {errorText('toProtocol')}
        </div>
      )}
    </div>
  );
}
