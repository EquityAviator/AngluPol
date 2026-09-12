"use client";
// ============================================================================
// ActivityTimelineTab (round 14) — per-student chronological event timeline on
// the teacher profile. Richer than the Sessions roll-up: every graded answer,
// match, shown card and lifecycle moment on one vertical rail, grouped by day.
// Cursor-paginated via the events feed (`before` + `nextCursor`), filterable
// by scope (answers only / full activity) and activity type.
// ============================================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Eye,
  Flag,
  ListRestart,
  PauseCircle,
  PlayCircle,
  Target,
  XCircle,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { eventsApi } from "@/lib/api-client";
import type { ActivityTypeValue } from "@/lib/client-types";
import { ACTIVITY_LABELS } from "@/lib/client-types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type TimelineEvent = {
  id: string;
  type: string;
  activityType: string;
  lemma: string | null;
  polish: string | null;
  correct: boolean | null;
  responseTimeMs: number | null;
  createdAt: string;
};

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

const PAGE_SIZE = 60;

/** Events worth a timeline row. ANSWER_SUBMITTED is a transport ack that
 *  always accompanies ANSWER_CORRECT/ANSWER_INCORRECT — including it would
 *  render every answer twice. Memory emits MATCH_FOUND/MATCH_FAILED instead
 *  of ANSWER_* (same "correct" flag), so they count as answers too. */
const TIMELINE_TYPES = new Set([
  "ANSWER_CORRECT",
  "ANSWER_INCORRECT",
  "MATCH_FOUND",
  "MATCH_FAILED",
  "CARD_SHOWN",
  "QUESTION_COMPLETED",
  "ACTIVITY_STARTED",
  "ACTIVITY_PAUSED",
  "ACTIVITY_RESUMED",
  "ACTIVITY_FINISHED",
]);

const ANSWER_EVENTS = new Set(["ANSWER_CORRECT", "ANSWER_INCORRECT", "MATCH_FOUND", "MATCH_FAILED"]);

