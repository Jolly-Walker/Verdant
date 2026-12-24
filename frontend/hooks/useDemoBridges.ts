import type { UseBridgesReturn } from '@/hooks/useBridges';
import { demoBridgeRoutes } from '@/lib/demo/cost';
import { delay } from '@/lib/demo/simulate';

/**
 * Demo version of useBridges: sample quotes, delivered at the first check.
 * Nothing here can reach a wallet or a bridge.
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
  pollStatus: async () => ({ status: 'complete' }),
};

export function useDemoBridges(): UseBridgesReturn {
  return DEMO_BRIDGES;
}
