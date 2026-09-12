"use client";
// ============================================================================
// SimpleBarChart — tiny dependency-free vertical bar chart (pure CSS/SVG-free).
// Used by teacher profile views for accuracy / distribution comparisons.
// ============================================================================

import { cn } from "@/lib/utils";

export interface SimpleBarDatum {
  label: string;
  value: number;
}

export default function SimpleBarChart({
  data,
  height = 150,
  max,
  colorClass = "bg-emerald-500",
  formatValue,
  emptyLabel = "No data yet",
}: {
  data: SimpleBarDatum[];
  /** total chart height in px (labels included) */
  height?: number;
  /** value that maps to 100% bar height; defaults to max of data */
  max?: number;
  colorClass?: string;
  formatValue?: (v: number) => string;
  emptyLabel?: string;
}) {
  if (!data.length) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyLabel}</p>;
  }
  const top = Math.max(1, max ?? Math.max(...data.map((d) => d.value)));
  const barArea = Math.max(60, height - 30);

  return (
    <div className="w-full">
      <div className="flex items-end gap-2" style={{ height: barArea }}>
        {data.map((d) => {
          const pct = Math.max(2, Math.min(100, Math.round((d.value / top) * 100)));
          return (
            <div
              key={d.label}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
            >
              <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                {formatValue ? formatValue(d.value) : d.value}
              </span>
              <div
                className={cn("w-full max-w-12 rounded-t-md transition-all", colorClass)}
                style={{ height: `${pct}%` }}
                role="img"
                aria-label={`${d.label}: ${formatValue ? formatValue(d.value) : d.value}`}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-2">
        {data.map((d) => (
          <span
            key={d.label}
            className="min-w-0 flex-1 truncate text-center text-[11px] text-muted-foreground"
            title={`${d.label} — ${formatValue ? formatValue(d.value) : d.value}`}
          >
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}
