'use client';

import { FieldError } from '@/components/ui/FieldError';
import type { SetTemplateParam } from '@/hooks/useTemplateParams';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import type { HeldLoan } from '@/lib/sequencer/loanSafety';
import { getChainDisplayName } from '@/lib/utils/chains';
import {
  FORM_CHAINS,
  FORM_PROTOCOLS,
  isDebtTemplate,
  isWait,
  MAX_CYCLES,
  pickVault,
  type TemplateParamErrors,
  type TemplateParamValues,
  type VaultChoices,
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
  /** The Morpho vaults to choose from. Left out in the demo. */
  vaults?: VaultChoices;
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
  vaults,
  setValue,
}: TemplateParamsFormProps) {
  const errorProps = (field: keyof TemplateParamValues) => ({
    'aria-invalid': field in errors && !isWait(errors[field]),
    'aria-describedby': field in errors ? `seq-${field}-error` : undefined,
  });
  const errorText = (field: keyof TemplateParamValues) =>
    isWait(errors[field]) ? (
      <p id={`seq-${field}-error`} role="status" className="mt-1.5 text-sm text-lichen-soft">
        {errors[field]}
      </p>
    ) : (
      errors[field] && <FieldError id={`seq-${field}-error`}>{errors[field]}</FieldError>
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

  const vaultSelect = (field: 'fromVault' | 'toVault', label: string) => {
    const choices = vaults?.[field === 'fromVault' ? 'from' : 'to'];
    return (
      <div>
        <label htmlFor={`seq-${field}`} className="field-label">
          {label}
        </label>
        <select
          id={`seq-${field}`}
          className="field-input"
          value={pickVault(values[field], choices ?? null) ?? ''}
          disabled={!choices?.length}
          onChange={(e) => setValue(field, e.target.value)}
          {...errorProps(field)}
        >
          <option value="" disabled>
            Choose a vault
          </option>
          {choices?.map((v) => (
            <option key={v.address} value={v.address}>
              {v.name}
            </option>
          ))}
        </select>
        {errorText(field)}
      </div>
    );
  };

  return (
    <div className="grid items-start gap-x-6 gap-y-5 sm:grid-cols-2">
      {isDebt ? (
        <>
          <div>
            <label htmlFor="seq-borrow-asset" className="field-label">
              Borrow asset (to repay)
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
              Collateral asset (to withdraw)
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
          {isDeleverage ? 'Total debt amount' : 'Amount'}
        </label>
        <input
          id="seq-amount"
          type="number"
          min="0"
          step="any"
          className="field-input"
          value={values.amount}
          onChange={(e) => setValue('amount', e.target.value)}
          {...errorProps('amount')}
        />
        {errorText('amount')}
      </div>

      {isDeleverage && (
        <div>
          <label htmlFor="seq-cycles" className="field-label">
            Unwind cycles
          </label>
          <input
            id="seq-cycles"
            type="number"
            min="1"
            max={MAX_CYCLES}
            className="field-input"
            value={values.cycles}
            onChange={(e) => setValue('cycles', parseInt(e.target.value, 10) || 1)}
            {...errorProps('cycles')}
          />
          {errorText('cycles')}
          <p className="mt-1.5 text-[15px] text-lichen-soft">
            More cycles are safer but cost more gas.
          </p>
        </div>
      )}

      {isDebt && (
        <>
          <div>
            <label htmlFor="seq-collateral-amount" className="field-label">
              Total collateral amount
            </label>
            <input
              id="seq-collateral-amount"
              type="number"
              min="0"
              step="any"
              className="field-input"
              value={values.collateralAmount}
              onChange={(e) => setValue('collateralAmount', e.target.value)}
              {...errorProps('collateralAmount')}
            />
            {errorText('collateralAmount')}
          </div>
          {loan?.healthFactor !== undefined && (
            <p className="text-[17px] text-lichen-soft sm:col-span-2">
              Health factor{' '}
              <span className="font-semibold text-lichen">{loan.healthFactor.toFixed(2)}</span> now
              {healthAfter !== undefined && ', '}
              {healthAfter === Infinity && 'and no debt left after this sequence'}
              {healthAfter !== undefined && healthAfter !== Infinity && (
                <>
                  <span className="font-semibold text-lichen">{healthAfter.toFixed(2)}</span> after
                  this sequence
                </>
              )}
            </p>
          )}
        </>
      )}

      <div>
        <label htmlFor="seq-from-chain" className="field-label">
          From chain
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
            From protocol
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

      {vaults &&
        templateId === 'crossChainRebalance' &&
        values.fromProtocol === 'morpho' &&
        vaultSelect('fromVault', 'Vault to withdraw from')}

      {showToChain && (
        <div>
          <label htmlFor="seq-to-chain" className="field-label">
            To chain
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
            Destination protocol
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

      {vaults &&
        showToProtocol &&
        values.toProtocol === 'morpho' &&
        vaultSelect('toVault', 'Vault to deposit into')}
    </div>
  );
}
