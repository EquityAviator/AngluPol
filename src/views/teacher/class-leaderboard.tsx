"use client";
// ============================================================================
// ClassLeaderboard — TEACHER-ONLY ranking card (privacy-gated: students never
// see this view; documented in docs/GAMIFICATION.md + API.md). Ranks active
// students by graded answers in the window, with accuracy bars, XP, streaks
// and completed sessions. Rank 1–3 get medal styling.
// ============================================================================

import { Crown, Flame, Medal, Trophy, Zap } from "lucide-react";
import type { LeaderboardRow } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";

const RANK_STYLES: Record<number, { chip: string; ring: string }> = {
  1: { chip: "bg-gradient-to-br from-amber-400 to-amber-500 text-white shadow-sm", ring: "border-amber-300 bg-amber-50/60 dark:border-amber-500/40 dark:bg-amber-950/20" },
  2: { chip: "bg-gradient-to-br from-slate-300 to-slate-400 text-white shadow-sm", ring: "border-slate-300 bg-slate-50/60 dark:border-white/20 dark:bg-white/5" },
  3: { chip: "bg-gradient-to-br from-orange-300 to-orange-400 text-white shadow-sm", ring: "border-orange-200 bg-orange-50/50 dark:border-orange-500/30 dark:bg-orange-950/20" },
};

function accuracyTone(accuracy: number | null): string {
  if (accuracy == null) return "bg-slate-200 dark:bg-white/10";
  if (accuracy >= 85) return "bg-emerald-500";
  if (accuracy >= 60) return "bg-amber-500";
  return "bg-rose-500";
}

export function ClassLeaderboard({ rows, days }: { rows: LeaderboardRow[]; days: number }) {
  const visible = rows.slice(0, 8);
  const maxAnswers = Math.max(1, ...rows.map((r) => r.answers));

  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        No active students yet — the leaderboard fills in as your class practices.
      </p>
    );
  }

  return (
    <div>
      <ol className="space-y-1.5" aria-label={`Class ranking by answers over the last ${days} days`}>
        {visible.map((row, i) => {
          const rank = i + 1;
          const style = RANK_STYLES[rank];
          return (
            <li key={row.studentId}>
              <button
                type="button"
                onClick={() => navigate(`/teacher/students/${row.studentId}`)}
                className={cn(
                  "elp-rise flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none",
                  style ? style.ring : "border-slate-200 bg-white hover:border-emerald-200 dark:border-white/10",
                )}
                style={{ animationDelay: `${i * 45}ms` }}
                aria-label={`Rank ${rank}: ${row.name}, ${row.answers} answers${row.accuracy != null ? `, ${row.accuracy}% correct` : ""}, ${row.xp} XP`}
              >
                {/* rank medal */}
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold tabular-nums",
                    style ? style.chip : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400",
                  )}
                  aria-hidden
                >
                  {rank <= 3 ? <Medal className="size-4" /> : rank}
                </span>

                {/* identity + activity bar */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-slate-800">
                      {row.name}
                      {rank === 1 && rows[0].answers > 0 && (
                        <Crown className="ml-1 inline size-3.5 text-amber-500" aria-label="class champion" />
                      )}
                    </p>
                    {row.studiedToday && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-700" title="Studied today">
                        <Flame className="size-3 text-orange-500" aria-hidden />
                        {row.streakDays}d
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                    <div
                      className={cn("h-full rounded-full transition-[width] duration-700 ease-out", rank === 1 ? "bg-gradient-to-r from-amber-400 to-amber-500" : "bg-emerald-500/80")}
                      style={{ width: `${Math.max(4, Math.round((row.answers / maxAnswers) * 100))}%` }}
                    />
                  </div>
                </div>

                {/* stats */}
                <div className="flex shrink-0 items-center gap-3 text-right">
                  <div className="hidden sm:block">
                    <p className={cn("text-sm font-bold tabular-nums", row.accuracy != null ? (row.accuracy >= 85 ? "text-emerald-700 dark:text-emerald-400" : row.accuracy >= 60 ? "text-amber-700 dark:text-amber-400" : "text-rose-700 dark:text-rose-400") : "text-slate-400")}>
                      {row.accuracy != null ? `${row.accuracy}%` : "—"}
                    </p>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">accuracy</p>
                  </div>
                  <div className="hidden md:block">
                    <p className="flex items-center justify-end gap-0.5 text-sm font-bold tabular-nums text-slate-700 dark:text-slate-200">
                      <Zap className="size-3 text-amber-500" fill="currentColor" aria-hidden />
                      {row.xp}
                    </p>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">XP</p>
                  </div>
                  <div className="w-14">
                    <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-slate-100">{row.answers}</p>
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">answer{row.answers === 1 ? "" : "s"}</p>
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ol>

      {rows.length > visible.length && (
        <p className="mt-2 text-xs text-muted-foreground">+ {rows.length - visible.length} more active student{rows.length - visible.length === 1 ? "" : "s"}</p>
      )}
      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Trophy className="size-3.5 text-amber-500" aria-hidden />
        Ranked by answers in the last {days} days · teacher-only view (students never see rankings) · click a row for the profile
      </p>
    </div>
  );
}
