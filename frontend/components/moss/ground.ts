import { createContext } from 'react';
import {
  type Box,
  bankPlants,
  clearingFrom,
  edgePlants,
  type Lay,
  type Planting,
  type Side,
  trailBetween,
} from './geometry';

export type Place =
  | {
      kind: 'clearing';
      key: string;
      el: HTMLElement;
      wet: boolean;
      bleed: ReadonlySet<Side>;
      bank: Planting;
      radius: number;
    }
  | { kind: 'path'; from: string; to: string };

type TakeAway = () => void;
export type PlaceOnGround = (place: Place) => TakeAway;

export const NO_GROUND = null;
export const GroundContext = createContext<PlaceOnGround | null>(NO_GROUND);

function boxWithin(el: HTMLElement, host: HTMLElement): Box | null {
  let x = 0;
  let y = 0;
  let at: HTMLElement | null = el;
  while (at && at !== host) {
    x += at.offsetLeft;
    y += at.offsetTop;
    const parent: Element | null = at.offsetParent;
    at = parent instanceof HTMLElement ? parent : null;
  }
  const isAttached = at === host;
  // Inside a closed <details>, offsetParent and the size still read as if it were open.
  const isHidden = el.checkVisibility?.() === false;
  return isAttached && !isHidden && el.offsetWidth > 0
    ? [x, y, el.offsetWidth, el.offsetHeight]
    : null;
}

export function survey(host: HTMLElement, places: ReadonlySet<Place>, edges: Planting): Lay {
  const width = host.offsetWidth;
  const height = host.offsetHeight;
  const plants = edgePlants(edges, width, height);
  const clearings: Lay['clearings'][number][] = [];
  const trails: Lay['trails'][number][] = [];
  const cleared = new Set<Element>();

  for (const place of places) {
    if (place.kind !== 'clearing') continue;
    const box = boxWithin(place.el, host);
    if (!box) continue;
    cleared.add(place.el);
    const clearing = clearingFrom({ ...place, box }, width, height);
    clearings.push(clearing);
    plants.push(...bankPlants(clearing, place.bank, width));
  }
  for (const place of places) {
    if (place.kind === 'path') {
      const from = document.getElementById(place.from);
      const to = document.getElementById(place.to);
      const fromBox = from && boxWithin(from, host);
      const toBox = to && boxWithin(to, host);
      if (!fromBox || !toBox) continue;
      const leavesOpenGround = cleared.has(from);
      trails.push(trailBetween(`${place.from} ${place.to}`, fromBox, toBox, !leavesOpenGround));
    }
  }
  return { plants, clearings, trails };
}