function eventMeta(e: TimelineEvent): { Icon: LucideIcon; tint: string; label: string } {
  const t = e.type;
  if (t === "ANSWER_CORRECT" || t === "MATCH_FOUND")
    return { Icon: CheckCircle2, tint: "text-emerald-600 dark:text-emerald-400", label: "correct" };
  if (t === "ANSWER_INCORRECT" || t === "MATCH_FAILED")
    return { Icon: XCircle, tint: "text-rose-500 dark:text-rose-400", label: "missed" };
  if (t === "CARD_SHOWN") return { Icon: Eye, tint: "text-slate-400 dark:text-slate-500", label: "card shown" };
  if (t === "QUESTION_COMPLETED") return { Icon: Target, tint: "text-slate-400 dark:text-slate-500", label: "question completed" };
  if (t === "ACTIVITY_STARTED") return { Icon: PlayCircle, tint: "text-sky-600 dark:text-sky-400", label: "started a session" };
  if (t === "ACTIVITY_PAUSED") return { Icon: PauseCircle, tint: "text-amber-600 dark:text-amber-400", label: "paused" };
  if (t === "ACTIVITY_RESUMED") return { Icon: PlayCircle, tint: "text-sky-600 dark:text-sky-400", label: "resumed" };
  if (t === "ACTIVITY_FINISHED") return { Icon: Flag, tint: "text-violet-600 dark:text-violet-400", label: "finished a session" };
  return { Icon: Zap, tint: "text-slate-400 dark:text-slate-500", label: t.toLowerCase().replaceAll("_", " ") };
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, today)) return "Today";
  if (sameDay(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function responseLabel(ms: number | null): string | null {
  if (ms == null || ms <= 0) return null;
  return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ActivityTimelineTab({ studentId }: { studentId: string }) {
  const [scope, setScope] = useState<"answers" | "all">("answers");
  const [activity, setActivity] = useState<"all" | ActivityTypeValue>("all");
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  // bump to re-run the base query after filters change (see effect deps)
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    eventsApi
      .list({ studentId, limit: PAGE_SIZE, ...(activity !== "all" ? { activityType: activity } : {}) })
      .then((res) => {
        if (!alive) return;
        setEvents(res.events as TimelineEvent[]);
        setCursor(res.nextCursor);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [studentId, activity, epoch]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await eventsApi.list({
        studentId,
        limit: PAGE_SIZE,
        before: cursor,
        ...(activity !== "all" ? { activityType: activity } : {}),
      });
      setEvents((prev) => [...(prev ?? []), ...(res.events as TimelineEvent[])]);
      setCursor(res.nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }, [studentId, cursor, activity, loadingMore]);

  const visible = useMemo(() => {
    const base = (events ?? []).filter((e) => TIMELINE_TYPES.has(e.type));
    return scope === "answers" ? base.filter((e) => ANSWER_EVENTS.has(e.type)) : base;
  }, [events, scope]);

  const days = useMemo(() => {
    const byDay = new Map<string, TimelineEvent[]>();
    for (const e of visible) {
      const k = dayKey(e.createdAt);
      const arr = byDay.get(k) ?? [];
      arr.push(e);
      byDay.set(k, arr);
    }
    return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [visible]);

  const summary = useMemo(() => {
    const answers = visible.filter((e) => ANSWER_EVENTS.has(e.type));
    const correct = answers.filter((e) => e.correct).length;
    return { answers: answers.length, accuracy: answers.length ? Math.round((correct / answers.length) * 100) : null };
  }, [visible]);

  const hasFilters = scope !== "answers" || activity !== "all";

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Activity timeline</CardTitle>
        <CardDescription>
          Every answer, match and session moment in order — the story behind the roll-ups. Newest first.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {/* filter rail */}
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <div className="flex overflow-hidden rounded-lg border border-slate-200 dark:border-white/10" role="group" aria-label="Timeline scope">
            {(
              [
                { key: "answers", label: "Answers only" },
                { key: "all", label: "Full activity" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setScope(opt.key);
                  setEpoch((n) => n + 1);
                }}
                aria-pressed={scope === opt.key}
                className={cn(
                  "px-3 py-1.5 text-xs font-medium transition-colors",
                  scope === opt.key
                    ? "bg-emerald-600 text-white"
                    : "bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <Select
            value={activity}
            onValueChange={(v) => {
              setActivity(v as typeof activity);
              setEpoch((n) => n + 1);
            }}
          >
            <SelectTrigger className="h-9 w-44 text-xs" aria-label="Filter by activity type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All activities</SelectItem>
              {(Object.keys(ACTIVITY_LABELS) as ActivityTypeValue[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {ACTIVITY_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {summary.answers > 0 && summary.accuracy != null && (
            <span
              className={cn(
                "ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
                summary.accuracy >= 75
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                  : summary.accuracy >= 50
                    ? "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                    : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
              )}
              aria-label={`${summary.answers} answers in view, ${summary.accuracy}% correct`}
            >
              {summary.answers} answers · {summary.accuracy}% correct
            </span>
          )}
        </div>

        {loading && (
          <div className="space-y-2" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-8 animate-pulse rounded-lg bg-slate-100 dark:bg-white/10" />
            ))}
          </div>
        )}

        {error && !loading && (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-rose-600 dark:text-rose-400">Could not load the timeline.</p>
            <Button variant="outline" className="h-9" onClick={() => setEpoch((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}

        {!loading && !error && visible.length === 0 && (
          <div className="py-10 text-center">
            <ListRestart className="mx-auto size-8 text-slate-300 dark:text-slate-600" aria-hidden />
            <p className="mt-2 text-sm font-medium">Nothing on the timeline{hasFilters ? " for these filters" : " yet"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {hasFilters
                ? "Try “Answers only” or “All activities” — the student may have been practising something else."
                : "Once the student practises, their answers appear here in order."}
            </p>
          </div>
        )}

        {!loading && !error && days.length > 0 && (
          <div className="max-h-[560px] overflow-y-auto pr-1 [scrollbar-width:thin]">
            <ol className="relative space-y-5" aria-label="Learning activity timeline">
              {days.map(([key, dayEvents]) => (
                <li key={key}>
                  <div className="mb-2 flex items-center gap-2.5">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:bg-white/10 dark:text-slate-400">
                      {dayLabel(key)}
                    </span>
                    <span className="text-[11px] tabular-nums text-muted-foreground">
                      {dayEvents.length} event{dayEvents.length === 1 ? "" : "s"}
                    </span>
                    <span className="h-px flex-1 bg-gradient-to-r from-slate-200 to-transparent dark:from-white/10" aria-hidden />
                  </div>
                  <ol className="relative ml-3 space-y-0.5 border-l-2 border-slate-100 pl-5 dark:border-white/10">
                    {dayEvents.map((e) => {
                      const { Icon, tint, label } = eventMeta(e);
                      const rt = responseLabel(e.responseTimeMs);
                      return (
                        <li key={`${e.id}`} className="group relative flex items-baseline gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent/50">
                          {/* rail dot */}
                          <span
                            className={cn(
                              "absolute -left-[27px] top-2.5 flex size-4 items-center justify-center rounded-full bg-background ring-2 ring-slate-100 dark:ring-white/10",
                            )}
                            aria-hidden
                          >
                            <Icon className={cn("size-3", tint)} />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm">
                            {e.lemma ? (
                              <>
                                <span className="font-medium">{e.lemma}</span>
                                {e.polish && (
                                  <span className="ml-1.5 text-xs text-muted-foreground">— {e.polish}</span>
                                )}
                              </>
                            ) : (
                              <span className="text-muted-foreground">{label}</span>
                            )}
                            {rt && (
                              <span
                                className="ml-2 hidden text-[11px] tabular-nums text-muted-foreground sm:inline"
                                title="Response time"
                              >
                                ⏱ {rt}
                              </span>
                            )}
                          </span>
                          <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-white/10 dark:text-slate-300 md:inline-block">
                            {ACTIVITY_LABELS[e.activityType as keyof typeof ACTIVITY_LABELS] ?? e.activityType}
                          </span>
                          {e.lemma && e.correct != null && (
                            <span
                              className={cn(
                                "w-12 shrink-0 text-right text-xs font-semibold tabular-nums",
                                e.correct ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500 dark:text-rose-400",
                              )}
                            >
                              {e.correct ? "✓" : "✗"}
                            </span>
                          )}
                          <span className="w-11 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                            {timeLabel(e.createdAt)}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </li>
              ))}
            </ol>

            <div className="mt-4 flex items-center justify-center">
              {cursor ? (
                <Button variant="outline" className="h-9 min-w-40" disabled={loadingMore} onClick={() => void loadMore()}>
                  {loadingMore ? "Loading…" : "Load earlier activity"}
                </Button>
              ) : (
                visible.length >= 10 && (
                  <p className="text-xs italic text-muted-foreground">Start of the timeline — that is everything on record.</p>
                )
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
