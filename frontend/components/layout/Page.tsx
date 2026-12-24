'use client';

import type { ReactNode } from 'react';
import type { Planting } from '@/components/moss/geometry';
import { MossGround } from '@/components/moss/MossGround';
import { Clearing } from '@/components/ui/Clearing';
import { AppHeader } from './AppHeader';
import { DemoNotice } from './DemoNotice';

interface PageProps {
  onSequence?: () => void;
  edges?: Planting;
  wide?: boolean;
  children: ReactNode;
}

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
