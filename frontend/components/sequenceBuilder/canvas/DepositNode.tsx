'use client';

import type { Node, NodeProps } from '@xyflow/react';
import { TokenIcon } from '@/components/positions/TokenIcon';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import { AddPort, type CanvasNodeData, CardFocusButton, cardFrame, NodeHandles } from './StepNode';

type DepositFlowNode = Node<CanvasNodeData, 'deposit'>;

/**
 * Root card — the source of funds, styled after a "Simulate deposit" card:
 * amount + token chip + "≈ $ USD". Never removable.
 */
export function DepositNode({ data }: NodeProps<DepositFlowNode>) {
  if (data.step.kind !== 'source') return null;
  const out = data.step.tokenOut;
  const filled = Boolean(out.token) && out.amount > 0;

  return (
    <div {...cardFrame(data.selected)}>
      <CardFocusButton
        label="Configure source of funds"
        selected={data.selected}
        onClick={() => data.onFocus(data.index)}
      />

      <div className="pointer-events-none relative flex flex-col gap-3">
        <div className="text-sm text-lichen-soft">Source</div>

        <div className="flex items-center justify-between gap-3">
          <div
            className={`font-display font-black tabular-nums min-w-0 truncate text-3xl ${
              filled ? 'text-lichen' : 'text-lichen-soft'
            }`}
          >
            {filled ? formatToken(out.amount) : '0'}
          </div>
          {out.token && (
            <div className="flex shrink-0 items-center gap-1.5 rounded-full border border-floor-step bg-floor-bank/40 py-1 pr-3 pl-1">
              <TokenIcon symbol={out.token} className="h-5 w-5" />
              <span className="text-sm font-semibold text-lichen">{out.token}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 text-sm tabular-nums text-lichen-soft">
          {filled ? (
            <>
              <span>≈ {formatUsd(out.amountUsd)} USD</span>
              <span className="truncate">{getChainDisplayName(out.chain)}</span>
            </>
          ) : (
            <span className="italic text-lichen-soft">
              {out.token ? 'Enter an amount' : 'Pick a position to fund the sequence'}
            </span>
          )}
        </div>
      </div>

      {data.showAddPort && <AddPort onClick={data.onFocusPalette} />}
      <NodeHandles />
    </div>
  );
}
