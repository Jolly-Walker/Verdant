/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getDepositDestinations } from '@/lib/sequenceBuilder/destinations.mock';
import type { ActionType, BuilderStep } from '@/lib/sequenceBuilder/types';
import type { Position } from '@/types/position';
import type { SequencePlan } from '@/types/sequencer';
import type { ChainId } from '@/types/shared';
import { SequenceBuilderModal } from '../SequenceBuilderModal';

interface CanvasStubProps {
  steps: BuilderStep[];
  onFocusStep: (index: number) => void;
  onRemoveStep: (index: number) => void;
  onFocusPalette: () => void;
  onAddAction: (action: ActionType) => void;
}

const { createPlan, push, viewport, held } = vi.hoisted(() => ({
  createPlan: vi.fn(),
  push: vi.fn(),
  viewport: { isDesktop: true },
  held: { positions: [] as Position[] },
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('next/dynamic', () => ({
  default:
    () =>
    ({ steps, onFocusStep, onRemoveStep, onFocusPalette, onAddAction }: CanvasStubProps) => (
      <div data-testid="canvas">
        {steps
          .map((_, i) => i)
          .map((i) => (
            <div key={i}>
              <button type="button" onClick={() => onFocusStep(i)}>{`go to ${i}`}</button>
              <button type="button" onClick={() => onRemoveStep(i)}>{`remove ${i}`}</button>
            </div>
          ))}
        <button type="button" onClick={onFocusPalette}>
          open palette
        </button>
        <button type="button" onClick={() => onAddAction('swap')}>
          drop swap
        </button>
      </div>
    ),
}));
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => viewport.isDesktop }));
vi.mock('@/hooks/usePositions', () => ({ usePositions: () => held }));
vi.mock('@/hooks/useSequencer', () => ({ useSequencer: () => ({ createPlan }) }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: () => ({ address: '0xwallet' }) }));
vi.mock('@/hooks/useDestinations', () => ({
  useDestinations: (token: string, chain: ChainId) => ({
    destinations: getDepositDestinations(token, chain),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

const position = (over: Partial<Position>): Position => ({
  id: 'supply',
  protocol: 'morpho',
  chain: 'arbitrum',
  asset: 'USDC',
  assetAddress: '0x1',
  amount: 1000,
  amountUsd: 1000,
  currentApy: 0.04,
  positionType: 'supply',
  claimableRewards: [],
  priceUsd: 1,
  metadata: { vaultAddress: '0xvault' },
  ...over,
});
const supply = position({});
const walletUsdc = position({
  id: 'wallet',
  protocol: 'wallet',
  positionType: 'wallet',
  amount: 500,
  amountUsd: 500,
  metadata: {},
});
const loan = position({
  id: 'loan',
  protocol: 'aave',
  positionType: 'borrow',
  amount: 400,
  amountUsd: 400,
  healthFactor: 2,
  metadata: {},
});
const collateral = position({
  id: 'collateral',
  protocol: 'aave',
  asset: 'WETH',
  amount: 1,
  amountUsd: 2500,
  priceUsd: 2500,
  metadata: {},
});

const onClose = vi.fn();
const open = (initialPositionId?: string) =>
  render(<SequenceBuilderModal isOpen onClose={onClose} initialPositionId={initialPositionId} />);
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const add = (label: string) => click(`Add ${label} step`);
const select = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const chosen = (label: string) => screen.getByLabelText<HTMLSelectElement>(label).value;
const heading = () => screen.getByRole('heading', { level: 3 });
const executeButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Execute Sequence' });
const amountBox = () => screen.getByRole<HTMLInputElement>('textbox');
const type = (value: string) => fireEvent.change(amountBox(), { target: { value } });
const summary = () => screen.getByText('Leaves').closest('dl')?.textContent;
const submittedPlan = async (): Promise<SequencePlan> => {
  click('Execute Sequence');
  await waitFor(() => expect(push).toHaveBeenCalledWith('/sequence/plan-1'));
  return createPlan.mock.calls[0][1].customPlan;
};

beforeEach(() => {
  viewport.isDesktop = true;
  held.positions = [supply, walletUsdc, loan, collateral];
  createPlan.mockResolvedValue({ id: 'plan-1' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('turns a withdraw, bridge, swap and deposit into the plan it submits', async () => {
  open('supply');
  add('Withdraw');
  click('Confirm Withdraw');
  add('Bridge');
  select('To Chain', 'base');
  click(/^Across/);
  add('Swap');
  select('To Token', 'WETH');
  click('Confirm Swap');
  add('Deposit');
  click(/^Euler V2 — WETH/);

  expect(summary()).toMatchInlineSnapshot(
    `"Leaves1,000 USDCArbitrum OneArrives0.3995 eWETHEuler V2 — WETH, BaseCosts$5.20Sample bridge fee $0.90, Swap fee $0.40, gas about $3.90 "`,
  );
  const plan = await submittedPlan();
  expect(plan).toMatchObject({
    walletAddress: '0xwallet',
    positionSizeUsd: 1000,
    description: 'Withdraw, bridge, swap, and deposit USDC',
    templateId: 'custom',
    status: 'draft',
  });
  expect(plan.steps).toMatchInlineSnapshot(`
    [
      {
        "buildParams": {
          "action": "withdraw",
          "amount": "1000000000",
          "asset": "USDC",
          "chain": "arbitrum",
          "extraParams": {
            "isWei": true,
            "vaultAddress": "0xvault",
          },
          "protocol": "morpho",
          "userAddress": "0xwallet",
        },
        "chain": "arbitrum",
        "dependsOn": [],
        "id": "withdraw-1",
        "label": "Withdraw USDC from Morpho on Arbitrum One",
        "pluginId": "morpho",
        "status": "pending",
      },
      {
        "buildParams": {
          "amount": "1000000000",
          "fromChain": "arbitrum",
          "recipientAddress": "0xwallet",
          "slippagePercent": 0.5,
          "toChain": "base",
          "token": "USDC",
        },
        "chain": "arbitrum",
        "dependsOn": [
          "withdraw-1",
        ],
        "id": "bridge-2",
        "label": "Bridge USDC from Arbitrum One to Base",
        "pluginId": "across",
        "status": "pending",
      },
      {
        "buildParams": {
          "action": "swap",
          "amount": "999100000",
          "asset": "USDC",
          "chain": "base",
          "extraParams": {
            "feeUsd": 0.39964000000000005,
            "isWei": true,
            "toToken": "WETH",
          },
          "protocol": "1inch",
          "userAddress": "0xwallet",
        },
        "chain": "base",
        "dependsOn": [
          "bridge-2",
        ],
        "id": "swap-3",
        "label": "Swap USDC for WETH on Base via 1inch",
        "pluginId": "1inch",
        "status": "pending",
      },
      {
        "buildParams": {
          "action": "supply",
          "amount": "399480144000000000",
          "asset": "WETH",
          "chain": "base",
          "extraParams": {
            "isWei": true,
            "vaultAddress": undefined,
          },
          "protocol": "euler",
          "userAddress": "0xwallet",
        },
        "chain": "base",
        "dependsOn": [
          "swap-3",
        ],
        "id": "deposit-4",
        "label": "Deposit WETH into Euler V2",
        "pluginId": "euler",
        "status": "pending",
      },
    ]
  `);
  expect(onClose).toHaveBeenCalledOnce();
});

it('repays a loan and frees its collateral as two steps', async () => {
  open('loan');
  click('remove 1');
  add('Repay & Withdraw');
  click(/^Aave V3/);
  add('Deposit');
  click(/^Aave V3 — WETH/);

  const plan = await submittedPlan();
  expect(plan.description).toBe('Repay, withdraw, and deposit USDC');
  expect(plan.steps).toMatchInlineSnapshot(`
    [
      {
        "buildParams": {
          "action": "repay",
          "amount": "400000000",
          "asset": "USDC",
          "chain": "arbitrum",
          "extraParams": {
            "isWei": true,
          },
          "protocol": "aave",
          "userAddress": "0xwallet",
        },
        "chain": "arbitrum",
        "dependsOn": [],
        "id": "repay-1",
        "label": "Repay USDC debt to Aave V3 on Arbitrum One",
        "pluginId": "aave",
        "status": "pending",
      },
      {
        "buildParams": {
          "action": "withdraw",
          "amount": "1000000000000000000",
          "asset": "WETH",
          "chain": "arbitrum",
          "extraParams": {
            "isWei": true,
            "vaultAddress": undefined,
          },
          "protocol": "aave",
          "userAddress": "0xwallet",
        },
        "chain": "arbitrum",
        "dependsOn": [
          "repay-1",
        ],
        "id": "withdraw-1",
        "label": "Withdraw WETH from Aave V3 on Arbitrum One",
        "pluginId": "aave",
        "status": "pending",
      },
      {
        "buildParams": {
          "action": "supply",
          "amount": "1000000000000000000",
          "asset": "WETH",
          "chain": "arbitrum",
          "extraParams": {
            "isWei": true,
            "vaultAddress": undefined,
          },
          "protocol": "aave",
          "userAddress": "0xwallet",
        },
        "chain": "arbitrum",
        "dependsOn": [
          "withdraw-1",
        ],
        "id": "deposit-2",
        "label": "Deposit WETH into Aave V3",
        "pluginId": "aave",
        "status": "pending",
      },
    ]
  `);
});

it('opens a loan ready to repay from the wallet', async () => {
  open('loan');
  expect(screen.getByText('Repay USDC loan')).toBeTruthy();
  expect(summary()).toMatchInlineSnapshot(
    `"Leaves400 USDCArbitrum OnePays off400 USDCDebt on Arbitrum OneCosts$1.30gas about $1.30 "`,
  );
  const plan = await submittedPlan();
  expect(plan.steps).toMatchInlineSnapshot(`
    [
      {
        "buildParams": {
          "action": "repay",
          "amount": "400000000",
          "asset": "USDC",
          "chain": "arbitrum",
          "extraParams": {
            "isWei": true,
          },
          "protocol": "aave",
          "userAddress": "0xwallet",
        },
        "chain": "arbitrum",
        "dependsOn": [],
        "id": "repay-1",
        "label": "Repay USDC debt to Aave V3 on Arbitrum One",
        "pluginId": "aave",
        "status": "pending",
      },
    ]
  `);
});

it('blocks a bridge whose chain was changed, and keeps the new chain in the form', () => {
  open('wallet');
  add('Bridge');
  select('To Chain', 'base');
  click(/^Across/);
  click('go to 1');
  expect(chosen('To Chain')).toBe('base');
  expect(screen.getByRole('button', { name: /^Across/ }).getAttribute('aria-pressed')).toBe('true');

  select('To Chain', 'ethereum');
  expect(chosen('To Chain')).toBe('ethereum');
  expect(screen.getByRole('button', { name: /^Across/ }).getAttribute('aria-pressed')).toBe(
    'false',
  );
  expect(screen.getByText('Choose a bridge route')).toBeTruthy();
  expect(executeButton().disabled).toBe(true);

  click(/^LayerZero/);
  expect(heading().textContent).toBe('Add an action');
  expect(screen.getByText('497.1 USDC is on Ethereum.')).toBeTruthy();
});

it('offers every other EVM chain to bridge to', () => {
  open('wallet');
  add('Bridge');
  const options = within(screen.getByLabelText('To Chain')).getAllByRole('option');
  expect(options.map((o) => (o as HTMLOptionElement).value)).toEqual(['ethereum', 'base']);
});

it('blocks a swap whose token was changed, and keeps the new token in the form', () => {
  open('wallet');
  add('Swap');
  select('To Token', 'WETH');
  click('Confirm Swap');
  click('go to 1');
  expect(chosen('To Token')).toBe('WETH');
  select('To Token', 'LINK');
  expect(chosen('To Token')).toBe('LINK');
  expect(screen.getByText('Confirm the swap')).toBeTruthy();
});

it('shows each step its own form when two steps are of the same kind', () => {
  open('wallet');
  add('Bridge');
  select('To Chain', 'base');
  click(/^Across/);
  add('Bridge');
  select('To Chain', 'ethereum');
  click(/^Across/);
  click('go to 1');
  expect(chosen('To Chain')).toBe('base');
  click('go to 2');
  expect(chosen('To Chain')).toBe('ethereum');
});

it('says when a fee leaves nothing to move', () => {
  held.positions = [{ ...walletUsdc, amount: 1, amountUsd: 1 }];
  open('wallet');
  add('Bridge');
  select('To Chain', 'ethereum');
  click(/^Across/);
  expect(heading().textContent).toBe('Bridge');
  expect(document.activeElement).toBe(heading());
  expect(screen.getByRole('button', { name: /^Across/ }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Nothing is left after the fee')).toBeTruthy();
});

it('keeps the amount as it is typed, and never executes one it does not show', () => {
  open('wallet');
  click('go to 0');
  expect(amountBox().value).toBe('500');
  for (const text of ['55.', '55.0', '.5', '.']) {
    type(text);
    expect(amountBox().value).toBe(text);
  }
  type('1e5');
  expect(amountBox().value).toBe('.');

  type('');
  expect(amountBox().value).toBe('');
  expect(screen.getByText('Enter an amount you hold')).toBeTruthy();
  type('501');
  expect(amountBox().value).toBe('501');
  expect(screen.getByText('More than you hold. Lower the amount to continue.')).toBeTruthy();
  expect(screen.getByText('Enter an amount you hold')).toBeTruthy();

  type('120.5');
  click('Choose next action');
  expect(screen.getByText('120.5 USDC is on Arbitrum One.')).toBeTruthy();
  click('go to 0');
  expect(amountBox().value).toBe('120.5');
  click('Max');
  expect(amountBox().value).toBe('500');
});

it('marks the holding the money comes from', () => {
  const pressed = () =>
    screen
      .getAllByRole('button', { pressed: true })
      .map((b) => b.textContent)
      .join();
  open();
  expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByText('Choose what to move')).toBeTruthy();
  click(/^USDC\$500/);
  expect(pressed()).toContain('$500.00');
  click(/^WETH/);
  expect(pressed()).toContain('$2,500.00');
  expect(amountBox().value).toBe('1');
});

it('moves focus to the panel when the control that was used goes away', () => {
  open('wallet');
  add('Deposit');
  expect(document.activeElement).toBe(heading());

  const market = screen.getByRole('button', { name: /^Morpho/ });
  market.focus();
  fireEvent.click(market);
  expect(document.activeElement).toBe(market);

  click('remove 1');
  expect(heading().textContent).toBe('Add an action');
  expect(document.activeElement).toBe(heading());
  click('drop swap');
  expect(heading().textContent).toBe('Swap');
});

it('keeps the step under review when a later one is removed', () => {
  open('wallet');
  add('Bridge');
  click(/^Across/);
  add('Swap');
  click('go to 1');
  click('remove 2');
  expect(heading().textContent).toBe('Bridge');
  click('remove 1');
  expect(heading().textContent).toBe('Add an action');
});

it('hosts the panel in a sheet on a narrow screen, and hands focus in and back', () => {
  viewport.isDesktop = false;
  open('wallet');
  expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  click('Add step');
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Add step panel' }));
  click('Back to canvas');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add step' }));

  click('go to 0');
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Configure step panel' }));
});

it("shows the server's reason when the plan is refused", async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  createPlan.mockRejectedValue(new Error('That vault is closed.'));
  open('loan');
  click('Execute Sequence');
  expect(await screen.findByText('That vault is closed.')).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  expect(executeButton().disabled).toBe(false);
});
