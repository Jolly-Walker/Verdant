export function StepProgress({ done, total }: { done: number; total: number }) {
  const segments = Array.from({ length: total }, (_, i) => i + 1);
  return (
    <div
      role="progressbar"
      aria-label="Steps done"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={`${done} of ${total} steps done`}
      className="flex max-w-[620px] gap-2"
    >
      {segments.map((position) => (
        <div key={position} className="trough h-3 flex-1">
          <div
            className={`h-full origin-left rounded-full bg-lichen transition-transform duration-500 ease-out ${position <= done ? '' : 'scale-x-0'}`}
          />
        </div>
      ))}
    </div>
  );
}
