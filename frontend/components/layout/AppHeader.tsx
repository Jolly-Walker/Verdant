'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { XIcon } from '@/components/ui/XIcon';
import { ConnectButton } from '@/components/wallet/ConnectButton';
import { useWallet } from '@/hooks/useWallet';
import { isDemoMode } from '@/lib/demo/wallet';

const NAV_LINKS = [
  { href: '/dashboard', label: 'Positions' },
  { href: '/sequence', label: 'Sequences' },
  { href: '/harvest', label: 'Harvest' },
];

/** Real wallet buttons, with a balance in them, need far more room than the demo's label, so live mode folds sooner. */
const FOLD = isDemoMode()
  ? { wide: 'md:flex', narrow: 'md:hidden' }
  : { wide: 'min-[1440px]:flex', narrow: 'min-[1440px]:hidden' };

/**
 * The top of every page: it stands on the open floor with no bar behind it, so
 * keep moss out of the top 80px. On narrow screens the links fold into a panel. Pass
 * `onSequence` to show the primary action.
 */
export function AppHeader({ onSequence }: { onSequence?: () => void }) {
  const { isConnected, disconnect } = useWallet();
  const canDisconnect = isConnected && !isDemoMode();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const navLink = (href: string, label: string, className: string) => {
    const isCurrent = pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link
        key={href}
        href={href}
        aria-current={isCurrent ? (pathname === href ? 'page' : 'true') : undefined}
        onClick={() => setMenuOpen(false)}
        className={`${className} ${
          isCurrent ? 'font-bold' : 'font-medium text-lichen-soft hover:text-lichen'
        }`}
      >
        {label}
      </Link>
    );
  };

  const sequence = onSequence && (
    <button type="button" onClick={onSequence} className="btn btn-primary whitespace-nowrap">
      New sequence
    </button>
  );

  return (
    <header className="relative z-40">
      <div className="flex min-h-[80px] items-center justify-between gap-4 px-5 sm:px-10">
        <div className="flex items-baseline gap-8">
          <Link
            href="/dashboard"
            className="font-display text-[26px] font-black leading-none tracking-tight"
          >
            Verdant
          </Link>
          <nav aria-label="Primary" className={`hidden gap-6 text-[15px] ${FOLD.wide}`}>
            {NAV_LINKS.map((l) => navLink(l.href, l.label, 'py-2 transition-colors'))}
          </nav>
        </div>

        <div className={`hidden items-center gap-4 ${FOLD.wide}`}>
          <ConnectButton />
          {canDisconnect && (
            <button type="button" onClick={() => disconnect()} className="btn btn-quiet btn-sm">
              Disconnect
            </button>
          )}
          {sequence}
        </div>

        {/* On narrow screens the primary action stays visible and the rest folds away. */}
        <div className={`flex items-center gap-1 ${FOLD.narrow}`}>
          {sequence}
          <button
            ref={menuButton}
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="-mr-2.5 grid h-11 w-11 place-items-center rounded-xl"
          >
            {menuOpen ? (
              <XIcon size={22} />
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M4 8h16M4 16h16"
                  stroke="currentColor"
                  strokeWidth={2.4}
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          id="mobile-menu"
          className={`bg-floor-wet px-5 pb-6 pt-3 shadow-hollow sm:px-10 ${FOLD.narrow}`}
        >
          <nav aria-label="Primary" className="flex flex-col">
            {NAV_LINKS.map((l) =>
              navLink(l.href, l.label, 'flex min-h-[48px] items-center text-lg'),
            )}
          </nav>
          <div className="mt-4 flex flex-col items-start gap-3">
            <ConnectButton />
            {canDisconnect && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  disconnect();
                }}
                className="btn btn-quiet -ml-5"
              >
                Disconnect
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
