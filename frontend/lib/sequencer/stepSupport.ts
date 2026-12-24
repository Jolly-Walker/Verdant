import { findListedVault } from '@/constants/vaults';
import { PROTOCOL_DISPLAY_MAP } from '@/lib/plugins/protocols/metadata';
import type { SequenceStep } from '@/types/sequencer';

export const UNLISTED_VAULT =
  "This vault is not on Verdant's list for this token and chain, so Verdant will not use it.";

/** Why a live step could never be built, so its plan is refused before anything is signed. */
export function unsupportedStepReason({ pluginId, buildParams }: SequenceStep): string | null {
  if ('fromChain' in buildParams) return null;
  const protocol = PROTOCOL_DISPLAY_MAP[pluginId];
  if (protocol?.unavailableReason) {
    return `${protocol.displayName} is not available. ${protocol.unavailableReason}`;
  }
  if (pluginId === 'morpho' && !buildParams.extraParams?.vaultAddress) {
    return 'Verdant does not know which Morpho vault to use. Choose a vault and try again.';
  }
  if (pluginId === 'erc4626') {
    const { chain, asset, extraParams } = buildParams;
    const vault = findListedVault(chain, extraParams?.vaultAddress);
    if (vault?.asset !== asset) return UNLISTED_VAULT;
  }
  return null;
}
