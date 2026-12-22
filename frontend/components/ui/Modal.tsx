'use client';

import type React from 'react';
import { useEffect, useId, useRef } from 'react';
import { GroundContext } from '@/components/moss/ground';
import { CloseButton } from './CloseButton';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** What the dialog is about, in a plain phrase under the title. */
  subtitle?: string;
  size?: 'md' | 'lg' | 'xl' | '2xl';
  /** Sticky footer slot — keeps the primary CTA reachable inside the mobile sheet. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const sizeMap: Record<NonNullable<ModalProps['size']>, string> = {
  md: 'sm:max-w-xl',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-5xl',
  '2xl': 'sm:max-w-6xl',
};

/**
 * Tab-order candidates inside the dialog. Elements that are `disabled`, `hidden`,
 * `aria-hidden`, or explicitly removed from the tab order (`tabindex="-1"`, which
 * includes the dialog container itself) are excluded by the selector.
 */
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex^="-"])',
]
  .map((selector) => `${selector}:not([hidden]):not([aria-hidden="true"])`)
  .join(',');

/**
 * Shared dialog shell: a clearing over the dimmed forest floor. Below `sm` it is
 * the whole screen. Content sits straight on the wet ground, so no boxes in it.
 * Owns backdrop, Escape-to-close, body scroll-lock, and focus management
 * (focus-in on open, Tab trap while open, focus restore on close) so feature
 * modals only provide content and an optional footer.
 */
export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'md',
  footer,
  children,
}: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  // Callers routinely pass an inline arrow for `onClose`. Reading it through a ref
  // keeps the effect below keyed on `isOpen` alone — otherwise every parent render
  // would tear the effect down and restore focus to the opener mid-dialog.
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const active = document.activeElement;
    const previouslyFocused = active instanceof HTMLElement ? active : null;

    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    // Move focus in: first focusable control, else the dialog container itself.
    (focusable()[0] ?? dialog).focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;

      // Recomputed per keystroke: dialog content is dynamic (steps unlock, buttons
      // enable) while the dialog is open.
      const items = focusable();
      if (items.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      const outside = !dialog.contains(current);

      if (e.shiftKey) {
        if (current === first || outside) {
          e.preventDefault();
          last.focus();
        }
      } else if (current === last || outside) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex sm:items-center sm:justify-center sm:p-6">
      {/* Click-outside-to-close only. Deliberately not a focusable control: as a
          <button> it was a silent, unlabelled-in-context stop inside the focus trap.
          It is hidden from assistive tech; the labelled header close button and
          Escape are the keyboard/AT paths out. */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 animate-[fade_0.18s_ease-out] cursor-default bg-floor-bank/85"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`hollow max-sm:before:hidden flex h-dvh w-full animate-[settle_0.22s_ease-out] flex-col bg-floor-wet focus:outline-none sm:h-auto sm:max-h-[88dvh] sm:bg-transparent ${sizeMap[size]}`}
      >
        {/* A dialog opened from a MossGround has no moss of its own to shape. */}
        <GroundContext.Provider value={null}>
          <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-7">
            <div className="min-w-0 pt-1.5">
              <h2 id={titleId} className="font-display text-2xl font-black leading-tight">
                {title}
              </h2>
              {subtitle && <p className="mt-1 text-[15px] text-lichen-soft">{subtitle}</p>}
            </div>
            <CloseButton label="Close" onClick={onClose} className="-mr-2" />
          </header>

          {/* Content fades out as it scrolls under the header and footer; no rules needed. */}
          <div
            className={`flex-1 overflow-y-auto overscroll-contain px-5 py-5 [mask-image:linear-gradient(transparent,black_1rem,black_calc(100%-1rem),transparent)] sm:px-8 ${
              footer ? '' : 'pb-[max(1.75rem,env(safe-area-inset-bottom))]'
            }`}
          >
            {children}
          </div>

          {footer && (
            <footer className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 sm:px-8 sm:pb-7">
              {footer}
            </footer>
          )}
        </GroundContext.Provider>
      </div>
    </div>
  );
}
