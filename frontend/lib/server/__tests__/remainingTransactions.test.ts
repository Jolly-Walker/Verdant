import { encodeFunctionData, erc20Abi, type Hex, maxUint256 } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SequenceStep } from '@/types/sequencer';
import type { UnsignedTx } from '@/types/shared';
import { remainingTransactions } from '../remainingTransactions';
import { getPublicClient } from '../rpc';

vi.mock('server-only', () => ({}));
vi.mock('../rpc', () => ({ getPublicClient: vi.fn() }));

const WALLET = '0x1234567890123456789012345678901234567890';
const SPENDER = '0x5c7BCd6E7De5423a257D81B442095A1a6ced35C5';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';

const readContract = vi.fn();
const waitForTransactionReceipt = vi.fn();

const approve = (token: string, amount: bigint): UnsignedTx => ({
  chainId: 1,
  to: token,
  data: encodeFunctionData({
    abi: erc20Abi,
    functionName: 'approve',
    args: [SPENDER as Hex, amount],
  }),
  value: 0n,
  description: 'Approve',
});
const deposit: UnsignedTx = {
  chainId: 1,
  to: SPENDER,
  data: '0xdeadbeef',
  value: 0n,
  description: 'Deposit',
};
// Only the fields it reads.
const step = (fields: Partial<SequenceStep> = {}) =>
  ({ chain: 'ethereum', ...fields }) as SequenceStep;
const names = (txs: UnsignedTx[]) => txs.map((tx) => tx.description);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(getPublicClient).mockReturnValue({
    readContract,
    waitForTransactionReceipt,
  } as unknown as ReturnType<typeof getPublicClient>);
});

describe('remainingTransactions', () => {
  it.each([
    [0n, ['Approve', 'Deposit']],
    [99n, ['Approve', 'Deposit']],
    [100n, ['Deposit']],
  ])('with an allowance of %s asks for %j', async (allowance, expected) => {
    readContract.mockResolvedValue(allowance);
    const txs = await remainingTransactions(step(), [approve(USDC, 100n), deposit], WALLET);
    expect(names(txs)).toEqual(expected);
    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: 'allowance', args: [WALLET, SPENDER] }),
    );
  });

  it('resumes after a mined approval without asking for it again', async () => {
    waitForTransactionReceipt.mockResolvedValue({ blockNumber: 7n });
    readContract.mockResolvedValue(100n);
    const halfway = step({
      transactions: [{ unsignedTx: approve(USDC, 100n), txHash: '0xa', confirmed: true }],
    });
    const txs = await remainingTransactions(halfway, [approve(USDC, 100n), deposit], WALLET);
    expect(names(txs)).toEqual(['Deposit']);
    // Read no earlier than the approval, or a node that lags would ask for it twice.
    expect(readContract).toHaveBeenCalledWith(expect.objectContaining({ blockNumber: 7n }));
  });

  it('asks when the allowance cannot be read, unless the step already had it mined', async () => {
    readContract.mockRejectedValue(new Error('rpc down'));
    const built = [approve(USDC, 100n), deposit];
    expect(names(await remainingTransactions(step(), built, WALLET))).toEqual([
      'Approve',
      'Deposit',
    ]);
    const halfway = step({
      transactions: [{ unsignedTx: approve(USDC, 100n), txHash: '0xa', confirmed: true }],
    });
    waitForTransactionReceipt.mockResolvedValue({ blockNumber: 7n });
    expect(names(await remainingTransactions(halfway, built, WALLET))).toEqual(['Deposit']);
  });

  it('clears a short USDT allowance first, on Ethereum only', async () => {
    readContract.mockResolvedValue(1n);
    const built = [approve(USDT, 100n), deposit];
    const txs = await remainingTransactions(step(), built, WALLET);
    expect(txs).toHaveLength(3);
    expect(txs[0].data).toBe(approve(USDT, 0n).data);

    readContract.mockResolvedValue(0n);
    expect(await remainingTransactions(step(), built, WALLET)).toHaveLength(2);
    readContract.mockResolvedValue(1n);
    expect(await remainingTransactions(step({ chain: 'base' }), built, WALLET)).toHaveLength(2);
  });

  it('reads an unlimited approval as short until it is given', async () => {
    readContract.mockResolvedValue(maxUint256 - 1n);
    expect(
      await remainingTransactions(step(), [approve(USDC, maxUint256), deposit], WALLET),
    ).toHaveLength(2);
  });
});
