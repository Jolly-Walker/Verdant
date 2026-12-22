import type { UseBridgesReturn } from '@/hooks/useBridges';
import { demoBridgeRoutes } from '@/lib/demo/cost';
import { delay, demoTxHash } from '@/lib/demo/simulate';
import { DEMO_WALLET_ADDRESS } from '@/lib/demo/wallet';

/**
 * Demo version of useBridges: sample quotes and a simulated transfer. Nothing
 * here can reach a wallet or a bridge.
 */
const DEMO_BRIDGES: UseBridgesReturn = {
  getQuotes: async ({ toChain, amount, slippagePercent, plannedBridgeId = '', plannedFeeUsd }) => {
    await delay(700);
    return demoBridgeRoutes(toChain, plannedBridgeId, plannedFeeUsd).map(
      ({ bridgeId, feeUsd, timeSeconds }) => ({
        bridgeId,
        feeUsd,
        estimatedTimeSeconds: timeSeconds,
        expectedOutputAmount: amount,
        slippagePercent,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        rawQuote: null,
      }),
    );
  },
  buildTransaction: async (bridgeId) => ({
    chainId: 'demo',
    to: DEMO_WALLET_ADDRESS,
    data: '0x',
    value: '0',
    description: `Simulated ${bridgeId} transfer`,
  }),
  sendTransaction: async () => {
    await delay(800);
    return demoTxHash('bridge');
  },
  pollStatus: async () => ({ status: 'complete' }),
};

export function useDemoBridges(): UseBridgesReturn {
  return DEMO_BRIDGES;
}
