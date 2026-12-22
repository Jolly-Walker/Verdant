'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { LoopModal } from '@/components/loop/LoopModal';
import { PositionsProvider } from '@/components/positions/PositionsProvider';
import { Workspace } from '@/components/positions/Workspace';
import { SequenceModal } from '@/components/sequence/SequenceModal';
import { SequenceBuilderModal } from '@/components/sequenceBuilder/SequenceBuilderModal';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useLoopModal } from '@/hooks/useLoopModal';
import { usePositions } from '@/hooks/usePositions';
import { useSequenceBuilderModal } from '@/hooks/useSequenceBuilderModal';
import { useSequenceModal } from '@/hooks/useSequenceModal';
import { useWallet } from '@/hooks/useWallet';

/**
 * Owns the single `/api/positions` fetch for the whole dashboard subtree.
 * Every `usePositions()` consumer below — the page body, each PositionCard, and
 * SequenceBuilderModal — reads that one result instead of fetching its own.
 */
export default function Dashboard() {
  return (
    <PositionsProvider>
      <DashboardView />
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
      {error && <WarningBanner message={error} />}
      <Workspace
        positions={positions}
        totals={totals}
        isRefreshing={isLoading}
        onRefresh={refetch}
        onOpenBuilder={(positionId) => openBuilder(positionId ? { positionId } : undefined)}
        onOpenLoop={openLoop}
        notice={
          process.env.NEXT_PUBLIC_DEMO_MODE === 'true' &&
          'Demo mode. Positions and transactions are simulated. No wallet connected, no real funds.'
        }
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
