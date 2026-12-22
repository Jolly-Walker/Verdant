'use client';

import { useReactFlow } from '@xyflow/react';
import { useCallback } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { FIT_PADDING, MIN_FIT_ZOOM } from '@/lib/sequenceBuilder/canvas';

export const FIT_VIEW_OPTIONS = { padding: FIT_PADDING, minZoom: MIN_FIT_ZOOM, maxZoom: 1 };

/** Moves the viewport to the given nodes, without animation under reduced motion. */
export function useFitNodes() {
  const { fitView } = useReactFlow();
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  return useCallback(
    (ids: string[]) => {
      void fitView({
        ...FIT_VIEW_OPTIONS,
        nodes: ids.map((id) => ({ id })),
        duration: reduceMotion ? 0 : 200,
      });
    },
    [fitView, reduceMotion],
  );
}
