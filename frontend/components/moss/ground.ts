import { createContext } from 'react';
import {
  BARE_METER,
  type Box,
  bankPlants,
  clearingFrom,
  edgePlants,
  type Lay,
  type Planting,
  type Side,
  trailBetween,
} from './geometry';

/** Something on the page that the ground takes its shape from. */
export type Place =
  | {
      kind: 'clearing';
      el: HTMLElement;
      wet: boolean;
      bleed: ReadonlySet<Side>;
      bank: Planting;
      radius: number;
    }
  | { kind: 'path'; from: string; to: string }
  | { kind: 'meter'; el: HTMLElement; to: number };

/** Put a place on the ground. Returns how to take it away again. */
export type PlaceOnGround = (key: string, place: Place) => () => void;

/** `null` where there is no ground: outside MossGround, and inside any dialog. */
export const GroundContext = createContext<PlaceOnGround | null>(null);

/** Where `el` settles inside `host`. Offsets ignore the transforms an entrance animation uses. */
function boxWithin(el: HTMLElement, host: HTMLElement): Box | null {
  let x = 0;
  let y = 0;
  let at: HTMLElement | null = el;
  while (at && at !== host) {
    x += at.offsetLeft;
    y += at.offsetTop;
    // `offsetParent` is typed Element, but only HTML elements are ever returned.
    at = at.offsetParent as HTMLElement | null;
  }
  // Hidden elements have no offsetParent, so the walk never reaches the host.
  // What a closed <details> holds still has both, and only this says it is hidden.
  if (el.checkVisibility?.() === false) return null;
  return at && el.offsetWidth > 0 ? [x, y, el.offsetWidth, el.offsetHeight] : null;
}

/** Measure every place on the ground as it stands now. */
export function survey(
  host: HTMLElement,
  places: ReadonlyMap<string, Place>,
  edges: Planting,
): Lay {
  const width = host.offsetWidth;
  const height = host.offsetHeight;
  const plants = edgePlants(edges, width, height);
  const clearings: Lay['clearings'][number][] = [];
  const trails: Lay['trails'][number][] = [];
  const cleared = new Set<Element>();
  let meter = BARE_METER;

  for (const [key, place] of places) {
    if (place.kind !== 'clearing') continue;
    const box = boxWithin(place.el, host);
    if (!box) continue;
    cleared.add(place.el);
    const clearing = clearingFrom({ ...place, key, box }, width, height);
    clearings.push(clearing);
    plants.push(...bankPlants(clearing, place.bank, width));
  }
  for (const place of places.values()) {
    if (place.kind === 'meter') {
      const box = boxWithin(place.el, host);
      if (box) meter = { box, to: place.to };
    } else if (place.kind === 'path') {
      const from = document.getElementById(place.from);
      const to = document.getElementById(place.to);
      const fromBox = from && boxWithin(from, host);
      const toBox = to && boxWithin(to, host);
      if (!fromBox || !toBox) continue;
      // A clearing is already open ground. Anything else is trodden down too.
      const key = `${place.from} ${place.to}`;
      trails.push(trailBetween(key, fromBox, toBox, !cleared.has(from)));
    }
  }
  return { plants, clearings, trails, meter };
}
