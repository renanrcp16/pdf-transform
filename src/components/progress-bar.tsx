/**
 * A small, reusable progress bar component.
 * - value: current completed count
 * - max: total count
 * - label: optional message above the bar
 */
export default function ProgressBar({
  value,
  max,
  label,
}: {
  value: number;
  max: number;
  label?: string;
}) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;

  return (
    <div>
      {label && <div className="mb-2 text-sm text-zinc-300">{label}</div>}

      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
        <div
          className="h-full bg-zinc-100 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
        <span>
          {value}/{max}
        </span>
        <span>{pct}%</span>
      </div>
    </div>
  );
}
