import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getNativeAssetPrice } from '@/lib/data/prices';
import { getSequencePlan, updateSequencePlanStep } from '@/lib/data/sequencePlans';
import { BRIDGE_REGISTRY } from '@/lib/plugins/bridges';
import { BuildRefusal } from '@/lib/plugins/errors';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import { SWAP_REGISTRY } from '@/lib/plugins/swaps';
import {
  applyStepUpdate,
  computePlanStatus,
  dependenciesConfirmed,
  isBridgeStep,
  serializeSequenceStep,
  withDeliveredAmount,
  withRemainingTransactions,
} from '@/lib/sequencer/engine';
import { enforceRateLimit } from '@/lib/server/rateLimit';
import { remainingTransactions } from '@/lib/server/remainingTransactions';
import { getPublicClient } from '@/lib/server/rpc';
import { simulateTransactions } from '@/lib/simulation/simulate';
import { getChainDisplayName, isValidAddress } from '@/lib/utils/chains';
import { detectWarnings } from '@/lib/utils/warnings';
import { parseJson } from '@/lib/validation/http';
import type { Warning } from '@/types/quote';
import type { BridgeRoute, SequenceStep } from '@/types/sequencer';
import {
  ALL_BRIDGES,
  type BridgeId,
  type BridgeQuote,
  type BridgeQuoteParams,
  type TxBuildParams,
  type UnsignedTx,
} from '@/types/shared';

const SimulateStepSchema = z.object({
  planId: z.uuid(),
  stepId: z.string(),
  walletAddress: z.string(),
  /** Bridge steps only: the route the user picked. The server quotes it again itself. */
  bridgeId: z.enum(ALL_BRIDGES).optional(),
});

function validateBuildParams(
  pluginId: string,
  buildParams: TxBuildParams | BridgeQuoteParams,
): string | null {
  // Spread into a plain record so the shared field checks work across the union.
  const p: Record<string, unknown> = { ...buildParams };
  // Protocol steps
  if (['aave', 'morpho', 'euler', 'erc4626'].includes(pluginId)) {
    if (!p.action) return 'Missing action in buildParams';
    if (!p.chain) return 'Missing chain in buildParams';
    if (!p.asset) return 'Missing asset in buildParams';
    if (!p.amount || p.amount === '0') return 'Missing or zero amount in buildParams';
    if (!p.userAddress) return 'Missing userAddress in buildParams';
  }
  // Bridge steps
  if (['across', 'layerzero', 'nearIntents', 'chainlink'].includes(pluginId)) {
    if (!p.fromChain) return 'Missing fromChain in buildParams';
    if (!p.toChain) return 'Missing toChain in buildParams';
    if (!p.token) return 'Missing token in buildParams';
    if (!p.amount || p.amount === '0') return 'Missing or zero amount in buildParams';
    if (!p.recipientAddress) return 'Missing recipientAddress in buildParams';
  }
  // Swap steps
  if (pluginId === '1inch') {
    if (!p.extraParams) return 'Missing extraParams for swap';
    const ep = p.extraParams as Record<string, unknown>;
    if (!ep.toToken) return 'Missing toToken in swap extraParams';
  }
  return null;
}

type Built = { txs: UnsignedTx[]; quote?: BridgeQuote } | { error: string };

