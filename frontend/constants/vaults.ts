import type { ChainId } from '@/types/shared';

export interface ListedVault {
  chain: ChainId;
  address: string;
  /** What people call it, shown on screen in place of a protocol name. */
  name: string;
  /** The token it takes. The size check counts in dollars, so the list holds dollar tokens only. */
  asset: 'USDC';
  /** Its pool in DefiLlama's feed, where the rate comes from. */
  poolId: string;
  /**
   * Large depositors, whose withdrawals are simulated to show that the vault pays
   * out. If they have all left, the vault is not offered until new ones are added.
   */
  holders: string[];
  /**
   * No new deposits. Set this instead of removing a vault, because people with money
   * in it could then neither see it nor withdraw it here.
   */
  closed?: boolean;
}

/**
 * The ERC-4626 vaults Verdant can deposit into, each checked by hand before it was
 * added. Anyone can deploy a vault, so nothing outside this list is ever used. A
 * listed vault is still offered only while it passes `lib/server/vaultChecks.ts`.
 */
export const LISTED_VAULTS: ListedVault[] = [
  {
    chain: 'ethereum',
    address: '0x9Fb7b4477576Fe5B32be4C1843aFB1e55F251B33',
    name: 'Fluid USDC',
    asset: 'USDC',
    poolId: '4438dabc-7f0c-430b-8136-2722711ae663',
    holders: [
      '0x273DA948ACa9261043fbdb2a857BC255ECC29012',
      '0xcD40532686B94aBc88b06B9705AAcBc14c8364D6',
      '0x9f6feD26339789725b0751F57aEAc23367CeEE57',
      '0xDA3f2A3d3ACA6F14E49F80bAF5D3e3ed24Eb95ac',
      '0x669064E61fF0dD2972696Dc5D97BE8f6E96fCE66',
    ],
  },
  {
    chain: 'base',
    address: '0xf42f5795D9ac7e9D757dB633D693cD548Cfd9169',
    name: 'Fluid USDC',
    asset: 'USDC',
    poolId: '7372edda-f07f-4598-83e5-4edec48c4039',
    holders: [
      '0x8eC49bAC8B69faE126B491305752534e601c8d62',
      '0xDFa58f1FD17801e3219F3bcB9dcfb5B8065B50D7',
      '0x29c21d177b3Ea932B08AfafD7D3cAa7EA1EB5a8c',
    ],
  },
  {
    chain: 'ethereum',
    address: '0x28B3a8fb53B741A8Fd78c0fb9A6B2393d896a43d',
    name: 'Spark Savings USDC',
    asset: 'USDC',
    poolId: 'c5c74dd1-995c-4445-9d84-3e710bad7d52',
    holders: [
      '0xCFb9D82C426335C458ED78625B29B013c632FF2C',
      '0xfBE0736eBF5668A604D73BA93a5DdBEe9c10b0e5',
      '0x33DB8BB4d33fEd988ce7A3D2022e59A6143c57Cc',
      '0xf67aB0B0BF9f53F9c10C718756cE406081Eb1A0a',
      '0xA3eD1eD0943e102108D514e3AE0C26c5a36B2B7b',
    ],
  },
  {
    chain: 'ethereum',
    address: '0xBe53A109B494E5c9f97b9Cd39Fe969BE68BF6204',
    name: 'Yearn USDC-1',
    asset: 'USDC',
    poolId: '7d89af7a-24c9-4292-aa38-7c71b05fbd6d',
    holders: [
      '0x952B31960C97E76362Ac340D07D183aDa15e3d6E',
      '0xd31911a33a5577Be233Dc096F6F5a7e496fF5934',
      '0xA139250BCb3880A97C75fd4287D5bf2a6CAf98A3',
      '0x3602642D28fA686ff74d4C85aF5B6fBe8722CCD8',
      '0x95547eDe56cF74B73dd78a37f547127dffDA6113',
    ],
  },
];

export function findListedVault(chain: ChainId, address: unknown): ListedVault | undefined {
  if (typeof address !== 'string') return undefined;
  return LISTED_VAULTS.find(
    (v) => v.chain === chain && v.address.toLowerCase() === address.toLowerCase(),
  );
}
