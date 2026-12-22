/** Points at where a row or a link goes. Takes the colour of the text around it. */
export function Chevron({ back = false, className = '' }: { back?: boolean; className?: string }) {
  return (
    <svg
      width="9"
      height="16"
      viewBox="0 0 9 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d={back ? 'm7.5 2-6 6 6 6' : 'm1.5 2 6 6-6 6'} />
    </svg>
  );
}