/** Everything the step's plugin wants signed, approvals included, in order. */
async function buildTransactions(
  step: SequenceStep,
  pluginId: string,
  walletAddress: string,
): Promise<Built> {
  if ('fromChain' in step.buildParams) {
    const plugin = BRIDGE_REGISTRY[pluginId as BridgeId];
    if (!plugin) return { error: notRegistered(pluginId) };
    if (plugin.unavailableReason) {
      return { error: `${plugin.displayName} is not available. ${plugin.unavailableReason}` };
    }
    const { recipientAddress, toChain } = step.buildParams;
    if (!isValidAddress(recipientAddress, toChain)) {
      return { error: `The recipient is not a valid ${getChainDisplayName(toChain)} address.` };
    }
    // The next step spends these funds from the plan's own wallet.
    if (toChain !== 'solana' && recipientAddress.toLowerCase() !== walletAddress.toLowerCase()) {
      return { error: 'A bridge step must deliver to the wallet that owns this plan.' };
    }
    const quote = await plugin.getQuote(step.buildParams);
    if (!quote) return { error: `${plugin.displayName} did not return a quote. Please try again.` };
    return { txs: await plugin.buildBridgeTx(quote), quote };
  }

  const protocol = PROTOCOL_REGISTRY[pluginId as keyof typeof PROTOCOL_REGISTRY];
  if (protocol) {
    if (protocol.unavailableReason) {
      return { error: `${protocol.displayName} is not available. ${protocol.unavailableReason}` };
    }
    // Plans are posted by the browser, and this address is who a deposit belongs to.
    if (step.buildParams.userAddress.toLowerCase() !== walletAddress.toLowerCase()) {
      return { error: 'A step must act for the wallet that owns this plan.' };
    }
    const txs = await protocol.builder.buildTx(step.buildParams);
    if (!txs?.length) {
      return { error: 'Step has no transaction to simulate and failed to build one' };
    }
    if (pluginId === 'pendle' && txs.some((tx) => tx.data === '0x' && tx.value === 0n)) {
      return {
        error: 'Transaction builder returned stub data — this template is not ready for execution',
      };
    }
    return { txs };
  }
  if (SWAP_REGISTRY[pluginId]) {
    return {
      error: `Swap via '${pluginId}' is not yet available for on-chain execution. This feature is coming soon.`,
    };
  }
  return { error: notRegistered(pluginId) };
}

const notRegistered = (pluginId: string) =>
  `Plugin '${pluginId}' is not registered. This action type is not yet supported for on-chain execution.`;

function toRoute(quote: BridgeQuote): BridgeRoute {
  const raw = quote.rawQuote;
  const { depositAddress, orderId }: { depositAddress?: unknown; orderId?: unknown } =
    raw && typeof raw === 'object' ? raw : {};
  return {
    bridgeId: quote.bridgeId,
    feeUsd: quote.feeUsd,
    estimatedTimeSeconds: quote.estimatedTimeSeconds,
    expiresAt: quote.expiresAt.toISOString(),
    outputAmount: quote.minOutputAmount,
    depositAddress: typeof depositAddress === 'string' ? depositAddress : undefined,
    orderId: typeof orderId === 'string' ? orderId : undefined,
  };
}

