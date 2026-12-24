'use client';

import type React from 'react';
import { useId, useState } from 'react';
import { DEMO_BRIDGE_QUOTES } from '@/lib/sequenceBuilder/fixtures';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatDuration, formatUsd } from '@/lib/utils/formatting';
import { ALL_CHAINS, type BridgeId, type ChainId } from '@/types/shared';
import { Option, Options } from './Option';

interface BridgeCardProps {
  tokenIn: TokenState;
  selectedToChain?: ChainId;
  selectedBridgeId?: BridgeId;
  onSelect: (bridgeId: BridgeId, feeUsd: number, tokenOut: TokenState) => void;
  onEdit: () => void;
}

export function BridgeCard({
  tokenIn,
  selectedToChain,
  selectedBridgeId,
  onSelect,
  onEdit,
}: BridgeCardProps) {
  const availableChains = ALL_CHAINS.filter((c) => c !== tokenIn.chain && c in DEMO_BRIDGE_QUOTES);
  const [toChain, setToChain] = useState<ChainId>(selectedToChain ?? availableChains[0]);
  const toChainSelectId = useId();
  const quotes = DEMO_BRIDGE_QUOTES[toChain];

  const handleChainChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setToChain(availableChains[e.target.selectedIndex]);
    onEdit();
  };

  const handleBridgeClick = (q: (typeof quotes)[number]) => {
    const priceUsd = tokenIn.amountUsd / tokenIn.amount;
    const feeAmount = q.feeUsd / priceUsd;
    const outputAmount = Math.max(tokenIn.amount - feeAmount, 0);
    const outputAmountUsd = Math.max(tokenIn.amountUsd - q.feeUsd, 0);

    onSelect(q.bridgeId, q.feeUsd, {
      token: tokenIn.token,
      chain: toChain,
      amount: outputAmount,
      amountUsd: outputAmountUsd,
      positionType: 'wallet',
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor={toChainSelectId} className="field-label">
          To Chain
        </label>
        <select
          id={toChainSelectId}
          value={toChain}
          onChange={handleChainChange}
          className="field-input"
        >
          {availableChains.map((c) => (
            <option key={c} value={c}>
              {getChainDisplayName(c)}
            </option>
          ))}
        </select>
      </div>

      <Options label="Route">
        {quotes.map((q) => (
          <Option
            key={q.bridgeId}
            chosen={q.bridgeId === selectedBridgeId}
            onChoose={() => handleBridgeClick(q)}
            name={q.label}
            detail="Sample quote"
            value={`${formatUsd(q.feeUsd)} fee`}
            valueDetail={formatDuration(q.timeSeconds)}
            owed
          />
        ))}
      </Options>
    </div>
  );
}
