import { beforeEach, expect, it, vi } from 'vitest';
import type { Config } from 'wagmi';
import { getAccount, getPublicClient } from 'wagmi/actions';
import { requireNetwork, waitUntilMined, whyNothingWasSent } from '../wallet';

vi.mock('wagmi/actions', () => ({ getAccount: vi.fn(), getPublicClient: vi.fn() }));

const config = {} as Config;
const wait = vi.fn();
const switchChain = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(getAccount).mockReturnValue({ chainId: 1 } as ReturnType<typeof getAccount>);
  vi.mocked(getPublicClient).mockReturnValue({
    waitForTransactionReceipt: wait,
  } as unknown as ReturnType<typeof getPublicClient>);
});

it('asks for a switch only when the wallet is on another network', async () => {
  await requireNetwork(config, 'ethereum', switchChain);
  expect(switchChain).not.toHaveBeenCalled();
  await requireNetwork(config, 'base', switchChain);
  expect(switchChain).toHaveBeenCalledWith({ chainId: 8453 });
});

it('tells a refused switch from one the wallet cannot make', async () => {
  switchChain.mockRejectedValueOnce({ name: 'UserRejectedRequestError' });
  await expect(requireNetwork(config, 'base', switchChain)).rejects.toThrow('accept the switch');
  switchChain.mockRejectedValueOnce(new Error('unsupported'));
  await expect(requireNetwork(config, 'base', switchChain)).rejects.toThrow('yourself');
});

it.each([
  ['cancelled', 'success', /cancelled/],
  ['replaced', 'success', /different transaction/],
  [undefined, 'reverted', /failed on-chain/],
])('does not count a transaction that was %s and %s', async (reason, status, why) => {
  wait.mockImplementation(async ({ onReplaced }) => {
    if (reason) onReplaced({ reason });
    return { status, transactionHash: '0xnew' };
  });
  expect((await waitUntilMined(config, 1, '0xold')).voided).toMatch(why);
});

it('follows a transaction the wallet sped up', async () => {
  wait.mockImplementation(async ({ onReplaced }) => {
    onReplaced({ reason: 'repriced' });
    return { status: 'success', transactionHash: '0xnew' };
  });
  expect(await waitUntilMined(config, 1, '0xold')).toEqual({ txHash: '0xnew' });
});

it('is sure that nothing was sent only when the wallet says so', () => {
  const wrapped = { name: 'TransactionExecutionError', cause: { code: 4001 } };
  expect(whyNothingWasSent(wrapped, 'base')).toContain('cancelled by user');
  expect(whyNothingWasSent({ name: 'ConnectorChainMismatchError' }, 'base')).toContain(
    'not on Base',
  );
  expect(whyNothingWasSent(new Error('timeout'), 'base')).toBeNull();
  expect(whyNothingWasSent('?', 'base')).toBeNull();
});
