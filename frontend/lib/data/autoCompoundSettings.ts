import 'server-only';
import { eq } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { autoCompoundSettings } from '@/lib/db/schema';

export interface AutoCompoundSetting {
  protocol: string;
  chain: string;
  asset: string;
  enabled: boolean;
  min_threshold_usd: number | null;
}

interface UpsertAutoCompoundSettingInput {
  address: string;
  protocol: string;
  chain: string;
  asset: string;
  enabled: boolean;
  minThresholdUsd?: number;
}

export async function getAutoCompoundSettings(
  walletAddress: string,
): Promise<AutoCompoundSetting[]> {
  const rows = await getDb()
    .select({
      protocol: autoCompoundSettings.protocol,
      chain: autoCompoundSettings.chain,
      asset: autoCompoundSettings.asset,
      enabled: autoCompoundSettings.enabled,
      minThresholdUsd: autoCompoundSettings.minThresholdUsd,
    })
    .from(autoCompoundSettings)
    .where(eq(autoCompoundSettings.walletAddress, walletAddress));

  return rows.map((r) => ({
    protocol: r.protocol,
    chain: r.chain,
    asset: r.asset,
    enabled: r.enabled ?? false,
    min_threshold_usd: r.minThresholdUsd != null ? Number(r.minThresholdUsd) : null,
  }));
}

export async function upsertAutoCompoundSetting(
  input: UpsertAutoCompoundSettingInput,
): Promise<void> {
  const threshold =
    input.minThresholdUsd !== undefined ? { minThresholdUsd: String(input.minThresholdUsd) } : {};

  await getDb()
    .insert(autoCompoundSettings)
    .values({
      walletAddress: input.address,
      protocol: input.protocol,
      chain: input.chain,
      asset: input.asset,
      enabled: input.enabled,
      ...threshold,
    })
    .onConflictDoUpdate({
      target: [
        autoCompoundSettings.walletAddress,
        autoCompoundSettings.protocol,
        autoCompoundSettings.chain,
        autoCompoundSettings.asset,
      ],
      set: { enabled: input.enabled, ...threshold },
    });
}
