import type { BridgeId } from '@/types/shared';

export const BRIDGE_DISPLAY_MAP: Record<BridgeId, { displayName: string; description: string }> = {
  across: {
    displayName: 'Across',
    description: 'Fast, optimistic bridge with low fees.',
  },
  nearIntents: {
    displayName: 'NEAR Intents',
    description: 'Intent-based bridging for cross-ecosystem routes.',
  },
  layerzero: {
    displayName: 'LayerZero',
    description: 'Omnichain messaging using Circle CCTP.',
  },
  chainlink: {
    displayName: 'Chainlink CCIP',
    description: 'Secure, reliable cross-chain protocol.',
  },
};
