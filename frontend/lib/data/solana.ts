import 'server-only';
import { PublicKey } from '@solana/web3.js';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getSolanaConnection } from '@/lib/server/solana';
import { withTimeout } from '@/lib/utils/fetch';
import type { RawPosition } from '@/types/shared';
import { fetchTokenPrices } from './prices';

const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const RPC_TIMEOUT_MS = 10_000;

/** By mint. Verdant shows these but has no other use for them. */
const DISPLAY_ONLY_TOKENS: Record<string, { symbol: string; coingeckoId: string }> = {
  So11111111111111111111111111111111111111112: { symbol: 'wSOL', coingeckoId: 'solana' },
  J1toso9zYvRGbHcvY9PrpCfMmcQykSreSsiS6UvvS8hH: {
    symbol: 'JitoSOL',
    coingeckoId: 'jito-staked-sol',
  },
  mSoLzYSa17Bg69K5T6S2n4E52KstT6FBa9M93nE8h7J: { symbol: 'mSOL', coingeckoId: 'msol' },
  bSo13r4T9reA9S6S7Gf5D7U5Gf5D7U5Gf5D7U5Gf5D7: {
    symbol: 'bSOL',
    coingeckoId: 'solblaze-staked-sol',
  },
  DezXAZ8z7PnrnMcZE2z49W2n4f38RZ8feY6e8uKdiW1A: { symbol: 'BONK', coingeckoId: 'bonk' },
};

function describeMint(mint: string): { symbol: string; priceId: string | null } {
  if (mint === SYSTEM_PROGRAM) return { symbol: 'SOL', priceId: 'coingecko:solana' };

  const token =
    Object.values(SUPPORTED_TOKENS).find((t) => t.addresses.solana === mint) ??
    DISPLAY_ONLY_TOKENS[mint];
  return token
    ? { symbol: token.symbol, priceId: `coingecko:${token.coingeckoId}` }
    : { symbol: `${mint.slice(0, 4)}...${mint.slice(-4)}`, priceId: null };
}

export async function fetchSolanaTokenBalances(address: string): Promise<RawPosition[]> {
  const connection = getSolanaConnection();

  try {
    const owner = new PublicKey(address);
    const [lamports, accounts] = await Promise.all([
      withTimeout(connection.getBalance(owner), RPC_TIMEOUT_MS),
      withTimeout(
        connection.getParsedTokenAccountsByOwner(owner, {
          programId: new PublicKey(TOKEN_PROGRAM),
        }),
        RPC_TIMEOUT_MS,
      ),
    ]);

    const held = [
      { id: `solana-sol-${address}`, mint: SYSTEM_PROGRAM, amount: lamports / 1e9 },
      ...accounts.value.map(({ account }) => {
        const { mint, tokenAmount } = account.data.parsed.info;
        return { id: `solana-${mint}-${address}`, mint, amount: tokenAmount.uiAmount };
      }),
    ]
      .filter(({ amount }) => amount > 0)
      .map((balance) => ({ ...balance, ...describeMint(balance.mint) }));

    const prices = await fetchTokenPrices(held.flatMap(({ priceId }) => priceId ?? []));

    return held.map(({ id, mint, amount, symbol, priceId }) => ({
      id,
      protocol: 'wallet',
      chain: 'solana',
      asset: symbol,
      assetAddress: mint,
      amount,
      amountUsd: amount * ((priceId && prices[priceId]) || 0),
      currentApy: 0,
      positionType: 'wallet',
      claimableRewards: [],
      metadata: { coingeckoId: priceId },
    }));
  } catch (err) {
    console.warn(`[solana] failed to fetch balances for ${address}:`, err);
    return [];
  }
}
