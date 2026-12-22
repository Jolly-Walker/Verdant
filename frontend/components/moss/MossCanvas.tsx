'use client';

import { animate, useReducedMotion } from 'framer-motion';
import { type RefObject, useEffect, useRef } from 'react';
import { canvasFor, type Lay, mixLay, pickTier, stepDown, type Tier } from './geometry';
import type { Survey } from './MossGround';
import type { MossScene } from './scene';

type Run = ReturnType<typeof animate>;

const SPRINGY = { type: 'spring', stiffness: 130, damping: 19, mass: 1 } as const;
/** How long the pointer rests before the moss it pressed starts to recover, in ms. */
const REST = 260;

interface MossCanvasProps {
  host: RefObject<HTMLElement>;
  surveyed: Survey;
  /** What is on screen now. `flat` while there is no moss to show. */
  drawn: Tier;
  onDraw: (tier: Tier) => void;
}

function deviceTier(): Tier {
  // Chromium only; elsewhere they are undefined and the tier leans on cores.
  const nav: Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } } = navigator;
  return pickTier({
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
    saveData: nav.connection?.saveData,
  });
}

/** Loads the moss after the page is up, keeps it in step with the survey, and gives up quietly. */
export function MossCanvas({ host, surveyed, drawn, onDraw }: MossCanvasProps) {
  const holder = useRef<HTMLDivElement>(null);
  const still = useReducedMotion() ?? false;
  const scene = useRef<MossScene | null>(null);
  /** The lay on screen, which trails the survey while it animates. */
  const shown = useRef<Lay>(surveyed.lay);
  const latest = useRef(surveyed);
  /** Reports an animation's frame times, so moss that cannot keep up is thinned. */
  const watch = useRef<(frames: number[]) => void>(() => {});

  // ---------- the scene's life ----------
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
      // A fresh canvas every time: one that has lost its context cannot start another.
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
      moss.resize(canvasFor(width, height, window.devicePixelRatio, tier));
      moss.plant(lay);
      moss.lay(lay);
      shown.current = lay;
      scene.current = moss;
      onDraw(tier);

      const inView = new IntersectionObserver(([entry]) => moss.show(entry.isIntersecting));
      inView.observe(box);
      const lost = (e: Event) => {
        e.preventDefault(); // without this it is never restored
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

    // The page is worth more than its moss, so let it settle first.
    const start = window.setTimeout(() => boot(deviceTier()), 60);
    return () => {
      gone = true;
      window.clearTimeout(start);
      drop();
    };
  }, [host, still, onDraw]);

  // ---------- keeping step with the page ----------
  useEffect(() => {
    const before = latest.current;
    latest.current = surveyed;
    const moss = scene.current;
    if (!moss || before === surveyed) return;
    const { width, height, lay } = surveyed;
    if (before.width !== width || before.height !== height) {
      const tier = drawn === 'flat' ? 'full' : drawn;
      moss.resize(canvasFor(width, height, window.devicePixelRatio, tier));
    }
    moss.plant(lay);
    // A window being resized should not make the ground wobble after it.
    if (still || before.width !== width) {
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

/** Moss gives under the pointer and stands up again once it moves on. Touch leaves it alone. */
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
    }, REST);
  };
  ground.addEventListener('pointermove', press);
  return () => {
    ground.removeEventListener('pointermove', press);
    window.clearTimeout(rest);
    recovery?.stop();
  };
}
