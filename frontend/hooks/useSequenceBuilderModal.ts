'use client';

import { useCallback, useState } from 'react';

export function useSequenceBuilderModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [builderPositionId, setBuilderPositionId] = useState<string | undefined>(undefined);

  const openBuilder = useCallback((positionId?: string) => {
    setBuilderPositionId(positionId);
    setIsOpen(true);
  }, []);

  const closeBuilder = useCallback(() => {
    setIsOpen(false);
    setBuilderPositionId(undefined);
  }, []);

  return {
    isOpen,
    builderPositionId,
    openBuilder,
    closeBuilder,
  };
}
