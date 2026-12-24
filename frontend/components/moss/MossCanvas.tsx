'use client';

import { animate, useReducedMotion } from 'framer-motion';
import { type RefObject, useEffect, useRef } from 'react';
import { type Lay, mixLay, pickTier, stepDown, type Tier } from './geometry';
import type { Survey } from './MossGround';
import type { MossScene } from './scene';

type Run = ReturnType<typeof animate>;

const SPRINGY = { type: 'spring', stiffness: 130, damping: 19, mass: 1 } as const;
const RECOVERS_AFTER_MS = 260;
const PAGE_SETTLES_MS = 60;

interface MossCanvasProps {
  host: RefObject<HTMLElement>;
  surveyed: Survey;
  drawn: Tier;
  onDraw: (tier: Tier) => void;
}

function deviceTier(): Tier {
  // Only Chromium has these two.
  const nav: Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } } = navigator;
  return pickTier({
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
    saveData: nav.connection?.saveData,
  });
}

export function MossCanvas({ host, surveyed, drawn, onDraw }: MossCanvasProps) {
  const holder = useRef<HTMLDivElement>(null);
  const still = useReducedMotion() ?? false;
  const scene = useRef<MossScene | null>(null);
  const shown = useRef<Lay>(surveyed.lay);
  const latest = useRef(surveyed);
  const watch = useRef<(frames: number[]) => void>(() => {});

  useEffect(() => {
    const ground = host.current;
    const box = holder.current;
    if (!ground || !box) return;
    let gone = false;
    let drop = () => {};

    const boot = async (tier: Tier) => {
      if (tier === 'flat') return;
      const { MossScene } = await import('./scene');
      if (gone) return;
      // A canvas that has lost its WebGL context cannot start another.
      const canvas = document.createElement('canvas');
      box.append(canvas);
      let moss: MossScene;
      try {
        moss = new MossScene(canvas, tier);
      } catch {
        canvas.remove();
        return;
      }
      const { width, height, lay } = latest.current;
      moss.resize(width, height);
      moss.plant(lay);
      moss.lay(lay);
      shown.current = lay;
      scene.current = moss;
      onDraw(tier);

      const inView = new IntersectionObserver(([entry]) => moss.show(entry.isIntersecting));
      inView.observe(box);
      const lost = (e: Event) => {
        // Without this the browser never restores the context.
        e.preventDefault();
        onDraw('flat');
      };
      const restored = () => swap(tier);
      canvas.addEventListener('webglcontextlost', lost);
      canvas.addEventListener('webglcontextrestored', restored);
      watch.current = (frames) => {
        const next = stepDown(tier, frames);
        if (next) swap(next);
      };

      let growth: Run | null = null;
      if (still) moss.growTo(1);
      else {
        const frames = frameTimer();
        growth = animate(0, 1, {
          duration: 1.3,
          ease: [0.2, 0.7, 0.2, 1],
          onUpdate: (v) => {
            frames.tick();
            moss.growTo(v);
          },
          onComplete: () => watch.current(frames.times),
        });
      }
      const letGo = still ? () => {} : pressUnderPointer(ground, moss);

      drop = () => {
        drop = () => {};
        growth?.stop();
        letGo();
        inView.disconnect();
        canvas.removeEventListener('webglcontextlost', lost);
        canvas.removeEventListener('webglcontextrestored', restored);
        watch.current = () => {};
        scene.current = null;
        moss.dispose();
        canvas.remove();
        onDraw('flat');
      };
    };
    const swap = (tier: Tier) => {
      drop();
      boot(tier);
    };

    const start = window.setTimeout(() => boot(deviceTier()), PAGE_SETTLES_MS);
    return () => {
      gone = true;
      window.clearTimeout(start);
      drop();
    };
  }, [host, still, onDraw]);

  useEffect(() => {
    const before = latest.current;
    latest.current = surveyed;
    const moss = scene.current;
    if (!moss || drawn === 'flat' || before === surveyed) return;
    const { width, height, lay } = surveyed;
    const isWindowResizing = before.width !== width;
    if (isWindowResizing || before.height !== height) moss.resize(width, height);
    moss.plant(lay);
    if (still || isWindowResizing) {
      shown.current = lay;
      moss.lay(lay);
      return;
    }
    const from = shown.current;
    const frames = frameTimer();
    const run = animate(0, 1, {
      ...SPRINGY,
      onUpdate: (t) => {
        frames.tick();
        shown.current = mixLay(from, lay, t);
        scene.current?.lay(shown.current);
      },
      onComplete: () => {
        shown.current = lay;
        scene.current?.lay(lay);
        watch.current(frames.times);
      },
    });
    return () => run.stop();
  }, [surveyed, still, drawn]);

  return (
    <div
      ref={holder}
      className={`absolute inset-0 transition-opacity duration-300 ${drawn === 'flat' ? 'opacity-0' : ''}`}
    />
  );
}

function frameTimer() {
  const times: number[] = [];
  let last = 0;
  return {
    times,
    tick: () => {
      const now = performance.now();
      if (last) times.push(now - last);
      last = now;
    },
  };
}

function pressUnderPointer(ground: HTMLElement, moss: MossScene) {
  let strength = 0;
  let rest = 0;
  let recovery: Run | null = null;
  const press = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
    const at = ground.getBoundingClientRect();
    const x = e.clientX - at.left;
    const y = e.clientY - at.top;
    recovery?.stop();
    window.clearTimeout(rest);
    strength = Math.min(1, strength + 0.2);
    moss.touch(x, y, strength);
    rest = window.setTimeout(() => {
      recovery = animate(strength, 0, {
        duration: 1.6,
        ease: [0.3, 0, 0.3, 1],
        onUpdate: (v) => {
          strength = v;
          moss.touch(x, y, v);
        },
      });
    }, RECOVERS_AFTER_MS);
  };
  ground.addEventListener('pointermove', press);
  return () => {
    ground.removeEventListener('pointermove', press);
    window.clearTimeout(rest);
    recovery?.stop();
  };
}
