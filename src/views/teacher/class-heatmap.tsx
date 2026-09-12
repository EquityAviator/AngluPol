"use client";
// ============================================================================
// ClassHeatmap — teacher dashboard "who practiced when" grid:
// one row per student, one column per day, emerald intensity by answers.
// Pure CSS (no chart lib), dark-mode aware, keyboard-accessible rows.
// ============================================================================

import { useMemo } from "react";
import { Flame } from "lucide-react";
import type { ClassHeatmapRow } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function intensityClass(count: number): string {
  if (count <= 0) return "bg-slate-100 dark:bg-white/5";
  if (count <= 2) return "bg-emerald-200";
  if (count <= 5) return "bg-emerald-400";
  if (count <= 10) return "bg-emerald-600";
  return "bg-emerald-800";
}

function dayLabel(iso: string): { weekday: string; dayNum: string } {
  const d = new Date(`${iso}T00:00:00.000Z`);
  return { weekday: WEEKDAY[d.getUTCDay()], dayNum: String(d.getUTCDate()) };
}

function cellTitle(row: ClassHeatmapRow, iso: string, count: number, correct: number | null): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  const nice = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  if (count === 0) return `${row.name} · ${nice} · no answers`;
  return `${row.name} · ${nice} · ${count} answer${count === 1 ? "" : "s"} · ${correct}% correct`;
}

export function ClassHeatmap({
  days,
  students,
  onOpenStudent,
}: {
  days: string[];
  students: ClassHeatmapRow[];
  onOpenStudent?: (id: string) => void;
}) {
  const todayKey = new Date().toISOString().slice(0, 10);
  const maxTotal = useMemo(() => Math.max(1, ...students.map((s) => s.total)), [students]);
  const today = new Date().getUTCDay();

  if (students.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        No active students yet — the heatmap fills in as your class practices.
      </p>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-separate border-spacing-y-1 text-sm">
          <caption className="sr-only">
            Answers per student per day over the last {days.length} days
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-40 pb-1 text-left text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Student
              </th>
              {days.map((d) => {
                const { weekday, dayNum } = dayLabel(d);
                const isToday = d === todayKey;
                return (
                  <th
                    key={d}
                    scope="col"
                    className={cn(
                      "px-0.5 pb-1 text-center text-[10px] font-medium leading-tight",
                      isToday ? "text-emerald-700 dark:text-emerald-600" : "text-slate-500",
                    )}
                    title={new Date(`${d}T00:00:00.000Z`).toLocaleDateString("en-GB", {
                      weekday: "long",
                      day: "numeric",
                      month: "short",
                      timeZone: "UTC",
                    })}
                  >
                    <span className="block">{isToday ? "Today" : weekday.slice(0, 2)}</span>
                    <span className="block font-semibold tabular-nums">{dayNum}</span>
                  </th>
                );
              })}
              <th scope="col" className="w-16 pb-1 text-right text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {students.map((row) => (
              <tr
                key={row.id}
                className="group cursor-pointer transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/40"
                onClick={() => (onOpenStudent ?? ((id: string) => navigate(`/teacher/students/${id}`)))(row.id)}
                title={`Open ${row.name}'s profile`}
              >
                <th
                  scope="row"
                  className="max-w-40 truncate rounded-l-lg py-1.5 pl-2 pr-2 text-left text-[13px] font-medium text-slate-800 group-hover:underline group-hover:underline-offset-2"
                >
                  {row.name}
                </th>
                {row.days.map((cell) => {
                  const isToday = cell.date === todayKey;
                  const weekend = dayLabel(cell.date).weekday === "Sat" || dayLabel(cell.date).weekday === "Sun";
                  return (
                    <td key={cell.date} className="px-0.5 py-1">
                      <div
                        className={cn(
                          "mx-auto flex h-8 w-full min-w-7 items-center justify-center rounded-md text-[10px] font-bold tabular-nums transition-transform group-hover:scale-[1.06]",
                          intensityClass(cell.count),
                          isToday && "ring-2 ring-emerald-600/60 ring-offset-1 ring-offset-white dark:ring-offset-[#13261e]",
                          weekend && cell.count === 0 && "opacity-50",
                        )}
                        title={cellTitle(row, cell.date, cell.count, cell.correct)}
                        aria-label={cellTitle(row, cell.date, cell.count, cell.correct)}
                      >
                        {cell.count > 0 && (
                          <span className={cn(cell.count <= 2 ? "text-emerald-900" : "text-white")}>
                            {cell.count}
                          </span>
                        )}
                      </div>
                    </td>
                  );
                })}
                <td className="rounded-r-lg py-1.5 pl-2 pr-2 text-right">
                  <span
                    className={cn(
                      "inline-flex min-w-9 items-center justify-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
                      row.total > 0
                        ? row.id === students.reduce((best, s) => (s.total > best.total ? s : best), students[0]).id
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-700"
                        : "text-slate-400",
                    )}
                    title={row.total > 0 ? `${row.total} answers in ${days.length} days` : "No answers in this period"}
                  >
                    {row.total > 0 && <Flame className="h-3 w-3 text-amber-500" aria-hidden />}
                    {row.total > 0 ? row.total : "—"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* legend */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5">
          Less
          <span className="flex gap-0.5" aria-hidden>
            {[0, 2, 5, 10, 20].map((n) => (
              <span key={n} className={cn("size-3 rounded-sm", intensityClass(n))} />
            ))}
          </span>
          More
        </span>
        <span>answers per day · click a row to open the profile</span>
      </div>
    </div>
  );
}
