import 'server-only';
import { VersionedTransaction } from '@solana/web3.js';
import { erc20Abi, type Hex, type Log, type PublicClient, parseAbi, parseEventLogs } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getChainId } from '@/lib/utils/chains';
import { truncateAddress } from '@/lib/utils/formatting';
import type { SimulationResult, StateChange } from '@/types/sequencer';
import type { ChainId, UnsignedTx } from '@/types/shared';
import { getServerEnv } from '../server/env';
import { getPublicClient } from '../server/rpc';
import { getSolanaConnection } from '../server/solana';
import { decodeRevertReason } from './errors';

type SimulatedTx = Pick<UnsignedTx, 'to' | 'data' | 'value'>;

interface BundleParams {
  chain: ChainId;
  from: string;
  transactions: SimulatedTx[];
}

const TRANSFER_EVENTS = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);

const UNKNOWN_AMOUNT = 'Some';

/** The address `eth_simulateV1` gives the transfer logs it adds for native ETH. */
const NATIVE_TRANSFER_ADDRESS = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

export async function simulateTransaction(params: {
  chain: ChainId;
  to: string;
  from: string;
  data: string;
  value: string;
}): Promise<SimulationResult> {
  const { chain, from, to, data, value } = params;
  return simulateTransactions({
    chain,
    from,
    transactions: [{ to, data, value: BigInt(value) }],
  });
}

export async function simulateTransactions(params: BundleParams): Promise<SimulationResult> {
  if (params.transactions.length === 0) return failure('There is no transaction to simulate.');
  if (params.chain === 'solana') {
    if (params.transactions.length > 1) {
      return failure('Verdant cannot simulate several Solana transactions together.');
    }
    return simulateSolanaTransaction(params.transactions[0].data);
  }

  try {
    const client = getPublicClient(params.chain);
    if (!(await areAllCallsToContracts(client, params.transactions))) {
      return failure('This transaction calls an address that is not a contract.');
    }

    try {
      return await simulateOnNode(client, params);
    } catch (err) {
      if (!getServerEnv().TENDERLY_ACCESS_KEY) throw err;
      console.error('RPC simulation failed, trying Tenderly:', err);
      return await simulateWithTenderly(params);
    }
  } catch (err) {
    console.error('Simulation error:', err);
    return failure(err instanceof Error ? err.message : 'Unknown simulation error');
  }
}

/** The EVM reports success for a call to an address without code, though it does nothing. */
async function areAllCallsToContracts(client: PublicClient, transactions: SimulatedTx[]) {
  const called = new Set(transactions.filter((t) => t.data !== '0x').map((t) => t.to));
  const codes = await Promise.all(
    [...called].map((address) => client.getCode({ address: address as Hex })),
  );
  return codes.every((code) => code && code !== '0x');
}

const failure = (revertReason: string, revertData?: string): SimulationResult => ({
  success: false,
  revertReason,
  revertData,
  simulatedAt: new Date(),
});

async function simulateOnNode(
  client: PublicClient,
  { chain, from, transactions }: BundleParams,
): Promise<SimulationResult> {
  const [block] = await client.simulateBlocks({
    blocks: [
      {
        calls: transactions.map((tx) => ({
          account: from as Hex,
          to: tx.to as Hex,
          data: tx.data as Hex,
          value: tx.value,
        })),
      },
    ],
    traceTransfers: true,
  });
  const calls = block?.calls ?? [];
  const failed = calls.find((call) => call.status !== 'success');
  if (failed) return failure(decodeRevertReason(failed.data), failed.data);
  if (calls.length !== transactions.length) {
    throw new Error('The simulation did not cover every transaction.');
  }

  return {
    success: true,
    gasEstimate: calls.reduce((sum, call) => sum + call.gasUsed, 0n),
    stateChanges: await netBalanceChanges(
      client,
      chain,
      from,
      calls.flatMap((call) => call.logs ?? []),
    ),
    simulatedAt: new Date(),
  };
}

