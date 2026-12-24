import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

vi.mock('@/lib/server/rpc', () => ({
  getPublicClient: vi.fn(),
  fetchGasPrice: vi.fn(),
}));

vi.mock('@/lib/data/prices', () => ({
  getEthPrice: vi.fn(),
}));

import { getEthPrice } from '@/lib/data/prices';
import { fetchGasPrice, getPublicClient } from '@/lib/server/rpc';
import { ALL_CHAINS, type ChainId } from '@/types/shared';
import type { ChainPlugin } from '../../types/chain-plugin';
import { CHAIN_REGISTRY } from '../index';
import { CHAIN_DISPLAY_MAP, type ChainDisplayMetadata, evmChainId } from '../metadata';

const EVM_CHAINS = ['ethereum', 'arbitrum', 'base'] as const satisfies readonly ChainId[];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CHAIN_REGISTRY', () => {
  it('registers exactly the chains declared in ALL_CHAINS', () => {
    expect(Object.keys(CHAIN_REGISTRY).sort()).toEqual([...ALL_CHAINS].sort());
  });

  it.each(
    Object.entries(CHAIN_REGISTRY),
  )('%s plugin implements every ChainPlugin member with a valid shape', (key, plugin) => {
    expect(plugin.id).toBe(key);
    expect(plugin.displayName.length).toBeGreaterThan(0);
    expect(plugin.defillamaChain.length).toBeGreaterThan(0);
    expect(['evm', 'solana']).toContain(plugin.family);
    expect(plugin.explorerUrl).toMatch(/^https:\/\/[^/]+$/);
    expect(plugin.nativeCurrency.symbol.length).toBeGreaterThan(0);
    expect(Number.isInteger(plugin.nativeCurrency.decimals)).toBe(true);
    expect(typeof plugin.estimateGasCostUsd).toBe('function');
  });

  it('gives every EVM chain a unique positive numeric EIP-155 chain id', () => {
    const ids = EVM_CHAINS.map((c) => CHAIN_REGISTRY[c].chainIdOrNetwork);
    for (const id of ids) {
      expect(typeof id).toBe('number');
      expect(Number.isInteger(id)).toBe(true);
      expect(id as number).toBeGreaterThan(0);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('pins the canonical chain ids and native-currency decimals', () => {
    expect(CHAIN_REGISTRY.ethereum.chainIdOrNetwork).toBe(1);
    expect(CHAIN_REGISTRY.arbitrum.chainIdOrNetwork).toBe(42161);
    expect(CHAIN_REGISTRY.base.chainIdOrNetwork).toBe(8453);
    expect(CHAIN_REGISTRY.solana.chainIdOrNetwork).toBe('solana-mainnet');

    for (const evm of EVM_CHAINS) {
      expect(CHAIN_REGISTRY[evm].family).toBe('evm');
      expect(CHAIN_REGISTRY[evm].nativeCurrency).toEqual({ symbol: 'ETH', decimals: 18 });
    }
    expect(CHAIN_REGISTRY.solana.family).toBe('solana');
    expect(CHAIN_REGISTRY.solana.nativeCurrency).toEqual({ symbol: 'SOL', decimals: 9 });
  });

  it('returns undefined for an unknown chain lookup, without throwing', () => {
    const registry: Record<string, ChainPlugin | undefined> = CHAIN_REGISTRY;
    expect(registry.polygon).toBeUndefined();
    expect(registry['']).toBeUndefined();
  });
});

describe('CHAIN_DISPLAY_MAP', () => {
  it('covers exactly the chains declared in ALL_CHAINS', () => {
    expect(Object.keys(CHAIN_DISPLAY_MAP).sort()).toEqual([...ALL_CHAINS].sort());
  });

  it.each(
    Object.entries(CHAIN_DISPLAY_MAP),
  )('%s metadata is well-formed and self-consistent', (key, meta) => {
    expect(meta.id).toBe(key);
    expect(meta.displayName.length).toBeGreaterThan(0);
    expect(meta.explorerUrl).toMatch(/^https:\/\/[^/]+$/);
    expect(meta.coingeckoId.length).toBeGreaterThan(0);
    expect(meta.nativeCurrency.decimals).toBeGreaterThan(0);
  });

  it('agrees with the chain plugins on every field', () => {
    for (const chain of ALL_CHAINS) {
      expect(CHAIN_REGISTRY[chain]).toMatchObject(CHAIN_DISPLAY_MAP[chain]);
    }
  });

  it('maps every ETH-native chain to the ethereum coingecko id and solana to solana', () => {
    expect(CHAIN_DISPLAY_MAP.ethereum.coingeckoId).toBe('ethereum');
    expect(CHAIN_DISPLAY_MAP.arbitrum.coingeckoId).toBe('ethereum');
    expect(CHAIN_DISPLAY_MAP.base.coingeckoId).toBe('ethereum');
    expect(CHAIN_DISPLAY_MAP.solana.coingeckoId).toBe('solana');
  });

  it('returns undefined for an unknown chain lookup, without throwing', () => {
    const map: Record<string, ChainDisplayMetadata | undefined> = CHAIN_DISPLAY_MAP;
    expect(map.optimism).toBeUndefined();
  });
});

it('evmChainId knows EVM chains only', () => {
  expect(ALL_CHAINS.map(evmChainId)).toEqual([1, 42161, 8453, undefined]);
});

describe('EVM estimateGasCostUsd', () => {
  const CASES: Array<{
    chain: (typeof EVM_CHAINS)[number];
    gwei: number;
    eth: number;
    usd: number;
  }> = [
    { chain: 'ethereum', gwei: 20, eth: 3000, usd: 15 }, // 250000 * 20 gwei = 0.005 ETH
    { chain: 'arbitrum', gwei: 0.1, eth: 2500, usd: 0.2 }, // 800000 * 0.1 gwei = 8e-5 ETH
    { chain: 'base', gwei: 0.05, eth: 2000, usd: 0.025 }, // 250000 * 0.05 gwei = 1.25e-5 ETH
  ];

  it.each(CASES)('$chain: $gwei gwei at $$eth/ETH costs $$usd', async ({
    chain,
    gwei,
    eth,
    usd,
  }) => {
    vi.mocked(fetchGasPrice).mockResolvedValue(gwei);
    vi.mocked(getEthPrice).mockResolvedValue(eth);

    const cost = await CHAIN_REGISTRY[chain].estimateGasCostUsd({});

    expect(fetchGasPrice).toHaveBeenCalledWith(chain);
    expect(getEthPrice).toHaveBeenCalledTimes(1);
    expect(cost).toBeCloseTo(usd, 10);
  });

  it('costs the same whatever the transaction is', async () => {
    vi.mocked(fetchGasPrice).mockResolvedValue(20);
    vi.mocked(getEthPrice).mockResolvedValue(3000);

    const withTx = await CHAIN_REGISTRY.ethereum.estimateGasCostUsd({ to: '0xabc', gas: 21000n });
    const withoutTx = await CHAIN_REGISTRY.ethereum.estimateGasCostUsd(undefined);
    expect(withTx).toBe(withoutTx);
  });

  it('counts a gas price under 1 wei as free', async () => {
    vi.mocked(fetchGasPrice).mockResolvedValue(0.4e-9);
    vi.mocked(getEthPrice).mockResolvedValue(3000);
    await expect(CHAIN_REGISTRY.ethereum.estimateGasCostUsd({})).resolves.toBe(0);
  });

  it('rejects when the ETH price lookup fails', async () => {
    vi.mocked(fetchGasPrice).mockResolvedValue(20);
    vi.mocked(getEthPrice).mockRejectedValue(new Error('price feed down'));
    await expect(CHAIN_REGISTRY.arbitrum.estimateGasCostUsd({})).rejects.toThrow('price feed down');
  });
});

it('Solana costs a flat negligible fee, without asking RPC or price feeds', async () => {
  await expect(CHAIN_REGISTRY.solana.estimateGasCostUsd({ some: 'tx' })).resolves.toBe(0.001);
  expect(fetchGasPrice).not.toHaveBeenCalled();
  expect(getEthPrice).not.toHaveBeenCalled();
  expect(getPublicClient).not.toHaveBeenCalled();
});
