'use client';

import { useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { LoopModal } from '@/components/loop/LoopModal';
import { PositionsProvider } from '@/components/positions/PositionsProvider';
import { Workspace } from '@/components/positions/Workspace';
import { SequenceBuilderModal } from '@/components/sequenceBuilder/SequenceBuilderModal';
import { usePositions } from '@/hooks/usePositions';
import { useSequenceBuilderModal } from '@/hooks/useSequenceBuilderModal';
import { useWallet } from '@/hooks/useWallet';
import type { Position } from '@/types/position';

export default function Dashboard() {
  return (
    <PositionsProvider>
      <Suspense>
        <DashboardView />
      </Suspense>
    </PositionsProvider>
  );
}

interface Loan {
  debt: Position;
  collateral?: Position;
}

function DashboardView() {
  const { isConnected, isMounted } = useWallet();
  const router = useRouter();
  const { positions, isLoading, error, refetch, totals } = usePositions();
  const {
    isOpen: isBuilderOpen,
    builderPositionId,
    openBuilder,
    closeBuilder,
  } = useSequenceBuilderModal();
  const [loan, setLoan] = useState<Loan | null>(null);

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
        onOpenBuilder={openBuilder}
        onOpenLoop={(debt, collateral) => setLoan({ debt, collateral })}
      />

      <SequenceBuilderModal
        isOpen={isBuilderOpen}
        onClose={closeBuilder}
        initialPositionId={builderPositionId}
      />

      {loan && <LoopModal {...loan} positions={positions} onClose={() => setLoan(null)} />}
    </div>
  );
}
