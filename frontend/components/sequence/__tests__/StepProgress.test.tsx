/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { StepProgress } from '../StepProgress';

afterEach(cleanup);

it('says how many steps are done, from none to all', () => {
  const { rerender } = render(<StepProgress done={0} total={3} />);
  const bar = screen.getByRole('progressbar', { name: 'Steps done' });
  expect(bar.getAttribute('aria-valuetext')).toBe('0 of 3 steps done');
  rerender(<StepProgress done={3} total={3} />);
  expect(bar.getAttribute('aria-valuenow')).toBe('3');
  expect(bar.getAttribute('aria-valuemax')).toBe('3');
});
