/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Modal } from '../Modal';

afterEach(cleanup);

function dialog(onClose: () => void, isOpen = true) {
  return (
    <>
      <button type="button">Opener</button>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Title"
        size="md"
        footer={<button type="button">Last</button>}
      >
        <input aria-label="Amount" />
      </Modal>
    </>
  );
}

const named = (name: string) => screen.getByRole('button', { name });
const press = (key: string, shiftKey = false) => {
  const target = document.activeElement ?? document.body;
  return fireEvent.keyDown(target, { key, shiftKey });
};

function openFromButton(onClose = vi.fn()) {
  const view = render(dialog(onClose, false));
  named('Opener').focus();
  view.rerender(dialog(onClose));
  return view;
}

it('takes the focus, keeps Tab inside, and gives the focus back', () => {
  const view = openFromButton();
  expect(document.activeElement).toBe(named('Close'));

  press('Tab', true);
  expect(document.activeElement).toBe(named('Last'));
  press('Tab');
  expect(document.activeElement).toBe(named('Close'));

  named('Opener').focus();
  press('Tab');
  expect(document.activeElement).toBe(named('Close'));

  view.rerender(dialog(vi.fn(), false));
  expect(document.activeElement).toBe(named('Opener'));
});

it('leaves the focus alone when the page around it renders again', () => {
  const view = openFromButton();
  screen.getByLabelText('Amount').focus();
  view.rerender(dialog(vi.fn()));
  expect(document.activeElement).toBe(screen.getByLabelText('Amount'));
});

it('closes on Escape and on a click outside, with the handler it was last given', () => {
  const first = vi.fn();
  const latest = vi.fn();
  const view = openFromButton(first);
  view.rerender(dialog(latest));
  press('Escape');
  expect(latest).toHaveBeenCalledTimes(1);
  const backdrop = screen.getByRole('dialog').previousElementSibling;
  if (backdrop) fireEvent.click(backdrop);
  expect(latest).toHaveBeenCalledTimes(2);
  expect(first).not.toHaveBeenCalled();
});

it('stops the page behind it from scrolling while it is open', () => {
  document.body.style.overflow = 'auto';
  const view = openFromButton();
  expect(document.body.style.overflow).toBe('hidden');
  view.rerender(dialog(vi.fn(), false));
  expect(document.body.style.overflow).toBe('auto');
});
