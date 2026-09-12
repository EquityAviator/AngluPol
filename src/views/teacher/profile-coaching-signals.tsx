"use client";
// ============================================================================
// ProfileCoachingSignals (round 13) — the "Needs attention" signals, surfaced
// on the flagged student's own profile so the "why was this student flagged?"
// question follows the teacher through the click-through. Self-contained:
// fetches /api/teacher/attention?studentId=… on mount and renders nothing
// when the student currently has no signals (keeps clean profiles clean).
// ============================================================================

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { dashboardApi } from "@/lib/api-client";
import type { AttentionResponse } from "@/lib/client-types";
import { cn } from "@/lib/utils";
import { formatRelative } from "@/components/shared/ui-bits";
import { SEVERITY_EDGE, SignalChip } from "./attention-signal";

export function ProfileCoachingSignals({ studentId }: { studentId: string }) {
  const [data, setData] = useState<AttentionResponse | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let alive = true;
    dashboardApi
      .attention(studentId)
      .then((res) => {
        if (alive) {
          setData(res);
          setDone(true);
        }
      })
      .catch(() => {
        if (alive) setDone(true); // silent: the banner is supplementary
      });
    return () => {
      alive = false;
    };
  }, [studentId]);

  if (!done) return null; // no layout jump while loading — appears when ready
  const row = data?.rows.find((r) => r.studentId === studentId);
  if (!row || row.signals.length === 0) return null;

  const worst = row.signals[0]?.severity ?? "medium";

  return (
    <div
      className={cn(
        "elp-rise flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-200 border-l-4 bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-white/5",
        SEVERITY_EDGE[worst],
      )}
      role="status"
      aria-label={`Current coaching signals: ${row.signals.map((s) => s.label).join(", ")}`}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300" aria-hidden>
        <TriangleAlert className="size-4" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Needs your attention right now</p>
        <p className="text-xs text-muted-foreground">
          Live from the dashboard feed
          {row.lastAccessAt ? ` · last opened their link ${formatRelative(row.lastAccessAt)}` : " · never opened their link"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {row.signals.map((s) => (
          <SignalChip key={s.kind} signal={s} />
        ))}
      </div>
    </div>
  );
}
