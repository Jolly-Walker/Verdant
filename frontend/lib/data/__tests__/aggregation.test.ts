import { describe, expect, it, vi } from 'vitest';

// Mock server-only before other imports
vi.mock('server-only', () => ({}));

import type { Position } from '@/types/position';
import { deduplicatePositions } from '../aggregation';

describe('deduplicatePositions', () => {
  it('removes duplicate positions based on protocol, chain, asset, and type', () => {
    const positions: Partial<Position>[] = [
      {
        id: '1',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        assetAddress: '0x123',
        positionType: 'supply',
        metadata: {},
      },
      {
        id: '2',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        assetAddress: '0x123',
        positionType: 'supply',
        metadata: { enriched: true },
      },
    ];

    const result = deduplicatePositions(positions as Position[]);
    expect(result.length).toBe(1);
    expect(result[0].metadata.enriched).toBe(true);
  });

  it('keeps positions on different chains', () => {
    const positions: Partial<Position>[] = [
      {
        id: '1',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        assetAddress: '0x123',
        positionType: 'supply',
      },
      {
        id: '2',
        protocol: 'aave',
        chain: 'arbitrum',
        asset: 'USDC',
        assetAddress: '0x456',
        positionType: 'supply',
      },
    ];

    const result = deduplicatePositions(positions as Position[]);
    expect(result.length).toBe(2);
  });

  it('keeps positions of different types', () => {
    const positions: Partial<Position>[] = [
      {
        id: '1',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        assetAddress: '0x123',
        positionType: 'supply',
      },
      {
        id: '2',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        assetAddress: '0x123',
        positionType: 'borrow',
      },
    ];

    const result = deduplicatePositions(positions as Position[]);
    expect(result.length).toBe(2);
  });

  describe('vaults', () => {
    const inVault = (over: Partial<Position>) =>
      ({
        protocol: 'erc4626',
        chain: 'ethereum',
        asset: 'USDC',
        assetAddress: '0x123',
        positionType: 'supply',
        metadata: {},
        ...over,
      }) as Position;

    it('keeps two vaults that hold the same token', () => {
      const result = deduplicatePositions([
        inVault({ id: '1', metadata: { vaultAddress: '0xA' } }),
        inVault({ id: '2', metadata: { vaultAddress: '0xB' } }),
        inVault({ id: '3', metadata: { vaultAddress: '0xb' } }),
      ]);
      expect(result.map((p) => p.id)).toEqual(['1', '2']);
    });

    it('drops a report that does not say which vault, once the vaults are known', () => {
      const unnamed = inVault({ id: 'zerion', protocol: 'morpho', assetAddress: '0xabc' });
      const named = inVault({
        id: '1',
        protocol: 'morpho',
        assetAddress: '0xABC',
        metadata: { vaultAddress: '0xA' },
      });
      expect(deduplicatePositions([unnamed, named]).map((p) => p.id)).toEqual(['1']);
      expect(deduplicatePositions([unnamed]).map((p) => p.id)).toEqual(['zerion']);
    });

    it('does not count the vault shares in the wallet a second time', () => {
      const shares = { positionType: 'wallet', protocol: 'wallet', asset: 'fUSDC' } as const;
      const result = deduplicatePositions([
        inVault({ id: 'shares', ...shares, assetAddress: '0xa' }),
        inVault({ id: 'other chain', ...shares, assetAddress: '0xa', chain: 'base' }),
        inVault({ id: '1', metadata: { vaultAddress: '0xA' } }),
      ]);
      expect(result.map((p) => p.id)).toEqual(['other chain', '1']);
    });
  });
});