async function netBalanceChanges(
  client: PublicClient,
  chain: ChainId,
  wallet: string,
  logs: Log[],
): Promise<StateChange[]> {
  const isWallet = (address: string) => address.toLowerCase() === wallet.toLowerCase();
  const net = new Map<string, bigint>();
  for (const { address, args } of parseEventLogs({ abi: TRANSFER_EVENTS, logs })) {
    const received = isWallet(args.to) ? args.value : 0n;
    const sent = isWallet(args.from) ? args.value : 0n;
    const token = address.toLowerCase();
    net.set(token, (net.get(token) ?? 0n) + received - sent);
  }

  return Promise.all(
    [...net]
      .filter(([, change]) => change !== 0n)
      .map(async ([address, change]): Promise<StateChange> => {
        const token = await describeToken(client, chain, address);
        return {
          asset: token?.symbol ?? truncateAddress(address),
          assetAddress: address === NATIVE_TRANSFER_ADDRESS ? '' : address,
          change: token ? change.toString() : UNKNOWN_AMOUNT,
          type: 'balance',
          decimals: token?.decimals ?? 0,
          chainId: chain,
        };
      }),
  );
}

async function describeToken(
  client: PublicClient,
  chain: ChainId,
  address: string,
): Promise<{ symbol: string; decimals: number } | null> {
  if (address === NATIVE_TRANSFER_ADDRESS) return { symbol: 'ETH', decimals: 18 };
  const known = Object.values(SUPPORTED_TOKENS).find(
    (t) => t.addresses[chain]?.toLowerCase() === address,
  );
  if (known) return known;
  try {
    const token = { address: address as Hex, abi: erc20Abi } as const;
    const [symbol, decimals] = await Promise.all([
      client.readContract({ ...token, functionName: 'symbol' }),
      client.readContract({ ...token, functionName: 'decimals' }),
    ]);
    return { symbol, decimals };
  } catch {
    return null;
  }
}

async function simulateWithTenderly({
  chain,
  from,
  transactions,
}: BundleParams): Promise<SimulationResult> {
  const {
    TENDERLY_ACCESS_KEY: key,
    TENDERLY_ACCOUNT_SLUG: account,
    TENDERLY_PROJECT_SLUG: project,
  } = getServerEnv();
  if (!key || !account || !project) throw new Error('Tenderly not configured');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(
      `https://api.tenderly.co/api/v1/account/${account}/project/${project}/simulate-bundle`,
      {
        method: 'POST',
        headers: { 'X-Access-Key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          simulations: transactions.map((tx) => ({
            network_id: String(getChainId(chain)),
            from,
            to: tx.to,
            input: tx.data,
            value: tx.value.toString(),
            save: false,
          })),
        }),
        signal: controller.signal,
      },
    );
    const json = await res.json();
    const results: Array<{
      transaction?: { status?: boolean; error_message?: string; gas_used?: number };
    }> = json.simulation_results ?? [];
    const failed = results.find((r) => !r.transaction?.status);
    const stoppedEarly = results.length !== transactions.length;
    if (failed || stoppedEarly) {
      return failure(failed?.transaction?.error_message || 'Tenderly simulation failed');
    }
    return {
      success: true,
      gasEstimate: BigInt(results.reduce((sum, r) => sum + (r.transaction?.gas_used ?? 0), 0)),
      stateChanges: [],
      simulatedAt: new Date(),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function simulateSolanaTransaction(base64Tx: string): Promise<SimulationResult> {
  try {
    const connection = getSolanaConnection();
    const tx = VersionedTransaction.deserialize(Buffer.from(base64Tx, 'base64'));
    const result = await connection.simulateTransaction(tx);

    return {
      success: !result.value.err,
      revertReason: result.value.err ? JSON.stringify(result.value.err) : undefined,
      simulatedAt: new Date(),
    };
  } catch (err) {
    return {
      success: false,
      revertReason: err instanceof Error ? err.message : 'Solana simulation failed',
      simulatedAt: new Date(),
    };
  }
}
