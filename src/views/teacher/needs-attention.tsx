"use client";
// ============================================================================
// NeedsAttention (round 11; nudge action since round 12) — teacher dashboard
// card that answers "who needs me today?". Turns server-computed coaching
// signals (struggling accuracy, gone-quiet students, streaks at risk, due
// backlogs) into one actionable list. Rows navigate to the student profile;
// chips explain themselves via tooltips + aria-labels. Each row also carries
// a "Nudge" quick action: it mints a fresh private link (confirm first — the
// old link stops working) and copies it to the clipboard, ready to paste into
// a message to the student. Complements the leaderboard (who's on top) rather
// than repeating it.
// ============================================================================

import { useState } from "react";
import {
  CalendarClock,
  Layers,
  Send,
  ShieldAlert,
  Sparkles,
  TriangleAlert,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import { studentsApi } from "@/lib/api-client";
import type { AttentionKind, AttentionResponse, AttentionSeverity, AttentionSignal } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";

const KIND_META: Record<AttentionKind, { icon: LucideIcon; high: string; medium: string }> = {
  STRUGGLING: {
    icon: TrendingDown,
    high: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-500/30",
    medium: "",
  },
  GONE_QUIET: {
    icon: ShieldAlert,
    high: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-500/30",
    medium: "",
  },
  STREAK_AT_RISK: {
    icon: CalendarClock,
    high: "",
    medium: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-500/30",
  },
  DUE_BACKLOG: {
    icon: Layers,
    high: "",
    medium: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-500/30",
  },
};

function SignalChip({ signal }: { signal: AttentionSignal }) {
  const meta = KIND_META[signal.kind];
  const Icon = meta.icon;
  const tint = signal.severity === "high" ? meta.high : meta.medium;
  return (
    <span
      title={signal.detail}
      aria-label={signal.detail}
      className={cn(
        "elp-pop inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
        tint || "bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/10 dark:text-slate-300 dark:border-white/10",
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {signal.label}
    </span>
  );
}

const SEVERITY_EDGE: Record<AttentionSeverity, string> = {
  high: "border-l-rose-400 dark:border-l-rose-500/60",
  medium: "border-l-amber-300 dark:border-l-amber-500/50",
};

export function NeedsAttention({ data }: { data: AttentionResponse | null }) {
  const { toast } = useToast();
  const rows = data?.rows ?? [];
  const [nudgeTarget, setNudgeTarget] = useState<{ id: string; name: string } | null>(null);
  const [nudgeBusy, setNudgeBusy] = useState(false);

  const confirmNudge = async () => {
    if (!nudgeTarget) return;
    setNudgeBusy(true);
    try {
      const res = await studentsApi.token(nudgeTarget.id, "REGENERATE");
      if (res.privateToken) {
        const url = `${window.location.origin}/#/s/${res.privateToken}`;
        let copied = false;
        try {
          await navigator.clipboard.writeText(url);
          copied = true;
        } catch {
          // clipboard may be blocked (permissions/insecure context) — the new
          // link is still valid; the teacher can copy it from the profile
        }
        toast({
          title: copied ? `Fresh link copied for ${nudgeTarget.name}` : `New link generated for ${nudgeTarget.name}`,
          description: copied
            ? "Paste it into a message — their old link no longer works."
            : "Open their profile to view and copy the new link (the old one no longer works).",
        });
      }
      setNudgeTarget(null);
    } catch (err) {
      toast({ title: "Could not generate a new link", description: err instanceof Error ? err.message : "Try again from the student profile.", variant: "destructive" });
    } finally {
      setNudgeBusy(false);
    }
  };

  return (
    <Card
      className={cn(
        "mt-6 border-l-4",
        rows.length > 0 ? "border-l-rose-300 dark:border-l-rose-500/50" : "border-l-transparent",
      )}
    >
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <TriangleAlert className="size-4 text-amber-500" aria-hidden />
          Needs attention
          {rows.length > 0 && (
            <span
              className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
              aria-label={`${rows.length} students need attention`}
            >
              {rows.length}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          Coaching signals from the last {data?.days ?? 7} days — accuracy dips, quiet students, streaks at risk and review backlogs.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {rows.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-white px-4 py-3.5 dark:border-emerald-500/25 dark:from-emerald-950/40 dark:via-white/5 dark:to-white/5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300" aria-hidden>
              <Sparkles className="size-4.5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">All clear</p>
              <p className="text-xs text-muted-foreground">
                No accuracy dips, quiet stretches or backlogs right now — the class is in good shape.
              </p>
            </div>
          </div>
        ) : (
          <ul className="flex flex-col gap-2" aria-label="Students needing attention">
            {rows.map((row, i) => {
              const worst = row.signals[0]?.severity ?? "medium";
              return (
                <li key={row.studentId} className="elp-rise" style={{ animationDelay: `${i * 55}ms` }}>
                  <div
                    className={cn(
                      "group flex w-full flex-wrap items-center gap-x-1 gap-y-2 rounded-xl border border-slate-200 border-l-4 bg-white pr-1.5 transition-all duration-200 hover:shadow-md dark:border-white/10 dark:bg-white/5",
                      SEVERITY_EDGE[worst],
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/t/students/${row.studentId}`)}
                      className={cn(
                        "flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-x-3 gap-y-2 rounded-r-xl px-3.5 py-2.5 text-left transition-all duration-200 hover:-translate-y-px hover:rounded-xl hover:bg-accent",
                      )}
                      aria-label={`Open ${row.name}'s profile — ${row.signals.map((s) => s.label).join(", ")}`}
                    >
                      <span className="min-w-0 flex-1 basis-32 truncate text-sm font-semibold text-slate-800 group-hover:underline dark:text-slate-100">
                        {row.name}
                        {row.level && (
                          <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:bg-white/10 dark:text-slate-400">
                            {row.level}
                          </span>
                        )}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {row.signals.map((s) => (
                          <SignalChip key={s.kind} signal={s} />
                        ))}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNudgeTarget({ id: row.studentId, name: row.name })}
                      className="elp-pop flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-all hover:bg-emerald-50 hover:text-emerald-600 focus-visible:ring-2 focus-visible:ring-emerald-400 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-400"
                      aria-label={`Nudge ${row.name} — generate a fresh private link and copy it`}
                      title="Nudge: generate a fresh private link and copy it"
                    >
                      <Send className="size-4" aria-hidden />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      {/* Nudge confirm — minting a fresh link invalidates the old one, so it
          must be an explicit, well-explained action */}
      <AlertDialog open={nudgeTarget !== null} onOpenChange={(open) => !open && setNudgeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Generate a fresh link for {nudgeTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              A new private link is created and copied to your clipboard, ready to send. Their previous link stops
              working immediately — use this when the old one is lost or the student needs a re-engagement moment.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-10 bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={nudgeBusy}
              onClick={(e) => {
                e.preventDefault();
                void confirmNudge();
              }}
            >
              {nudgeBusy ? "Generating…" : "Generate & copy"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
