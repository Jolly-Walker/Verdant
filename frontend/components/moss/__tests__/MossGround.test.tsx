/**
 * @vitest-environment jsdom
 */
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Clearing } from '@/components/ui/Clearing';
import { MossGround, MossPath } from '../MossGround';

vi.mock('../MossCanvas', () => ({ MossCanvas: () => null }));

const boxOf = (el: HTMLElement) => (el.dataset.box ?? '0 0 1440 900').split(' ').map(Number);
const measured = { offsetLeft: 0, offsetTop: 1, offsetWidth: 2, offsetHeight: 3 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  for (const [name, i] of Object.entries(measured)) {
    vi.spyOn(HTMLElement.prototype, name as keyof typeof measured, 'get').mockImplementation(
      function (this: HTMLElement) {
        return boxOf(this)[i];
      },
    );
  }
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.parentElement;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Page({ from = 'row-1', bleed }: { from?: string; bleed?: 'left' | 'top right' }) {
  return (
    <MossGround edges={{ bottom: 100 }}>
      <p id="row-1" data-box="20 100 300 50" />
      <p id="row-2" data-box="20 300 300 50" />
      <Clearing id="detail" data-box="500 80 700 600" bleed={bleed} bank={{ left: 40 }} />
      <MossPath from={from} to="detail" />
    </MossGround>
  );
}

const rects = (root: HTMLElement, tone: string) =>
  [...root.querySelectorAll(`svg > rect.${tone}`)].map((r) =>
    ['x', 'y', 'width', 'height'].map((name) => Number(r.getAttribute(name))),
  );
const trails = (root: HTMLElement) =>
  [...root.querySelectorAll('line')].map((l) =>
    ['x1', 'y1', 'x2', 'y2'].map((name) => Number(l.getAttribute(name))),
  );
const settle = () => act(() => vi.advanceTimersByTime(20));

it('presses in a clearing where it stands, banks moss on it, and treads the path to it', () => {
  const { container } = render(<Page />);
  expect(rects(container, 'fill-floor-wet')).toEqual([[500, 80, 700, 600]]);
  expect(rects(container, 'fill-moss-shade')).toEqual([
    [-240, 800, 1920, 340],
    [460, 80, 100, 600],
  ]);
  expect(trails(container)).toEqual([[340, 125, 550, 150]]);
});

it('runs a clearing off the sides it bleeds from', () => {
  const { container } = render(<Page bleed="top right" />);
  expect(rects(container, 'fill-floor-wet')).toEqual([[500, -240, 1180, 920]]);
});

it('moves the path to the row it now leaves from, and follows a clearing that changes', () => {
  const { container, rerender } = render(<Page />);
  rerender(<Page from="row-2" bleed="left" />);
  settle();
  expect(trails(container)).toEqual([[340, 325, 550, 325]]);
  expect(rects(container, 'fill-floor-wet')).toEqual([[-240, 80, 1440, 600]]);
});

it('gives back the ground of a clearing that is gone or hidden', () => {
  const ground = (inner: React.ReactNode) => <MossGround edges={{}}>{inner}</MossGround>;
  const { container, rerender } = render(ground(<Clearing data-box="10 10 200 200" />));
  expect(rects(container, 'fill-floor-wet')).toHaveLength(1);
  rerender(ground(<Clearing data-box="10 10 0 0" radius={60} />));
  settle();
  expect(rects(container, 'fill-floor-wet')).toHaveLength(0);
  rerender(ground(<Clearing data-box="10 10 200 200" radius={50} />));
  settle();
  expect(rects(container, 'fill-floor-wet')).toHaveLength(1);
  rerender(ground(null));
  settle();
  expect(rects(container, 'fill-floor-wet')).toHaveLength(0);
});
