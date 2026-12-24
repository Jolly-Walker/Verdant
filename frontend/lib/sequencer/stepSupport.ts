import { PROTOCOL_DISPLAY_MAP } from '@/lib/plugins/protocols/metadata';
import type { SequenceStep } from '@/types/sequencer';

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
  return null;
}
