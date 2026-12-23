'use client';

import { type ReactNode, useState } from 'react';
import { AlertIcon } from '@/components/ui/AlertIcon';
import { Spinner } from '@/components/ui/Spinner';
import { TxLink } from '@/components/ui/TxLink';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { currentTransaction } from '@/lib/sequencer/engine';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { SequenceStep } from '@/types/sequencer';

interface SentTransactionProps {
  /** A step in `signing`. */
  step: SequenceStep;
  problem: string | null;
  /** Whether this tab is waiting for the wallet or the network right now. */
  isBusy: boolean;
  onResume: () => void;
  /** Without a hash: the wallet never sent it, so start the step again. */
  onRecover: (txHash?: string) => void;
}

/**
 * A step between the wallet prompt and its transaction being mined. After a
 * reload or a lost wallet answer it asks the user what happened, because signing
 * again could send the same funds twice.
 */
export function SentTransaction({
  step,
  problem,
  isBusy,
  onResume,
  onRecover,
}: SentTransactionProps) {
  const txHash = currentTransaction(step)?.txHash;
  const chain = getChainDisplayName(step.chain);
  const viewIt = txHash && (
    <TxLink chain={step.chain} txHash={txHash} className="btn btn-secondary">
      View transaction
    </TxLink>
  );

  if (isBusy) {
    return (
      <>
        <State
          mark={<Spinner />}
          title={txHash ? 'Waiting for the network' : 'Waiting for your wallet'}
        >
          {txHash
            ? `Your transaction is sent. It counts once ${chain} has confirmed it.`
            : 'Confirm the transaction there to go on.'}
        </State>
        {viewIt && <div className="mt-6">{viewIt}</div>}
      </>
    );
  }

  return (
    <>
      <State
        mark={<AlertIcon kind="warning" className="h-7 w-7" />}
        title={txHash ? 'Sent, but not settled yet' : 'Did your wallet send this?'}
      >
        {txHash
          ? 'Verdant will not send it again. Check again to see whether it went through.'
          : 'Verdant did not get your wallet’s answer. Close any request still open there, then look for this transaction in its activity.'}
      </State>
      {problem && (
        <div className="mt-5 max-w-[620px]">
          <WarningBanner message={problem} variant="error" />
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => (txHash ? onResume() : onRecover())}
          className="btn btn-primary"
        >
          {txHash ? 'Check again' : 'It is not there, start again'}
        </button>
        {viewIt}
      </div>
      <HashForm wasSped={!!txHash} onSubmit={onRecover} />
    </>
  );
}

function State({ mark, title, children }: { mark: ReactNode; title: string; children: ReactNode }) {
  return (
    <div role="status" className="mt-6 flex min-h-[3.5rem] items-start gap-3.5">
      <span className="grid h-7 w-7 shrink-0 place-items-center">{mark}</span>
      <div className="max-w-[36em] text-[17px] leading-snug">
        <p className="text-[19px] font-semibold">{title}</p>
        <p className="mt-1 text-lichen-soft">{children}</p>
      </div>
    </div>
  );
}

function HashForm({
  wasSped,
  onSubmit,
}: {
  /** A hash is known, so another one can only be its replacement. */
  wasSped: boolean;
  onSubmit: (txHash: string) => void;
}) {
  const [hash, setHash] = useState('');
  const isHash = /^0x[0-9a-fA-F]{64}$/.test(hash.trim());
  return (
    <form
      className="mt-7 max-w-[620px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (isHash) onSubmit(hash.trim());
      }}
    >
      <label htmlFor="sent-hash" className="field-label">
        {wasSped
          ? 'If you sped it up or cancelled it in your wallet, enter the new transaction hash'
          : 'If it is there, or you cancelled it, enter the transaction hash'}
      </label>
      <div className="mt-2 flex flex-wrap gap-3">
        <input
          id="sent-hash"
          value={hash}
          onChange={(e) => setHash(e.target.value)}
          placeholder="0x"
          autoComplete="off"
          spellCheck={false}
          className="field-input min-w-0 flex-1"
        />
        <button type="submit" disabled={!isHash} className="btn btn-secondary">
          Use this transaction
        </button>
      </div>
    </form>
  );
}
