/**
 * @vitest-environment jsdom
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useWallet } from '@/hooks/useWallet';
import HarvestPage from '../page';

vi.mock('@/hooks/useWallet', () => ({ useWallet: vi.fn() }));
vi.mock('@/hooks/useMediaQuery', () => ({ LG_UP: '', useMediaQuery: () => true }));
vi.mock('@/components/layout/AppHeader', () => ({ AppHeader: () => null }));
vi.mock('@/components/moss/MossGround', () => ({
  MossGround: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('wagmi', () => ({ useSendTransaction: () => ({ sendTransactionAsync: vi.fn() }) }));

const connect = (evmAddress?: `0x${string}`) =>
  vi.mocked(useWallet).mockReturnValue({
    address: evmAddress ?? 'solana',
    evmAddress,
    solanaAddress: undefined,
    isConnected: true,
    isEvmConnected: evmAddress !== undefined,
    isSolanaConnected: evmAddress === undefined,
    isMounted: true,
    enableDebug: () => {},
    disconnect: () => {},
  });

const REWARD = { protocol: 'aave', chain: 'base', token: 'AERO', amount: '10', amountUsd: 25 };
const SETTING = { protocol: 'morpho', chain: 'base', asset: 'USDC', enabled: false };
const CLAIM = {
  id: '1',
  protocol: 'aave',
  chain: 'base',
  reward_token: 'AERO',
  reward_amount_usd: 7,
};
const LOADED = {
  '/api/rewards': { rewards: [REWARD] },
  '/api/harvest/history': { records: [CLAIM] },
  '/api/harvest/settings': { settings: [SETTING] },
};

let asked: string[];
let answers: Record<string, (response: Response) => void>;
beforeEach(() => {
  asked = [];
  answers = {};
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', (input: string) => {
    const { pathname, searchParams } = new URL(input, window.location.origin);
    asked.push(`${pathname} ${searchParams.get('address')}`);
    return new Promise<Response>((resolve) => {
      answers[pathname] = resolve;
    });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answerAll = (status = 200) =>
  act(async () => {
    for (const [path, body] of Object.entries(LOADED))
      answers[path](Response.json(body, { status }));
  });
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

it('says it is loading, then shows rewards, history and settings, asking for each once', async () => {
  connect('0x1');
  render(<HarvestPage />);
  expect(heading()).toBe('Ready to claim');
  expect(screen.getByText('Loading your rewards')).toBeTruthy();
  expect(screen.getByText('Loading your past claims')).toBeTruthy();
  expect(screen.getByText('Loading your settings')).toBeTruthy();
  expect(asked.sort()).toEqual([
    '/api/harvest/history 0x1',
    '/api/harvest/settings 0x1',
    '/api/rewards 0x1',
  ]);

  await answerAll();
  expect(screen.queryByText(/Loading/)).toBeNull();
  expect(screen.getByText('$25')).toBeTruthy();
  expect(screen.getByText('$7')).toBeTruthy();
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
});

it('says what did not load, and tries the rewards again', async () => {
  connect('0x1');
  render(<HarvestPage />);
  await answerAll(502);
  expect(heading()).toBe('Your rewards did not load');
  expect(screen.getByText(/Could not load harvest history/)).toBeTruthy();
  expect(screen.getByText(/Could not load auto-compound settings/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('Loading your rewards')).toBeTruthy();
  await answerAll();
  expect(heading()).toBe('Ready to claim');
});

it('keeps the rewards on screen when a refresh fails', async () => {
  connect('0x1');
  render(<HarvestPage />);
  await answerAll();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(screen.getByRole('button', { name: 'Refreshing' })).toBeTruthy();
  await answerAll(502);
  expect(screen.getByText('$25')).toBeTruthy();
  expect(screen.getByText(/Could not load rewards/)).toBeTruthy();
});

it('asks for nothing when only a Solana wallet is connected', async () => {
  connect(undefined);
  render(<HarvestPage />);
  expect(heading()).toBe('Nothing to claim right now');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await act(async () => {});
  expect(heading()).toBe('Nothing to claim right now');
  expect(asked).toEqual([]);
});
