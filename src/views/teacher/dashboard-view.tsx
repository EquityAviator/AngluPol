"use client";
// ============================================================================
// DashboardView — teacher landing: KPIs, learning-state pipeline, live
// sessions, recent events feed, CEFR distribution.
// ============================================================================

import { useEffect, useState } from "react";
import {
  Activity,
  BookMarked,
  CalendarDays,
  CheckCircle2,
  CircleHelp,
  ClipboardList,
  FileDown,
  Flag,
  Flame,
  Layers,
  Play,
  RadioTower,
  RefreshCw,
  Target,
  Trophy,
  Users,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { dashboardApi } from "@/lib/api-client";
import { ACTIVITY_LABELS, STATUS_COLORS, STATUS_LABELS } from "@/lib/client-types";
import type { TeacherDashboardResponse } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { LIVE_WINDOW_MINUTES, LIVE_WINDOW_MS } from "@/lib/ui-config";
import { cn } from "@/lib/utils";
import { BarList, EmptyState, ErrorBlock, LoadingBlock, StatCard, formatRelative } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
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
import { PageHeader, apiErrorMessage, useAsyncData } from "./teacher-shell";
import { ClassHeatmap } from "./class-heatmap";
import { ActivityAccuracyStrip } from "./activity-accuracy";
import { ClassLeaderboard } from "./class-leaderboard";
import { NeedsAttention } from "./needs-attention";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type DashboardData = TeacherDashboardResponse;
type Distributions = Awaited<ReturnType<typeof dashboardApi.distributions>>;

const PIPELINE: { key: string; label: string }[] = [
  { key: "ASSIGNED", label: "Assigned" },
  { key: "ENCOUNTERED", label: "Encountered" },
  { key: "LEARNING", label: "Learning" },
  { key: "REVIEWING", label: "Reviewing" },
  { key: "MASTERED", label: "Mastered" },
];

function eventIcon(type: string, correct: boolean | null): { Icon: LucideIcon; className: string } {
  const t = type.toUpperCase();
  if (t.includes("ANSWER") || t.includes("REVIEW") || t.includes("GRADE")) {
    if (correct === true) return { Icon: CheckCircle2, className: "text-emerald-600" };
    if (correct === false) return { Icon: XCircle, className: "text-rose-500" };
    return { Icon: CircleHelp, className: "text-muted-foreground" };
  }
  if (t.includes("COMPLETE") || t.includes("FINISH")) return { Icon: Flag, className: "text-teal-600" };
  if (t.includes("START") || t.includes("SESSION")) return { Icon: Play, className: "text-sky-600" };
  if (t.includes("ASSIGN")) return { Icon: ClipboardList, className: "text-violet-600" };
  return { Icon: Activity, className: "text-muted-foreground" };
}

// a session counts as "live" only if the student interacted within this window
// (shared constant — see src/lib/ui-config.ts)

function LiveSessionsCard({ data, onChanged }: { data: DashboardData | null; onChanged?: () => void }) {
  const { toast } = useToast();
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closingBusy, setClosingBusy] = useState(false);
  const sessions = data?.activeSessions ?? [];
  const now = Date.now();
  const live = sessions.filter((s) => now - new Date(s.updatedAt).getTime() < LIVE_WINDOW_MS);
  const idle = sessions.filter((s) => now - new Date(s.updatedAt).getTime() >= LIVE_WINDOW_MS);
  const liveCount = live.length;
  const closingSession = sessions.find((s) => s.id === closingId) ?? null;

  const confirmClose = async () => {
    if (!closingId) return;
    setClosingBusy(true);
    try {
      await dashboardApi.closeSession(closingId);
      toast({ title: "Session closed", description: "The student will see it as finished and can start fresh anytime." });
      setClosingId(null);
      onChanged?.();
    } catch (err) {
      toast({ title: "Could not close session", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setClosingBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <RadioTower className="size-4 text-emerald-600" aria-hidden />
          Live sessions
          {liveCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              {liveCount} live
            </span>
          )}
          {idle.length > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
              title={`No interaction for ${LIVE_WINDOW_MINUTES}+ minutes — students can resume these anytime`}
            >
              {idle.length} idle
            </span>
          )}
        </CardTitle>
        <CardDescription>
          Currently working or unfinished — idle sessions stay resumable. Hover a row and use × to close it for the
          student.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {sessions.length === 0 ? (
          <EmptyState title="No live sessions" hint="When a student starts an activity it will appear here in real time." />
        ) : (
          <ul className="max-h-96 space-y-1 overflow-y-auto">
            {[...live, ...idle].map((s) => {
              const isLive = now - new Date(s.updatedAt).getTime() < LIVE_WINDOW_MS;
              const idleMins = Math.floor((now - new Date(s.updatedAt).getTime()) / 60000);
              return (
                <li key={s.id} className="group/item flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => navigate(`/teacher/monitor/${s.id}`)}
                    className={cn(
                      "flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-lg border border-transparent px-2 py-2 text-left transition-colors hover:border-border hover:bg-accent",
                      !isLive && "opacity-70",
                    )}
                    aria-label={`Watch session of ${s.studentName}${isLive ? "" : ` (idle ${formatIdle(idleMins)})`}`}
                  >
                    {isLive ? (
                      <span className="relative flex size-2 shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                      </span>
                    ) : (
                      <span
                        className="size-2 shrink-0 rounded-full bg-slate-300"
                        title={`No activity for ${formatIdle(idleMins)}`}
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.studentName}</span>
                    <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-700">
                      {ACTIVITY_LABELS[s.type] ?? s.type}
                    </span>
                    <span className="hidden shrink-0 text-xs tabular-nums text-muted-foreground sm:inline">
                      <span className="text-emerald-600">✓ {s.correctCount}</span>{" "}
                      <span className="text-rose-500">✗ {s.incorrectCount}</span>
                    </span>
                    <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">
                      {isLive ? formatRelative(s.startedAt) : `idle ${formatIdle(idleMins)}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setClosingId(s.id)}
                    className="elp-pop flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-0 transition-all hover:bg-rose-50 hover:text-rose-600 focus-visible:opacity-100 group-hover/item:opacity-100 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                    aria-label={`Close ${s.studentName}'s ${ACTIVITY_LABELS[s.type] ?? s.type} session`}
                    title="Close this session for the student"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <AlertDialog open={closingId !== null} onOpenChange={(open) => !open && setClosingId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Close this session?</AlertDialogTitle>
              <AlertDialogDescription>
                {closingSession
                  ? `${closingSession.studentName}'s ${ACTIVITY_LABELS[closingSession.type] ?? closingSession.type} session will be marked finished. Nothing is deleted — answers and events stay on their profile — but they can't resume this run.`
                  : ""}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-10">Keep it</AlertDialogCancel>
              <AlertDialogAction
                className="h-10 bg-rose-600 text-white hover:bg-rose-700"
                disabled={closingBusy}
                onClick={(e) => {
                  e.preventDefault();
                  void confirmClose();
                }}
              >
                {closingBusy ? "Closing…" : "Close session"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}

function formatIdle(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function RecentEventsCard({ data }: { data: DashboardData | null }) {
  const events = data?.recentEvents ?? [];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Recent events</CardTitle>
        <CardDescription>Latest learning activity across all students.</CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        {events.length === 0 ? (
          <EmptyState title="No events yet" hint="Events appear as soon as students start practicing." />
        ) : (
          <ul className="max-h-96 space-y-1 overflow-y-auto">
            {events.map((e) => {
              const { Icon, className } = eventIcon(e.type, e.correct);
              return (
                <li
                  key={e.id}
                  className="flex min-h-10 items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-accent"
                >
                  <Icon className={cn("size-4 shrink-0", className)} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    <span className="font-medium">{e.studentName}</span>
                    {e.lemma && <span className="text-muted-foreground"> · {e.lemma}</span>}
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      · {ACTIVITY_LABELS[(e.activityType as keyof typeof ACTIVITY_LABELS)] ?? e.activityType}
                    </span>
                  </span>
                  {e.correct !== null && (
                    <span
                      className={cn(
                        "shrink-0 text-xs font-medium",
                        e.correct ? "text-emerald-600" : "text-rose-500",
                      )}
                    >
                      {e.correct ? "correct" : "incorrect"}
                    </span>
                  )}
                  <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">
                    {formatRelative(e.createdAt)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export default function DashboardView() {
  const dashboard = useAsyncData(async () => {
    const [overview, dist, heat, board, attention] = await Promise.all([
      dashboardApi.overview(),
      dashboardApi.distributions(),
      dashboardApi.heatmap(7),
      dashboardApi.leaderboard(7),
      dashboardApi.attention(),
    ]);
    return { overview, dist, heat, board, attention };
  }, []);

  // light auto-refresh so the landing page stays fresh
  const [, setClock] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setClock((c) => c + 1), 15000);
    return () => clearInterval(t);
  }, []);

  if (dashboard.loading && !dashboard.data) return <LoadingBlock label="Loading dashboard…" />;
  if (dashboard.error && !dashboard.data) {
    return <ErrorBlock message={dashboard.error} onRetry={dashboard.reload} />;
  }

  const d = dashboard.data?.overview ?? null;
  const cefr = dashboard.data?.dist.cefr ?? [];
  const activeAssignments =
    Object.entries(d?.assignments ?? {})
      .filter(([k]) => k === "ASSIGNED" || k === "IN_PROGRESS")
      .reduce((sum, [, v]) => sum + v, 0) || 0;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="Overview of your students, vocabulary pipeline and live activity."
        action={
          <Button
            variant="outline"
            onClick={dashboard.reload}
            className="h-10 gap-2"
            aria-label="Refresh dashboard"
          >
            <RefreshCw className={cn("size-4", dashboard.loading && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      {/* KPI row — staggered entrance (reduced-motion users get the plain row) */}
      <div
        className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5 [&>*]:elp-rise [&>*:nth-child(2)]:[animation-delay:55ms] [&>*:nth-child(3)]:[animation-delay:110ms] [&>*:nth-child(4)]:[animation-delay:165ms] [&>*:nth-child(5)]:[animation-delay:220ms]"
      >
        <StatCard
          label="Students"
          value={d?.students.total ?? "—"}
          hint={`${d?.students.activeLastWeek ?? 0} active last 7 days`}
          icon={Users}
        />
        <StatCard
          label="Due today"
          value={d?.dueToday ?? "—"}
          hint="reviews scheduled for today"
          accent={cn((d?.dueToday ?? 0) > 0 && "text-amber-600")}
          icon={Target}
          iconTint="bg-amber-50 text-amber-600"
        />
        <StatCard
          label="Answers (24h)"
          value={d?.activity.answers24h ?? "—"}
          hint={
            d?.activity.accuracy24h != null ? `${d.activity.accuracy24h}% accuracy` : "no answers yet"
          }
          icon={Activity}
          iconTint="bg-teal-50 text-teal-600"
        />
        <StatCard
          label="Vocabulary"
          value={d?.vocabulary.activeSenses ?? "—"}
          hint={`${d?.vocabulary.words ?? 0} words · ${d?.vocabulary.totalSessions ?? 0} sessions`}
          icon={Layers}
          iconTint="bg-violet-50 text-violet-600"
        />
        <StatCard label="Active assignments" value={activeAssignments} hint="assigned or in progress" icon={ClipboardList} iconTint="bg-rose-50 text-rose-600" />
      </div>

      {/* Needs attention — coaching signals above the raw activity views */}
      <NeedsAttention data={dashboard.data?.attention ?? null} />

      {/* Class activity heatmap */}
      <Card className="mt-6">
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <Flame className="size-4 text-amber-500" aria-hidden />
            Class activity — last 7 days
          </CardTitle>
          <CardDescription>
            Answers per student per day. Spot quiet streaks early and celebrate the busy ones.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <ClassHeatmap
            days={dashboard.data?.heat.days ?? []}
            students={dashboard.data?.heat.students ?? []}
          />
          <ActivityAccuracyStrip rows={dashboard.data?.heat.byActivity ?? []} />
        </CardContent>
      </Card>

      {/* Learning-state pipeline */}
      <Card className="mt-6">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <BookMarked className="size-4 text-emerald-600" aria-hidden />
            Learning-state pipeline
          </CardTitle>
          <CardDescription>How many word meanings currently sit in each learning state.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="flex flex-wrap items-center gap-2">
            {PIPELINE.map((p, i) => (
              <span key={p.key} className="flex items-center gap-2">
                {i > 0 && <span className="text-xs text-slate-400" aria-hidden>→</span>}
                <span
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                    STATUS_COLORS[p.key],
                  )}
                >
                  <span className="font-semibold tabular-nums">{d?.learningStates[p.key.toLowerCase() as keyof TeacherDashboardResponse["learningStates"]] ?? 0}</span>
                  <span className="text-xs">{STATUS_LABELS[p.key]}</span>
                </span>
              </span>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Live sessions + recent events — [&>*]:min-w-0 lets grid tracks shrink
          below the rows' intrinsic min-content on narrow screens (375px QA fix) */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <LiveSessionsCard data={d} onChanged={dashboard.reload} />
        <RecentEventsCard data={d} />
      </div>

      {/* Class leaderboard (teacher-only ranking) */}
      <Card className="mt-6">
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <Trophy className="size-4 text-amber-500" aria-hidden />
            Class leaderboard — last 7 days
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto h-8 gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:border-emerald-500/40 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                  aria-label="Download class digest as CSV"
                  title="One CSV per student: answers, accuracy, sessions, XP, streak, pipeline, due load and badges — plus a class totals row"
                >
                  <FileDown className="size-3.5" aria-hidden />
                  Digest CSV
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="flex items-center gap-2 text-xs text-muted-foreground">
                  <CalendarDays className="size-3.5" aria-hidden />
                  Digest window
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => window.open(dashboardApi.digestUrl(7), "_blank")}
                  className="gap-2"
                  aria-label="Download digest covering the last 7 days"
                >
                  Last 7 days <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">weekly</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => window.open(dashboardApi.digestUrl(14), "_blank")}
                  className="gap-2"
                  aria-label="Download digest covering the last 14 days"
                >
                  Last 14 days <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">biweekly</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => window.open(dashboardApi.digestUrl(30), "_blank")}
                  className="gap-2"
                  aria-label="Download digest covering the last 30 days"
                >
                  Last 30 days <span className="ml-auto text-[10px] uppercase tracking-wide text-muted-foreground">monthly</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </CardTitle>
          <CardDescription>
            Who is putting in the work. Ranked by answers; teacher-only ranking — students never see it.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <ClassLeaderboard rows={dashboard.data?.board.rows ?? []} days={dashboard.data?.board.days ?? 7} />
        </CardContent>
      </Card>

      {/* CEFR distribution */}
      <Card className="mt-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">CEFR distribution</CardTitle>
          <CardDescription>Master vocabulary by CEFR level.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <BarList items={cefr.map((c) => ({ label: c.key, value: c.count }))} />
        </CardContent>
      </Card>
    </div>
  );
}