export async function POST(req: Request) {
  // SPECS §19: 10 req/min per IP for step simulation.
  const limited = await enforceRateLimit(req, { bucket: 'simulate', limit: 10 });
  if (limited) return limited;

  const parsed = await parseJson(req, SimulateStepSchema);
  if (!parsed.ok) return parsed.response;

  const { planId, stepId, walletAddress, bridgeId } = parsed.data;

  try {
    const plan = await getSequencePlan(planId);
    if (!plan) {
      return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
    }

    // Auth check
    if (plan.walletAddress.toLowerCase() !== walletAddress.toLowerCase()) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const planned = plan.steps.find((s) => s.id === stepId);
    if (!planned) {
      return NextResponse.json({ error: 'Step not found' }, { status: 404 });
    }

    // Signing again could send the same funds twice, so what is under way must finish.
    if (['signing', 'bridging', 'confirmed'].includes(planned.status)) {
      return NextResponse.json(
        { error: 'This step has already been sent to your wallet. Finish it before simulating.' },
        { status: 409 },
      );
    }
    if (!dependenciesConfirmed(plan, planned)) {
      return NextResponse.json(
        { error: 'The steps before this one are not confirmed yet.' },
        { status: 409 },
      );
    }

    const buildParams = withDeliveredAmount(plan, planned);
    if (!buildParams) {
      return NextResponse.json(
        {
          error:
            'Verdant does not know how much arrived from the bridge, so it cannot size this step. Start a new sequence for the steps that are left.',
        },
        { status: 400 },
      );
    }
    const step = { ...planned, buildParams };

    const isBridge = isBridgeStep(step);
    const pluginId = (isBridge && bridgeId) || step.pluginId;
    const paramsError = validateBuildParams(pluginId, step.buildParams);
    if (paramsError) {
      return NextResponse.json(
        { error: `Invalid step configuration: ${paramsError}` },
        { status: 400 },
      );
    }

    // Built afresh every time: quotes expire, and so does calldata that holds a rate.
    const built = await buildTransactions(step, pluginId, plan.walletAddress);
    if ('error' in built) return NextResponse.json({ error: built.error }, { status: 400 });

    const { quote } = built;
    const remaining = await remainingTransactions(step, built.txs, plan.walletAddress);

    const simResult = await simulateTransactions({
      chain: step.chain,
      from: plan.walletAddress,
      transactions: remaining,
    });

    // Detect warnings
    const amountUsd =
      'amountUsd' in step.buildParams ? (step.buildParams as { amountUsd: number }).amountUsd : 0;
    const warnings: Warning[] = quote
      ? detectWarnings(
          {
            steps: [
              {
                stepLabel: step.label,
                chain: step.chain,
                gasCostUsd: 0,
                bridgeFeeUsd: quote.feeUsd,
                slippageUsd: amountUsd * (quote.slippagePercent / 100),
              },
            ],
          },
          amountUsd,
        )
      : detectWarnings({}, amountUsd);

    let gasCostUsd = 0;
    if (simResult.success && simResult.gasEstimate && step.chain !== 'solana') {
      try {
        const client = getPublicClient(step.chain);

        // Timeout for price fetch
        const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => {
          return Promise.race([
            promise,
            new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Timeout')), ms)),
          ]);
        };

        const [gasPrice, nativePrice] = await Promise.all([
          client.getGasPrice(),
          withTimeout(getNativeAssetPrice(step.chain), 5000),
        ]);

        const costNative = simResult.gasEstimate * gasPrice;
        // For EVM chains, native asset has 18 decimals
        gasCostUsd = (Number(costNative) * nativePrice) / 1e18;
      } catch (e) {
        console.error('Failed to calculate gas cost in USD:', e);
      }
    }

    const newStatus: 'ready' | 'failed' = simResult.success ? 'ready' : 'failed';

    const updateData = {
      status: newStatus,
      buildParams,
      transactions: withRemainingTransactions(step, remaining),
      route: quote && toRoute(quote),
      simulation: {
        success: simResult.success,
        revertReason: simResult.revertReason,
        revertData: simResult.revertData,
        gasEstimate: simResult.gasEstimate,
        gasCostUsd: gasCostUsd,
        simulatedAt: simResult.simulatedAt || new Date(),
        stateChanges: simResult.stateChanges,
        warnings: warnings.length > 0 ? warnings : undefined,
      },
    };

    const updatedPlan = applyStepUpdate(plan, stepId, updateData);
    const newPlanStatus = computePlanStatus(updatedPlan);

    const success = await updateSequencePlanStep(planId, stepId, updatedPlan.steps, newPlanStatus);

    if (!success) {
      return NextResponse.json(
        { error: 'Failed to save simulation result to database' },
        { status: 500 },
      );
    }

    const returnStep = updatedPlan.steps.find((s) => s.id === stepId);

    if (!returnStep) {
      return NextResponse.json({ error: 'Updated step not found' }, { status: 500 });
    }

    return NextResponse.json({
      simulation: {
        ...updateData.simulation,
        gasEstimate: updateData.simulation.gasEstimate
          ? updateData.simulation.gasEstimate.toString()
          : undefined,
      },
      updatedStep: serializeSequenceStep(returnStep),
    });
  } catch (error) {
    if (error instanceof BuildRefusal) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('Error in /api/sequencer/simulate:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
