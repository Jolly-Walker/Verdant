import type { ReactNode } from 'react';

const ETHER = (
  <>
    <path d="M12 3.6 6.9 12.1 12 15l5.1-2.9Z" />
    <path d="m6.9 13.9 5.1 6.6 5.1-6.6L12 16.8Z" />
  </>
);
const BITCOIN = (
  <path
    d="M9 6.5v11M9 6.5h4.2a2.7 2.7 0 0 1 0 5.4H9m0 0h4.8a2.8 2.8 0 0 1 0 5.6H9M11 4.4v2.1m0 11v2.1"
    className="fill-none stroke-lichen"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);
const line = (d: string) => (
  <path
    d={d}
    className="fill-none stroke-lichen"
    strokeWidth={2.2}
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

/** On a 24px disc. A token without a mark of its own is a plain ring. */
const MARKS: Record<string, ReactNode> = {
  ETH: ETHER,
  WETH: ETHER,
  STETH: ETHER,
  WSTETH: ETHER,
  BTC: BITCOIN,
  WBTC: BITCOIN,
  USDC: line(
    'M15.2 9.2c-.5-1-1.6-1.7-3.2-1.7-1.9 0-3.2.9-3.2 2.3 0 3.2 6.5 1.3 6.5 4.5 0 1.4-1.4 2.3-3.3 2.3-1.7 0-2.9-.7-3.4-1.8M12 5.3v13.4',
  ),
  USDT: line('M7.2 7.3h9.6M12 7.3v10.2M7.6 11.3c2.8 1.2 6 1.2 8.8 0'),
  SOL: <path d="M8.6 6.6h9.2l-2.4 2.5H6.2Zm-2.4 4.2h9.2l2.4 2.5H8.6Zm2.4 4.2h9.2l-2.4 2.5H6.2Z" />,
  LINK: line('M12 5.5 6.3 8.8v6.4l5.7 3.3 5.7-3.3V8.8Z'),
};

interface TokenIconProps {
  symbol: string;
  /** Sets the size. */
  className?: string;
}

/** A token's mark. The symbol always stands beside it in text. */
export function TokenIcon({ symbol, className = 'h-8 w-8' }: TokenIconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`shrink-0 rounded-full bg-floor-bank fill-lichen ${className}`}
    >
      {MARKS[symbol.toUpperCase()] ?? (
        <circle cx="12" cy="12" r="5" className="fill-none stroke-lichen" strokeWidth={2.2} />
      )}
    </svg>
  );
}
