'use client';

import type React from 'react';
import { useId, useState } from 'react';
import { DEMO_BRIDGE_QUOTES } from '@/lib/sequenceBuilder/fixtures';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatUsd } from '@/lib/utils/formatting';
import { ALL_CHAINS, type BridgeId, type ChainId } from '@/types/shared';
import { Option, Options } from './Option';

interface BridgeCardProps {
  tokenIn: TokenState;
  selectedToChain?: ChainId;
  selectedBridgeId?: BridgeId;
  onSelect: (toChain: ChainId, bridgeId: BridgeId, feeUsd: number, tokenOut: TokenState) => void;
  /** The form no longer matches the committed step, until `onSelect` commits it again. */
  onEdit: () => void;
}

function describeDuration(seconds: number): string {
  return seconds < 60 ? `${seconds} seconds` : `${Math.round(seconds / 60)} minutes`;
}

export function BridgeCard({
  tokenIn,
  selectedToChain,
  selectedBridgeId,
  onSelect,
  onEdit,
}: BridgeCardProps) {
  // Exclude current chain and solana (EVM only for now per spec)
  const availableChains = ALL_CHAINS.filter((c) => c !== tokenIn.chain && c !== 'solana');

  const [toChain, setToChain] = useState<ChainId>(
    selectedToChain || (availableChains[0] as ChainId),
  );
  const [bridgeId, setBridgeId] = useState<BridgeId | null>(selectedBridgeId || null);
  const toChainSelectId = useId();

  const quotes = DEMO_BRIDGE_QUOTES[toChain] || [];

  const handleChainChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newChain = e.target.value as ChainId;
    setToChain(newChain);
    setBridgeId(null);
    onEdit();
  };

  const handleBridgeClick = (q: (typeof quotes)[number]) => {
    setBridgeId(q.bridgeId);

    const priceUsd = tokenIn.amountUsd / tokenIn.amount;
    const feeAmount = q.feeUsd / priceUsd;
    const outputAmount = Math.max(tokenIn.amount - feeAmount, 0);
    const outputAmountUsd = Math.max(tokenIn.amountUsd - q.feeUsd, 0);

    onSelect(toChain, q.bridgeId, q.feeUsd, {
      token: tokenIn.token,
      chain: toChain,
      amount: outputAmount,
      amountUsd: outputAmountUsd,
      positionType: 'wallet', // bridge funds exit in wallet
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

      {quotes.length > 0 ? (
        <Options label="Route">
          {quotes.map((q) => (
            <Option
              key={q.bridgeId}
              chosen={q.bridgeId === bridgeId}
              onChoose={() => handleBridgeClick(q)}
              name={q.label}
              detail="Sample quote"
              value={`${formatUsd(q.feeUsd)} fee`}
              valueDetail={`about ${describeDuration(q.timeSeconds)}`}
              owed
            />
          ))}
        </Options>
      ) : (
        <p className="text-lichen-soft">No bridge quotes available.</p>
      )}
    </div>
  );
}
