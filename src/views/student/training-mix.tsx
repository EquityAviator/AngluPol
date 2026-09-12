"use client";
// ============================================================================
// TrainingMix (round 11) — learner-facing per-activity accuracy strip for the
// student dashboard ("your strongest activity"). Mirrors the teacher's
// activity-accuracy strip but with student-voice copy, a strongest-activity
// highlight and no ranking against other students (privacy stance).
// Data: server-aggregated ANSWER_* events over the last 30 days.
// ============================================================================

import { Grid3X3, Layers, ListChecks, Medal, PenLine, HelpCircle, Dumbbell } from "lucide-react";
import type { ActivityTypeValue, ClassHeatmapActivity } from "@/lib/client-types";
import { ACTIVITY_LABELS } from "@/lib/client-types";
import { cn } from "@/lib/utils";

const MIN_SAMPLE = 3; // below this the "strongest" highlight would read noise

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

function label(t: string): string {
  return ACTIVITY_LABELS[t as ActivityTypeValue] ?? t;
}

export function TrainingMix({ rows }: { rows: ClassHeatmapActivity[] }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-white/10" aria-hidden>
            <Dumbbell className="size-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Your training mix</p>
            <p className="text-xs text-muted-foreground">
              Play a session and your accuracy per activity will show up here.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // strongest = highest accuracy with a meaningful sample; ties → more answers
  const eligible = rows.filter((r) => r.answers >= MIN_SAMPLE);
  const strongest =
    eligible.length > 0
      ? eligible.reduce((best, r) =>
          r.accuracy > best.accuracy || (r.accuracy === best.accuracy && r.answers > best.answers) ? r : best,
        )
      : null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400" aria-hidden>
          <Dumbbell className="size-4" />
        </span>
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Your training mix</p>
        <span className="ml-auto text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          last 30 days
        </span>
      </div>

      {strongest && (
        <p className="mb-3 flex flex-wrap items-center gap-1.5 text-sm text-slate-700 dark:text-slate-200">
          <Medal className="size-4 text-amber-500" aria-hidden />
          <span>
            Your strongest: <span className="font-semibold">{label(strongest.activityType)}</span> —{" "}
            <span className={cn("font-bold tabular-nums", accuracyTone(strongest.accuracy).text)}>
              {strongest.accuracy}%
            </span>{" "}
            over {strongest.answers} answers.
          </span>
        </p>
      )}

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Accuracy per activity over the last 30 days">
        {rows.map((row, i) => {
          const meta = ACTIVITY_META[row.activityType] ?? { icon: HelpCircle, tint: "bg-slate-100 text-slate-500 dark:bg-white/10" };
          const Icon = meta.icon;
          const tone = accuracyTone(row.accuracy);
          return (
            <li
              key={row.activityType}
              className="elp-rise rounded-xl border border-slate-200 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-white/5"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <div className="flex items-center gap-2.5">
                <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", meta.tint)} aria-hidden>
                  <Icon className="size-3.5" />
                </span>
                <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                  {label(row.activityType)}
                </p>
                <span className={cn("text-sm font-bold tabular-nums", tone.text)}>{row.accuracy}%</span>
              </div>
              <div
                className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"
                role="progressbar"
                aria-valuenow={row.accuracy}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${label(row.activityType)}: ${row.accuracy}% correct over ${row.answers} answers`}
              >
                <div
                  className={cn("h-full rounded-full transition-[width] duration-700 ease-out", tone.bar)}
                  style={{ width: `${row.accuracy}%` }}
                />
              </div>
              <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                {row.answers} answer{row.answers === 1 ? "" : "s"}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
