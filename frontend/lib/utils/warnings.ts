import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import type { CostPreviewResult, Warning } from '@/types/quote';

const DAY_MS = 24 * 60 * 60 * 1000;

export function detectWarnings(
  result: Partial<CostPreviewResult>,
  amountUsd: number,
  pendleMaturityMs?: number,
): Warning[] {
  const { steps = [], breakEvenDays, netUpliftDecimal, targetUtilisationDecimal } = result;
  const warnings: Warning[] = [];
  const isOverHalfPercent = (costs: (number | undefined)[]) =>
    amountUsd > 0 && costs.reduce<number>((sum, usd) => sum + (usd || 0), 0) / amountUsd > 0.005;

  if (isOverHalfPercent(steps.map((s) => s.bridgeFeeUsd))) {
    warnings.push({
      type: 'high_bridge_fee',
      message: 'High bridge fee relative to transaction size',
    });
  }

  if (isOverHalfPercent(steps.map((s) => s.slippageUsd))) {
    warnings.push({
      type: 'high_slippage',
      message: 'Significant slippage expected — consider splitting into smaller transactions',
    });
  }

  if (breakEvenDays && breakEvenDays > 30 && breakEvenDays !== Infinity) {
    warnings.push({
      type: 'long_breakeven',
      message: 'Long break-even period — only worthwhile for long-term positions',
    });
  }

  if (pendleMaturityMs !== undefined) {
    const daysToMaturity = Math.ceil((pendleMaturityMs - Date.now()) / DAY_MS);
    if (daysToMaturity < 30 && daysToMaturity > 0) {
      warnings.push({
        type: 'pendle_maturity',
        message: `This Pendle position matures in ${daysToMaturity} days`,
      });
    }
  }

  if (amountUsd > 0 && amountUsd < DEFAULT_MIN_USD_THRESHOLD) {
    warnings.push({
      type: 'below_minimum',
      message: `Minimum transaction is $${DEFAULT_MIN_USD_THRESHOLD.toLocaleString()} to cover fees`,
    });
  }

  if (netUpliftDecimal && netUpliftDecimal < 0) {
    warnings.push({
      type: 'negative_uplift',
      message: 'Target APY is lower than current APY — you would earn less after moving',
    });
  }

  if (targetUtilisationDecimal && targetUtilisationDecimal > 0.9) {
    warnings.push({
      type: 'high_utilisation',
      message: 'High utilisation — APY may compress after your deposit',
    });
  }

  return warnings;
}
