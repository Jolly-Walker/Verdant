import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { arbitrum, base, mainnet } from 'viem/chains';

const projectId =
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || 'ca7226feaf9c3e98f09d8aa052bd2b93';

const survivesFastRefresh: typeof globalThis & {
  wagmiConfig?: ReturnType<typeof getDefaultConfig>;
} = globalThis;

export const wagmiConfig =
  survivesFastRefresh.wagmiConfig ||
  getDefaultConfig({
    appName: 'Verdant',
    projectId,
    chains: [mainnet, arbitrum, base],
    ssr: true,
  });

if (process.env.NODE_ENV !== 'production') survivesFastRefresh.wagmiConfig = wagmiConfig;
