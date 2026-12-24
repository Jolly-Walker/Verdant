'use client';

import {
  type HTMLAttributes,
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Lay, Planting, Tier } from './geometry';
import { GroundContext, type Place, type PlaceOnGround, survey } from './ground';
import { MossCanvas } from './MossCanvas';

export interface Survey {
  width: number;
  height: number;
  lay: Lay;
}

const EDGES: Planting = { bottom: 56, 'bottom right': 260 };

interface MossGroundProps extends Omit<HTMLAttributes<HTMLDivElement>, 'style'> {
  edges?: Planting;
}

export function MossGround({ edges = EDGES, className = '', children, ...rest }: MossGroundProps) {
  const host = useRef<HTMLDivElement>(null);
  const { place, surveyed } = useSurvey(host, edges);
  const [drawn, setDrawn] = useState<Tier>('flat');

  return (
    <div
      ref={host}
      data-moss={drawn}
      className={`relative isolate flow-root overflow-clip bg-floor-fern ${className}`}
      {...rest}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        {surveyed && <FlatGround {...surveyed} />}
        {surveyed && <MossCanvas host={host} surveyed={surveyed} drawn={drawn} onDraw={setDrawn} />}
      </div>
      <GroundContext.Provider value={place}>{children}</GroundContext.Provider>
    </div>
  );
}

export function MossPath({ from, to }: { from: string; to: string }) {
  const place = useContext(GroundContext);
  useLayoutEffect(() => place?.({ kind: 'path', from, to }), [place, from, to]);
  return null;
}

function useSurvey(host: RefObject<HTMLElement>, edges: Planting) {
  const edgesKey = JSON.stringify(edges);
  const places = useRef(new Set<Place>());
  const observer = useRef<ResizeObserver | null>(null);
  const queued = useRef(0);
  const [surveyed, setSurveyed] = useState<Survey | null>(null);

  const look = useCallback(() => {
    const el = host.current;
    if (!el) return;
    const next = {
      width: el.offsetWidth,
      height: el.offsetHeight,
      lay: survey(el, places.current, JSON.parse(edgesKey)),
    };
    setSurveyed((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
  }, [host, edgesKey]);

  const lookSoon = useCallback(() => {
    cancelAnimationFrame(queued.current);
    queued.current = requestAnimationFrame(look);
  }, [look]);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    look();
    const sizes = new ResizeObserver(lookSoon);
    observer.current = sizes;
    sizes.observe(el);
    for (const p of places.current) if (p.kind !== 'path') sizes.observe(p.el);
    const content = new MutationObserver(lookSoon);
    content.observe(el, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(queued.current);
      sizes.disconnect();
      content.disconnect();
      observer.current = null;
    };
  }, [host, look, lookSoon]);

  const place = useCallback<PlaceOnGround>(
    (item) => {
      places.current.add(item);
      if (item.kind !== 'path') observer.current?.observe(item.el);
      lookSoon();
      return () => {
        places.current.delete(item);
        if (item.kind !== 'path') observer.current?.unobserve(item.el);
        lookSoon();
      };
    },
    [lookSoon],
  );

  return useMemo(() => ({ place, surveyed }), [place, surveyed]);
}

function FlatGround({ lay }: Survey) {
  const byTone = [...lay.clearings].sort((a, b) => Number(a.wet) - Number(b.wet));
  return (
    <svg aria-hidden="true" className="absolute inset-0 h-full w-full">
      {lay.plants.map(({ key, box: [x, y, width, height], radius }) => (
        <rect key={key} {...{ x, y, width, height }} rx={radius} className="fill-moss-shade" />
      ))}
      {byTone.map(({ key, box: [x, y, width, height], radius, wet }) => (
        <rect
          key={key}
          {...{ x, y, width, height }}
          rx={radius}
          className={wet ? 'fill-floor-wet' : 'fill-floor-fern'}
        />
      ))}
      {lay.clearings.map(({ key, dome: [x, y, radius] }) => (
        <circle key={key} cx={x} cy={y} r={radius} className="fill-moss-shade" />
      ))}
      {lay.trails.map(({ key, a, b, half, tread: [x, y, width, height] }) => (
        <g key={key}>
          <line
            x1={a[0]}
            y1={a[1]}
            x2={b[0]}
            y2={b[1]}
            strokeWidth={half * 2}
            strokeLinecap="butt"
            className="stroke-floor-wet"
          />
          <rect {...{ x, y, width, height }} rx={16} className="fill-floor-wet" />
        </g>
      ))}
    </svg>
  );
}
