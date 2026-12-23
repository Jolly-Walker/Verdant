import 'server-only';
import { VersionedTransaction } from '@solana/web3.js';
import { erc20Abi, type Hex, type Log, type PublicClient, parseAbi, parseEventLogs } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import { getChainId } from '@/lib/utils/chains';
import { truncateAddress } from '@/lib/utils/formatting';
import type { SimulationResult, StateChange } from '@/types/sequencer';
import type { ChainId, ProtocolId, UnsignedTx } from '@/types/shared';
import { getServerEnv } from '../server/env';
import { getPublicClient } from '../server/rpc';
import { getSolanaConnection } from '../server/solana';
import { decodeRevertReason } from './errors';

/**
 * Estimates the gas required to bridge an asset.
 * Refactored to use ChainPlugin's estimation logic.
 */
export async function estimateBridgeGas(sourceChain: ChainId, _asset: string): Promise<number> {
  const plugin = CHAIN_REGISTRY[sourceChain];
  if (!plugin) return 65_000;

  // We pass a dummy tx to get a baseline estimate from the plugin
  // In a real scenario, buildBridgeTx would provide the data
  return plugin.estimateGasCostUsd({});
}

/**
 * Estimates the gas required to deposit into a protocol.
 */
export async function estimateDepositGas(
  destChain: ChainId,
  _protocol: ProtocolId,
  _asset: string,
): Promise<number> {
  const plugin = CHAIN_REGISTRY[destChain];
  if (!plugin) return 250_000;

  return plugin.estimateGasCostUsd({});
}

type SimulatedTx = Pick<UnsignedTx, 'to' | 'data' | 'value'>;

interface BundleParams {
  chain: ChainId;
  from: string;
  transactions: SimulatedTx[];
}

const TRANSFER_EVENTS = parseAbi([
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);

/** The address `eth_simulateV1` gives the transfer logs it adds for native ETH. */
const NATIVE_TRANSFER_ADDRESS = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

/** `simulateTransactions` for one transaction. */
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

/**
 * Simulates transactions in order, each on the state the one before it leaves, so
 * a deposit is tried with its approval already in place. Succeeds only if they
 * all do.
 */
export async function simulateTransactions(params: BundleParams): Promise<SimulationResult> {
  if (params.transactions.length === 0) return failure('There is no transaction to simulate.');
  if (params.chain === 'solana') {
    if (params.transactions.length > 1) {
      return failure('Verdant cannot simulate several Solana transactions together.');
    }
    return simulateSolanaTransaction(params.transactions[0]);
  }

  try {
    const client = getPublicClient(params.chain);
    // A call to an address without code "succeeds" and does nothing, or loses what is sent.
    const contracts = new Set(params.transactions.filter((t) => t.data !== '0x').map((t) => t.to));
    const codes = await Promise.all(
      [...contracts].map((address) => client.getCode({ address: address as Hex })),
    );
    if (codes.some((code) => !code || code === '0x')) {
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

const failure = (revertReason: string, revertData?: string): SimulationResult => ({
  success: false,
  revertReason,
  revertData,
  simulatedAt: new Date(),
});

/** Uses `eth_simulateV1`, a standard method that Alchemy serves on all three EVM chains. */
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
    stateChanges: await balanceChanges(
      client,
      chain,
      from,
      calls.flatMap((call) => call.logs ?? []),
    ),
    simulatedAt: new Date(),
  };
}

/** What the wallet ends up with more or less of, one entry per token. */
async function balanceChanges(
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
          // Without its decimals the size cannot be said, only that it moved.
          change: token ? change.toString() : 'Some',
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
  // Mock Pendle entries reuse a real token's address, so the first match is the real one.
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
    // Tenderly stops at the first failure, so fewer results than transactions is one too.
    if (failed || results.length !== transactions.length) {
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

/** `data` is the whole transaction in base64. */
async function simulateSolanaTransaction(params: { data: string }): Promise<SimulationResult> {
  try {
    const connection = getSolanaConnection();
    const tx = VersionedTransaction.deserialize(Buffer.from(params.data, 'base64'));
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
