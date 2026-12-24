/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useWallet } from '@/hooks/useWallet';
import { isDemoMode } from '@/lib/demo/wallet';
import Home from '../page';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: vi.fn() }));
vi.mock('@/lib/demo/wallet', () => ({ isDemoMode: vi.fn() }));
vi.mock('@/components/wallet/ConnectButton', () => ({ ConnectButton: () => null }));
vi.mock('@/components/moss/MossGround', () => ({
  MossGround: ({ children }: { children: React.ReactNode }) => children,
  MossPath: () => null,
}));

const walletIs = (isConnected: boolean) =>
  vi.mocked(useWallet).mockReturnValue({
    isConnected,
    isMounted: true,
    enableDebug: vi.fn(),
  } as Partial<ReturnType<typeof useWallet>> as ReturnType<typeof useWallet>);

beforeEach(() => push.mockClear());
afterEach(cleanup);

it('sends a connected wallet on to the dashboard', () => {
  vi.mocked(isDemoMode).mockReturnValue(false);
  walletIs(true);
  render(<Home />);
  expect(push).toHaveBeenCalledWith('/dashboard');
});

it('stays for a visitor with no wallet', () => {
  vi.mocked(isDemoMode).mockReturnValue(false);
  walletIs(false);
  render(<Home />);
  expect(push).not.toHaveBeenCalled();
});

it('stays in the demo, whose wallet is always connected', () => {
  vi.mocked(isDemoMode).mockReturnValue(true);
  walletIs(true);
  render(<Home />);
  expect(push).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Open the demo dashboard' })).toBeTruthy();
});
