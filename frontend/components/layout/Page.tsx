'use client';

import type { ReactNode } from 'react';
import type { Planting } from '@/components/moss/geometry';
import { MossGround } from '@/components/moss/MossGround';
import { Clearing } from '@/components/ui/Clearing';
import { AppHeader } from './AppHeader';
import { DemoNotice } from './DemoNotice';

interface PageProps {
  /** Shows "New sequence" in the header. */
  onSequence?: () => void;
  /** Where moss grows; see MossGround. The content always keeps it off. */
  edges?: Planting;
  /** Room for two columns instead of one. */
  wide?: boolean;
  children: ReactNode;
}

/** A page of content on the open floor, with moss at its foot. The dashboard lays itself out. */
export function Page({ onSequence, edges, wide = false, children }: PageProps) {
  return (
    <MossGround edges={edges} className="flex min-h-dvh flex-col">
      <AppHeader onSequence={onSequence} />
      <Clearing
        tone="fern"
        bleed="top"
        flush
        className={`mx-auto mb-[88px] w-full flex-1 px-5 pb-12 sm:px-10 ${wide ? 'max-w-[1260px]' : 'max-w-5xl'}`}
      >
        <main>{children}</main>
        <DemoNotice className="mt-14" />
      </Clearing>
    </MossGround>
  );
}
