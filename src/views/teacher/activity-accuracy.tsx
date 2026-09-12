"use client";
// ============================================================================
// ActivityAccuracyStrip — teacher dashboard, under the class heatmap.
// One chip per activity type: answers in the window + accuracy bar.
// Color code: ≥85% emerald · ≥60% amber · <60% rose · no data slate.
// Pure CSS bars (animated width), dark-mode via remapped classes, a11y labels.
// ============================================================================

import { Layers, Grid3X3, ListChecks, PenLine, HelpCircle } from "lucide-react";
import type { ActivityTypeValue, ClassHeatmapActivity } from "@/lib/client-types";
import { ACTIVITY_LABELS } from "@/lib/client-types";
import { cn } from "@/lib/utils";

const ACTIVITY_META: Record<string, { icon: typeof Layers; tint: string }> = {
  FLASHCARDS: { icon: Layers, tint: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60" },
  MEMORY: { icon: Grid3X3, tint: "bg-violet-50 text-violet-600 dark:bg-violet-950/60" },
  QUIZ: { icon: ListChecks, tint: "bg-teal-50 text-teal-600 dark:bg-teal-950/60" },
  FILL_BLANK: { icon: PenLine, tint: "bg-orange-50 text-orange-600 dark:bg-orange-950/60" },
};

function accuracyTone(accuracy: number): { bar: string; text: string } {
  if (accuracy >= 85) return { bar: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" };
  if (accuracy >= 60) return { bar: "bg-amber-500", text: "text-amber-700 dark:text-amber-400" };
  return { bar: "bg-rose-500", text: "text-rose-700 dark:text-rose-400" };
}

export function ActivityAccuracyStrip({ rows }: { rows: ClassHeatmapActivity[] }) {
  if (rows.length === 0) {
    return (
      <p className="mt-4 border-t border-slate-100 pt-4 text-sm text-muted-foreground dark:border-white/10">
        No graded answers in this window yet — accuracy per activity appears after the first practice.
      </p>
    );
  }

  return (
    <div className="mt-4 border-t border-slate-100 pt-4 dark:border-white/10">
      <p className="mb-2.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
        Accuracy by activity — same window
      </p>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Accuracy per activity type">
        {rows.map((row, i) => {
          const key = (row.activityType as ActivityTypeValue) in ACTIVITY_META ? row.activityType : "UNKNOWN";
          const meta = ACTIVITY_META[key] ?? { icon: HelpCircle, tint: "bg-slate-100 text-slate-500" };
          const Icon = meta.icon;
          const tone = accuracyTone(row.accuracy);
          return (
            <li
              key={row.activityType}
              className="elp-rise group rounded-xl border border-slate-200 bg-white px-3.5 py-3 transition-all hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md dark:border-white/10 dark:hover:border-emerald-500/40"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <div className="flex items-center gap-2.5">
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", meta.tint)} aria-hidden>
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-slate-800">
                    {ACTIVITY_LABELS[row.activityType as ActivityTypeValue] ?? row.activityType}
                  </p>
                  <p className="text-[11px] tabular-nums text-muted-foreground">
                    {row.answers} answer{row.answers === 1 ? "" : "s"}
                  </p>
                </div>
                <span className={cn("text-sm font-bold tabular-nums", tone.text)}>{row.accuracy}%</span>
              </div>
              <div
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"
                role="progressbar"
                aria-valuenow={row.accuracy}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${ACTIVITY_LABELS[row.activityType as ActivityTypeValue] ?? row.activityType}: ${row.accuracy}% correct over ${row.answers} answers`}
              >
                <div
                  className={cn("h-full rounded-full transition-[width] duration-700 ease-out", tone.bar)}
                  style={{ width: `${row.accuracy}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
