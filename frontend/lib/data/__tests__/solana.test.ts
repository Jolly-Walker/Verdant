import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { fetchSolanaTokenBalances } from '../solana';

const tokenAccount = (mint: string, uiAmount: number) => ({
  account: { data: { parsed: { info: { mint, tokenAmount: { uiAmount } } } } },
});

vi.mock('@/lib/server/solana', () => ({
  getSolanaConnection: vi.fn(() => ({
    getBalance: vi.fn().mockResolvedValue(1e9),
    getParsedTokenAccountsByOwner: vi.fn().mockResolvedValue({
      value: [
        tokenAccount('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 25),
        tokenAccount('So11111111111111111111111111111111111111112', 0),
        tokenAccount('Unknown1111111111111111111111111111111Mint', 7),
      ],
    }),
  })),
}));

vi.mock('../prices', () => ({
  fetchTokenPrices: vi.fn().mockResolvedValue({ 'coingecko:solana': 150, 'coingecko:usd-coin': 1 }),
}));

describe('fetchSolanaTokenBalances', () => {
  it('values SOL and SPL tokens, and leaves out empty accounts', async () => {
    const positions = await fetchSolanaTokenBalances('vines1vzrYbzLMRdu58syvpk9H76B4T12zDkC7y3R84');

    expect(positions.map(({ asset, amount, amountUsd }) => [asset, amount, amountUsd])).toEqual([
      ['SOL', 1, 150],
      ['USDC', 25, 25],
      ['Unkn...Mint', 7, 0],
    ]);
    expect(positions.every((p) => p.chain === 'solana' && p.positionType === 'wallet')).toBe(true);
  });
});
