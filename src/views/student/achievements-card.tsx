"use client";
// ============================================================================
// AchievementsCard — student dashboard milestone badges.
// Server-computed (core/gamification.ts → /api/student/dashboard → achievements).
// Unlocked: emerald gradient tile + shine sweep + pop-in. Locked: dashed tile
// with progress bar. Reduced-motion aware; screen-reader friendly.
// ============================================================================

import {
  Footprints,
  Target,
  Flame,
  CalendarCheck2,
  Medal,
  Crosshair,
  Backpack,
  Crown,
  Lock,
  Trophy,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { StudentDashboard } from "@/lib/client-types";
import { cn } from "@/lib/utils";

type Achievement = StudentDashboard["achievements"][number];

const BADGE_ICONS: Record<string, LucideIcon> = {
  "first-session": Footprints,
  "perfect-round": Target,
  "streak-3": Flame,
  "streak-7": CalendarCheck2,
  "correct-100": Medal,
  sharpshooter: Crosshair,
  "collector-50": Backpack,
  "mastered-1": Crown,
};

function BadgeTile({ a, index }: { a: Achievement; index: number }) {
  const Icon = BADGE_ICONS[a.id] ?? Trophy;
  const progressLabel = a.unlocked
    ? "Unlocked"
    : a.target === 1
      ? "Not yet"
      : `${Math.min(a.current, a.target)} of ${a.target}`;

  return (
    <li
      className={cn(
        "elp-pop group relative overflow-hidden rounded-xl border p-3 transition-transform hover:-translate-y-0.5",
        a.unlocked
          ? "border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-teal-50 shadow-sm shadow-emerald-100/60 dark:border-emerald-500/40 dark:from-emerald-950/50 dark:via-transparent dark:to-teal-950/40 dark:shadow-none"
          : "border-dashed border-slate-300 bg-slate-50/70 dark:border-white/15 dark:bg-white/5",
      )}
      style={{ animationDelay: `${index * 55}ms` }}
      role="listitem"
      aria-label={`${a.title}: ${a.description}. ${progressLabel}`}
    >
      {/* shine sweep on unlocked tiles */}
      {a.unlocked && (
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-y-8 -left-1/2 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-0 transition-all duration-700 ease-out group-hover:left-[110%] group-hover:opacity-100"
        />
      )}

      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "relative flex size-9 shrink-0 items-center justify-center rounded-lg",
            a.unlocked
              ? "bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-sm"
              : "bg-slate-200 text-slate-400 grayscale dark:bg-white/10 dark:text-slate-500",
          )}
          aria-hidden
        >
          <Icon className="size-[18px]" />
          {!a.unlocked && (
            <span className="absolute -bottom-1 -right-1 flex size-4 items-center justify-center rounded-full bg-white shadow-sm dark:bg-slate-800">
              <Lock className="size-2.5 text-slate-400" aria-hidden />
            </span>
          )}
        </span>
        <div className="min-w-0">
          <p className={cn("text-[13px] font-bold leading-tight", a.unlocked ? "text-emerald-900 dark:text-emerald-200" : "text-slate-600 dark:text-slate-300")}>
            {a.title}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">{a.description}</p>
        </div>
      </div>

      {/* progress footer */}
      <div className="mt-2.5">
        {a.unlocked ? (
          <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
            <Trophy className="size-3" aria-hidden /> Unlocked
          </p>
        ) : (
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10"
            role="progressbar"
            aria-valuenow={a.progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${a.title}: ${a.progress}%`}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-[width] duration-700 ease-out"
              style={{ width: `${a.progress}%` }}
            />
          </div>
        )}
      </div>
    </li>
  );
}

export function AchievementsCard({ achievements }: { achievements: Achievement[] }) {
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const nextUp = achievements
    .filter((a) => !a.unlocked)
    .sort((x, y) => y.progress - x.progress)[0];

  return (
    <section aria-labelledby="achievements-title">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-white/10">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <h2 id="achievements-title" className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Trophy className="size-5 text-amber-500" aria-hidden />
            Achievements
          </h2>
          <span
            className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold tabular-nums text-emerald-800"
            title={`${unlockedCount} of ${achievements.length} badges unlocked`}
          >
            {unlockedCount} / {achievements.length}
          </span>
        </div>

        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4" aria-label="Badge collection">
          {achievements.map((a, i) => (
            <BadgeTile key={a.id} a={a} index={i} />
          ))}
        </ul>

        {nextUp && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden>🎯</span>
            Closest badge: <span className="font-semibold text-slate-700 dark:text-slate-200">{nextUp.title}</span> — {nextUp.progress}% there.
            {nextUp.target > 1 && (
              <span className="tabular-nums">
                ({Math.min(nextUp.current, nextUp.target)}/{nextUp.target})
              </span>
            )}
          </p>
        )}
      </div>
    </section>
  );
}
