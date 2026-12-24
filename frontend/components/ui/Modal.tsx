'use client';

import type React from 'react';
import { useEffect, useId, useRef } from 'react';
import { GroundContext, NO_GROUND } from '@/components/moss/ground';
import { CloseButton } from './CloseButton';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size: 'md' | '2xl';
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const sizeMap: Record<ModalProps['size'], string> = {
  md: 'sm:max-w-xl',
  '2xl': 'sm:max-w-6xl',
};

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

const focusableIn = (dialog: HTMLElement) =>
  Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

function keepTabInside(dialog: HTMLElement, e: KeyboardEvent) {
  const items = focusableIn(dialog);
  const first = items[0] ?? dialog;
  const last = items[items.length - 1] ?? dialog;
  const isLeaving = document.activeElement === (e.shiftKey ? first : last);
  if (!isLeaving && dialog.contains(document.activeElement) && items.length > 0) return;
  e.preventDefault();
  (e.shiftKey ? last : first).focus();
}

export function Modal({ isOpen, onClose, title, subtitle, size, footer, children }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const opener = document.activeElement;
    const pageOverflow = document.body.style.overflow;
    (focusableIn(dialog)[0] ?? dialog).focus();
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = pageOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') keepTabInside(dialog, e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex sm:items-center sm:justify-center sm:p-6">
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
        <GroundContext.Provider value={NO_GROUND}>
          <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-7">
            <div className="min-w-0 pt-1.5">
              <h2 id={titleId} className="font-display text-2xl font-black leading-tight">
                {title}
              </h2>
              {subtitle && <p className="mt-1 text-[15px] text-lichen-soft">{subtitle}</p>}
            </div>
            <CloseButton label="Close" onClick={onClose} className="-mr-2" />
          </header>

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
