/**
 * @vitest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import { useHarvest } from '../useHarvest';

const sendTransactionAsync = vi.fn();
const wallet = { evmAddress: '0xme' as string | undefined };
vi.mock('wagmi', () => ({ useSendTransaction: () => ({ sendTransactionAsync }) }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: () => wallet }));
vi.mock('@/lib/utils/fetch', () => ({ fetchWithTimeout: vi.fn() }));

const CLAIMS = [
  { to: '0xa', data: '0x01', value: '0' },
  { to: '0xb', data: '0x02', value: '5' },
];
const answer = (...bodies: unknown[]) => {
  for (const body of bodies) vi.mocked(fetchWithTimeout).mockResolvedValueOnce(Response.json(body));
};
const passed = { success: true };

beforeEach(() => {
  vi.resetAllMocks();
  wallet.evmAddress = '0xme';
});

const harvest = async (refusal?: string) => {
  const { result } = renderHook(() => useHarvest());
  await act(async () => {
    const done = result.current.harvest('aave', 'base');
    if (refusal === undefined) await done;
    else await expect(done).rejects.toThrow(refusal);
  });
  expect(result.current).toMatchObject({ isSimulating: false, isSigning: false });
  return result.current;
};

it('simulates every claim before it signs any of them', async () => {
  answer({ txs: CLAIMS }, passed, passed);
  sendTransactionAsync.mockResolvedValueOnce('0x1').mockResolvedValueOnce('0x2');
  const { lastTxHash, error } = await harvest();
  expect(lastTxHash).toBe('0x2');
  expect(error).toBeNull();
  const simulated = vi.mocked(fetchWithTimeout).mock.calls[2];
  expect(simulated[0]).toBe('/api/simulate');
  expect(JSON.parse(String(simulated[1]?.body))).toEqual({
    chain: 'base',
    to: '0xb',
    from: '0xme',
    data: '0x02',
    value: '5',
  });
  expect(sendTransactionAsync.mock.calls).toEqual([
    [{ to: '0xa', data: '0x01', value: 0n, chainId: 8453 }],
    [{ to: '0xb', data: '0x02', value: 5n, chainId: 8453 }],
  ]);
});

it('signs nothing when one claim would revert', async () => {
  answer({ txs: CLAIMS }, passed, { success: false, revertReason: 'paused' });
  expect((await harvest('Simulation failed: paused')).error).toBe('Simulation failed: paused');
  expect(sendTransactionAsync).not.toHaveBeenCalled();
});

it('signs nothing when there is nothing to claim, or no wallet', async () => {
  answer({ txs: [] });
  expect((await harvest()).error).toBeNull();
  wallet.evmAddress = undefined;
  expect((await harvest('Wallet not connected')).error).toBe('Wallet not connected');
  expect(fetchWithTimeout).toHaveBeenCalledTimes(1);
  expect(sendTransactionAsync).not.toHaveBeenCalled();
});

it.each([
  [new Error('User rejected the request'), 'Transaction cancelled'],
  [Object.assign(new Error('no'), { code: 4001 }), 'Transaction cancelled'],
  [new Error('rpc down'), 'Signing failed. Please try again.'],
])('says what became of a claim that was not signed', async (reason, message) => {
  answer({ txs: CLAIMS }, passed, passed);
  sendTransactionAsync.mockRejectedValueOnce(reason);
  expect((await harvest(reason.message)).error).toBe(message);
  expect(sendTransactionAsync).toHaveBeenCalledTimes(1);
});
