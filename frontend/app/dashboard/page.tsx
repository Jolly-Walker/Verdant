'use client';

import { useRouter } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { LoopModal } from '@/components/loop/LoopModal';
import { PositionsProvider } from '@/components/positions/PositionsProvider';
import { Workspace } from '@/components/positions/Workspace';
import { SequenceModal } from '@/components/sequence/SequenceModal';
import { SequenceBuilderModal } from '@/components/sequenceBuilder/SequenceBuilderModal';
import { useLoopModal } from '@/hooks/useLoopModal';
import { usePositions } from '@/hooks/usePositions';
import { useSequenceBuilderModal } from '@/hooks/useSequenceBuilderModal';
import { useSequenceModal } from '@/hooks/useSequenceModal';
import { useWallet } from '@/hooks/useWallet';

/**
 * Owns the single `/api/positions` fetch for the whole dashboard subtree.
 * Every `usePositions()` consumer below — the page body and SequenceBuilderModal —
 * reads that one result instead of fetching its own.
 */
export default function Dashboard() {
  return (
    <PositionsProvider>
      {/* Workspace reads the URL, which a prerendered page does not have yet. */}
      <Suspense>
        <DashboardView />
      </Suspense>
    </PositionsProvider>
  );
}

function DashboardView() {
  const { isConnected, isMounted } = useWallet();
  const router = useRouter();
  const { positions, isLoading, error, refetch, totals } = usePositions();
  const { isOpen, options, closeModal } = useSequenceModal();
  const {
    isOpen: isBuilderOpen,
    builderPositionId,
    openBuilder,
    closeBuilder,
  } = useSequenceBuilderModal();
  const { isOpen: isLoopOpen, loopPosition, loopCollateral, openLoop, closeLoop } = useLoopModal();

  useEffect(() => {
    if (isMounted && !isConnected) {
      router.push('/');
    }
  }, [isConnected, isMounted, router]);

  if (!isMounted || !isConnected) {
    return null;
  }

  return (
    <div className="min-h-screen">
      <Workspace
        positions={positions}
        totals={totals}
        isRefreshing={isLoading}
        error={error}
        onRefresh={refetch}
        onOpenBuilder={(positionId) => openBuilder(positionId ? { positionId } : undefined)}
        onOpenLoop={openLoop}
      />

      <SequenceModal
        isOpen={isOpen}
        onClose={closeModal}
        initialTemplate={options.template}
        initialParams={options.params}
      />

      <SequenceBuilderModal
        isOpen={isBuilderOpen}
        onClose={closeBuilder}
        initialPositionId={builderPositionId}
      />

      {loopPosition && (
        <LoopModal
          isOpen={isLoopOpen}
          onClose={closeLoop}
          position={loopPosition}
          collateralPosition={loopCollateral}
        />
      )}
    </div>
  );
}
