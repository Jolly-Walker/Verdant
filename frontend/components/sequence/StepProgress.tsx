/** How many steps of a plan are done, one segment each. */
export function StepProgress({ done, total }: { done: number; total: number }) {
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
      {Array.from({ length: total }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a segment is its place in the row
        <div key={i} className="trough h-3 flex-1">
          <div
            className={`h-full origin-left rounded-full bg-lichen transition-transform duration-500 ease-out ${i < done ? '' : 'scale-x-0'}`}
          />
        </div>
      ))}
    </div>
  );
}
