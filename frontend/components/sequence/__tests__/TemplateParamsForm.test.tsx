/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  type TemplateParamValues,
  type VaultChoices,
  validateTemplateParams,
} from '@/lib/validation/templateParams';
import { TemplateParamsForm } from '../TemplateParamsForm';

const values: TemplateParamValues = {
  asset: 'USDC',
  borrowAsset: 'USDC',
  collateralAsset: 'WETH',
  amount: '100',
  collateralAmount: '1',
  cycles: 2,
  fromChain: 'ethereum',
  toChain: 'base',
  fromProtocol: 'aave',
  toProtocol: 'morpho',
  ptAddress: '',
  fromVault: '',
  toVault: '',
};

function show(vaults?: VaultChoices) {
  const setValue = vi.fn();
  render(
    <TemplateParamsForm
      templateId="bridgeAndDeposit"
      values={values}
      errors={validateTemplateParams('bridgeAndDeposit', values, null, vaults)}
      loan={null}
      vaults={vaults}
      setValue={setValue}
    />,
  );
  return setValue;
}

it('asks which Morpho vault to deposit into', () => {
  const to = [
    { address: '0xa', name: 'Steakhouse USDC' },
    { address: '0xb', name: 'Gauntlet USDC' },
  ];
  const setValue = show({ from: [], to, toFailed: false });
  const select = screen.getByLabelText<HTMLSelectElement>('Vault to deposit into');
  expect(select.value).toBe('');
  expect(screen.getByText('Choose a vault.')).toBeTruthy();
  fireEvent.change(select, { target: { value: '0xb' } });
  expect(setValue).toHaveBeenCalledWith('toVault', '0xb');
});

it('does not ask in the demo', () => {
  show();
  expect(screen.queryByLabelText('Vault to deposit into')).toBeNull();
});
