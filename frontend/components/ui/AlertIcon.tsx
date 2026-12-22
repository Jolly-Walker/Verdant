/** Triangle for a risk, filled octagon for a failure. The shape says which without its colour. */
export function AlertIcon({
  kind,
  className = '',
}: {
  kind: 'warning' | 'error';
  className?: string;
}) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {kind === 'error' ? (
        <>
          <path
            d="M8.1 2h7.8L22 8.1v7.8L15.9 22H8.1L2 15.9V8.1Z"
            className="fill-rowan stroke-rowan-pale"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
          <path
            d="M8.5 8.5l7 7M15.5 8.5l-7 7"
            className="stroke-lichen"
            strokeWidth={2.4}
            strokeLinecap="round"
          />
        </>
      ) : (
        <path
          d="M12 9v4.5m0 3.3h.01M10.3 4.2 2.9 17a2 2 0 0 0 1.7 3h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z"
          className="stroke-primrose"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
