import { drizzle } from 'drizzle-orm/postgres-js';
import { expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db/client';
import * as schema from '@/lib/db/schema';
import { getCachedBridgeQuotes } from '../bridgeQuotesCache';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db/client', () => ({ getDb: vi.fn() }));

it('serves a quote only to the same route, amount, recipient and slippage', async () => {
  const logQuery = vi.fn();
  vi.mocked(getDb).mockReturnValue(drizzle.mock({ schema, logger: { logQuery } }));

  const read = getCachedBridgeQuotes({
    fromChain: 'ethereum',
    toChain: 'base',
    token: 'USDC',
    amount: '100',
    recipientAddress: '0xabc',
    slippagePercent: 0.4,
  });

  // The mock database logs a query and then has nowhere to send it.
  await expect(read).rejects.toThrow();

  const [sql, params] = logQuery.mock.calls[0];
  for (const column of [
    'from_chain',
    'to_chain',
    'token',
    'amount_wei',
    'recipient',
    'slippage_percent',
  ]) {
    expect(sql).toMatch(new RegExp(`"${column}" = \\$\\d`));
  }
  expect(sql).toMatch(/"expires_at" > \$\d/);
  expect(params).toEqual(
    expect.arrayContaining(['ethereum', 'base', 'USDC', '100', '0xabc', '0.4']),
  );
});
