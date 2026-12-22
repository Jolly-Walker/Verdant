/** Widths in ems of Red Hat Display Black with tabular figures. */
const DIGIT = 0.605;
const POINT = 0.25;

interface BigFigureProps {
  children: string;
  /** Largest size in px. A figure too long for its column is set smaller, never cut. */
  max: number;
  /** Debt, cost or risk. */
  owed?: boolean;
}

/** An amount set as large as its column allows. */
export function BigFigure({ children, max, owed = false }: BigFigureProps) {
  const ems = [...children].reduce((sum, c) => sum + (/[.,]/.test(c) ? POINT : DIGIT), 0);
  return (
    <div className="[container-type:inline-size]">
      <p
        className={`whitespace-nowrap font-display font-black leading-[1.05] ${owed ? 'text-primrose' : ''}`}
        style={{
          // A minus sign starts with a gap that shows at this size.
          marginLeft: children.startsWith('\u2212') ? '-0.05em' : 0,
          fontSize: `min(${max}px, ${(100 / ems).toFixed(2)}cqi)`,
        }}
      >
        {children}
      </p>
    </div>
  );
}
