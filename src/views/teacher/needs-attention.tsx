"use client";
// ============================================================================
// NeedsAttention (round 11; nudge since round 12; hover preview + weekend
// grace since round 13) — teacher dashboard card that answers "who needs me
// today?". Turns server-computed coaching signals (struggling accuracy,
// gone-quiet students, streaks at risk, due backlogs) into one actionable
// list. Rows navigate to the student profile; hovering a row opens an
// activity preview popover (last seen + latest graded answers, fetched
// lazily); a send button mints a fresh private link (confirm first — the old
// link stops working) and copies it to the clipboard. Complements the
// leaderboard (who's on top) rather than repeating it.
// ============================================================================

import { useEffect, useState } from "react";
import { Eye, Send, Sparkles, TriangleAlert } from "lucide-react";
import { eventsApi, studentsApi } from "@/lib/api-client";
import { ACTIVITY_LABELS } from "@/lib/client-types";
import type { AttentionResponse, AttentionSignal } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";
import { formatRelative } from "@/components/shared/ui-bits";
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
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { useToast } from "@/hooks/use-toast";
import { SEVERITY_EDGE, SignalChip, eventGlyph } from "./attention-signal";

// ---------------------------------------------------------------------------
// Hover activity preview (round 13) — lazy per-student fetch of the last few
// graded answers, so the feed answers "what have they been up to?" without
// leaving the dashboard.
// ---------------------------------------------------------------------------

type PreviewEvent = { id: string; lemma: string | null; activityType: string; correct: boolean | null; createdAt: string };

const previewCache = new Map<string, PreviewEvent[]>();

// CEFR-tinted chips for the due-backlog composition (round 14) — a compact
// "what kind of work is piling up?" readout. Emerald = foundations, amber =
// intermediate, violet = advanced; slate for senses without a CEFR level.
const CEFR_TINT: Record<string, string> = {
  A1: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-500/30",
  A2: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-500/30",
  B1: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-500/30",
  B2: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-500/30",
  C1: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-500/30",
  C2: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-500/30",
};

function ActivityPreview({
  studentId,
  lastAccessAt,
  name,
  dueComposition,
}: {
  studentId: string;
  lastAccessAt: string | null;
  name: string;
  dueComposition?: { cefr: string | null; count: number }[];
}) {
  const [events, setEvents] = useState<PreviewEvent[] | null>(previewCache.get(studentId) ?? null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    eventsApi
      .list({ studentId, limit: 30 })
      .then((res) => {
        if (!alive) return;
        // one event per graded answer — ANSWER_CORRECT/ANSWER_INCORRECT are
        // emitted exactly once per answer (SUBMITTED/QUESTION_COMPLETED carry
        // the same flag and would duplicate rows in the preview)
        const graded = res.events
          .filter((e) => e.type === "ANSWER_CORRECT" || e.type === "ANSWER_INCORRECT")
          .slice(0, 4) as PreviewEvent[];
        previewCache.set(studentId, graded);
        setEvents(graded);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [studentId]);

  return (
    <div className="w-80 space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Recent answers
      </p>
      <p className="-mt-2 text-xs text-muted-foreground">
        Last seen: {lastAccessAt ? formatRelative(lastAccessAt) : "never opened their link"}
      </p>
      {error && <p className="text-xs text-rose-600">Could not load recent activity.</p>}
      {!error && events === null && (
        <div className="space-y-1.5" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-5 animate-pulse rounded bg-slate-100 dark:bg-white/10" />
          ))}
        </div>
      )}
      {events && events.length === 0 && (
        <p className="text-xs italic text-muted-foreground">No graded answers yet — nothing to review together.</p>
      )}
      {events && events.length > 0 && (
        <ul className="space-y-1.5">
          {events.map((e) => {
            const { Icon, className } = eventGlyph("ANSWER", e.correct);
            return (
              <li key={e.id} className="elp-pop flex items-center gap-2 text-xs">
                <Icon className={cn("size-3.5 shrink-0", className)} aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium">{e.lemma ?? "—"}</span>
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-white/10 dark:text-slate-300">
                  {ACTIVITY_LABELS[e.activityType as keyof typeof ACTIVITY_LABELS] ?? e.activityType}
                </span>
                <span
                  className={cn(
                    "w-12 shrink-0 text-right font-semibold tabular-nums",
                    e.correct ? "text-emerald-600" : "text-rose-500",
                  )}
                >
                  {e.correct ? "✓ right" : "✗ miss"}
                </span>
                <span className="w-14 shrink-0 text-right text-muted-foreground">{formatRelative(e.createdAt)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {dueComposition && dueComposition.length > 0 && (
        <div className="elp-pop space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-white/10">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Backlog by level
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {dueComposition.map((b) => (
              <span
                key={b.cefr ?? "unknown"}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                  CEFR_TINT[b.cefr ?? ""] ??
                    "bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/10 dark:text-slate-300 dark:border-white/10",
                )}
              >
                {b.cefr ?? "n/a"}
                <span className="tabular-nums opacity-80">×{b.count}</span>
              </span>
            ))}
            <span className="text-[10px] text-muted-foreground">top 3 of their due words</span>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => navigate(`/teacher/students/${studentId}`)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
      >
        <Eye className="size-3.5" aria-hidden /> Open {name}&apos;s full profile
      </button>
    </div>
  );
}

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
      toast({
        title: "Could not generate a new link",
        description: err instanceof Error ? err.message : "Try again from the student profile.",
        variant: "destructive",
      });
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
          Coaching signals from the last {data?.days ?? 7} days — accuracy dips, quiet students, streaks at risk and
          review backlogs. Streak nudges pause on weekends; hover a row for recent answers and what is piling up.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {rows.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-white px-4 py-3.5 dark:border-emerald-500/25 dark:from-emerald-950/40 dark:via-white/5 dark:to-white/5">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300"
              aria-hidden
            >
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
                    <HoverCard openDelay={250} closeDelay={120}>
                      <HoverCardTrigger asChild>
                        <button
                          type="button"
                          onClick={() => navigate(`/teacher/students/${row.studentId}`)}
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
                      </HoverCardTrigger>
                      <HoverCardContent
                        side="top"
                        align="start"
                        className="w-80 border-slate-200 bg-white/95 shadow-xl backdrop-blur dark:border-white/10 dark:bg-[#182420]/95"
                      >
                        <ActivityPreview
                          studentId={row.studentId}
                          lastAccessAt={row.lastAccessAt}
                          name={row.name}
                          dueComposition={row.dueComposition}
                        />
                      </HoverCardContent>
                    </HoverCard>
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

// keep the signal type import referenced for consumers of this module's props
export type { AttentionSignal };
