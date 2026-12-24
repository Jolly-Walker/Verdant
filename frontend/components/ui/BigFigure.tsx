/** Measured from Red Hat Display Black with tabular figures. */
const DIGIT_EMS = 0.605;
const POINT_EMS = 0.25;
const MINUS_GAP_EMS = 0.05;

interface BigFigureProps {
  children: string;
  maxPx: number;
  owed?: boolean;
}

export function BigFigure({ children, maxPx, owed = false }: BigFigureProps) {
  const ems = [...children].reduce((sum, c) => sum + (/[.,]/.test(c) ? POINT_EMS : DIGIT_EMS), 0);
  return (
    <div className="[container-type:inline-size]">
      <p
        className={`whitespace-nowrap font-display font-black leading-[1.05] ${owed ? 'text-primrose' : ''}`}
        style={{
          marginLeft: children.startsWith('\u2212') ? `-${MINUS_GAP_EMS}em` : 0,
          fontSize: `min(${maxPx}px, ${(100 / ems).toFixed(2)}cqi)`,
        }}
      >
        {children}
      </p>
    </div>
  );
}
