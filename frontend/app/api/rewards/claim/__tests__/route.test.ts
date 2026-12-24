import { NextRequest } from 'next/server';
import { decodeFunctionData, parseAbi } from 'viem';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { GET } from '../../route';
import { POST } from '../route';

const USER = '0x1234567890123456789012345678901234567890';
const EUL = '0x3333333333333333333333333333333333333333';
const PROOF = `0x${'ab'.repeat(32)}`;

/** The shape of Merkl's `/v4/users/{address}/rewards`, for a wallet that has claimed 6 of 10. */
const MERKL_ANSWER = [
  {
    chain: { id: 8453 },
    rewards: [
      {
        amount: '10000000000000000000',
        claimed: '6000000000000000000',
        pending: '1000000000000000000',
        token: { address: EUL, symbol: 'EUL', decimals: 18, price: 5 },
        proofs: [PROOF],
      },
    ],
  },
];

vi.stubGlobal('fetch', async (input: string | URL) => {
  const url = new URL(input);
  const isRewards =
    url.host === 'api.merkl.xyz' && /^\/v4\/users\/0x\w{40}\/rewards$/.test(url.pathname);
  if (!isRewards) return new Response('Route not found', { status: 404 });
  return Response.json(url.searchParams.get('chainId') === '8453' ? MERKL_ANSWER : []);
});
afterEach(() => vi.clearAllMocks());

const claim = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/rewards/claim', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

it('lists a Merkl reward once, at what is left to claim', async () => {
  const url = `http://localhost/api/rewards?address=${USER}&chain=base`;
  const { rewards, totalUsd } = await (await GET(new NextRequest(url))).json();
  expect(rewards).toEqual([
    { protocol: 'merkl', chain: 'base', token: 'EUL', amount: '4.00000000', amountUsd: 20 },
  ]);
  expect(totalUsd).toBe(20);
});

it('answers a claim with a transaction for the total ever earned, which Merkl checks', async () => {
  const res = await claim({ protocol: 'merkl', chain: 'base', address: USER });
  expect(res.status).toBe(200);
  const { txs } = await res.json();
  expect(txs).toHaveLength(1);
  expect(txs[0]).toMatchObject({ chainId: 8453, value: '0' });
  const { args } = decodeFunctionData({
    abi: parseAbi([
      'function claim(address[] users, address[] tokens, uint256[] amounts, bytes32[][] proofs)',
    ]),
    data: txs[0].data,
  });
  expect(args).toEqual([[USER], [EUL], [10n ** 19n], [[PROOF]]]);
});

it('answers with nothing to sign when nothing is left to claim', async () => {
  const res = await claim({ protocol: 'merkl', chain: 'ethereum', address: USER });
  expect(await res.json()).toEqual({ txs: [] });
});

it('refuses a chain Merkl does not pay on', async () => {
  const res = await claim({ protocol: 'merkl', chain: 'solana', address: USER });
  expect(res.status).toBe(400);
});
