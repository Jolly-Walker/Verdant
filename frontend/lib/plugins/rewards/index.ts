import { PROTOCOL_REGISTRY } from '../protocols';
import type { RewardSource } from '../types/protocol-plugin';
import { merklRewards } from './merkl';

/** Merkl pays for many protocols in one claim, so it stands beside them, not under each. */
export const REWARD_SOURCES: Record<string, RewardSource> = {
  ...PROTOCOL_REGISTRY,
  merkl: merklRewards,
};
