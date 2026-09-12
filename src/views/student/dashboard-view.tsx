"use client";
// ============================================================================
// DashboardView — learner-centric home (spec req 30): due review, assignments,
// quick-practice setup dialog, progress + encouragement. Fully responsive,
// touch targets ≥44px. UI in English; Polish stays visible in word content.
// ============================================================================

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { EmptyState, ForecastChart, formatRelative, ProgressBar, StatusBadge } from "@/components/shared/ui-bits";
import { AchievementsCard } from "./achievements-card";
import { TrainingMix } from "./training-mix";
import { ACTIVITY_LABELS, type ActivityTypeValue, type StudentDashboard } from "@/lib/client-types";
import {
  AlarmClock,
  ArrowRight,
  BookOpenCheck,
  CalendarDays,
  CheckCheck,
  ClipboardList,
  Flame,
  Layers,
  Lightbulb,
  PenLine,
  Play,
  Puzzle,
  Sparkles,
  Trophy,
  Zap,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PracticeScope = "DUE" | "ASSIGNED" | "LEARNING" | "ALL_MINE" | "FILTERS";

export interface PracticeConfig {
  activityType: ActivityTypeValue;
  scope: PracticeScope;
  cefr?: string[];
  itemCount?: number;
  pairCount?: number;
}

interface DashboardViewProps {
  data: StudentDashboard;
  starting: boolean;
  onStartAssignment: (assignmentId: string) => void;
  onStartReview: () => void;
  onStartPractice: (cfg: PracticeConfig) => void;
  onOpenWords: () => void;
  onResumeSession: (sessionId: string) => void;
}

// ---------------------------------------------------------------------------
// Activity cards
// ---------------------------------------------------------------------------

const PRACTICE_ACTIVITIES: {
  type: ActivityTypeValue;
  tagline: string;
  icon: React.ComponentType<{ className?: string }>;
  ring: string;
  chip: string;
}[] = [
  {
    type: "FLASHCARDS",
    tagline: "Flip cards and rate how well you knew each word.",
    icon: Layers,
    ring: "bg-emerald-100 text-emerald-700",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  {
    type: "MEMORY",
    tagline: "Match English words with their Polish meanings.",
    icon: Puzzle,
    ring: "bg-amber-100 text-amber-700",
    chip: "border-amber-200 bg-amber-50 text-amber-800",
  },
  {
    type: "QUIZ",
    tagline: "Pick the right meaning out of four options.",
    icon: BookOpenCheck,
    ring: "bg-violet-100 text-violet-700",
    chip: "border-violet-200 bg-violet-50 text-violet-800",
  },
  {
    type: "FILL_BLANK",
    tagline: "Type the missing word in a real sentence.",
    icon: PenLine,
    ring: "bg-rose-100 text-rose-700",
    chip: "border-rose-200 bg-rose-50 text-rose-800",
  },
];

// ---------------------------------------------------------------------------
// Practice setup dialog (scope + size)
// ---------------------------------------------------------------------------

const SCOPE_OPTIONS: { key: PracticeScope; label: string; hint: string }[] = [
  { key: "DUE", label: "Due now", hint: "Words scheduled for review today" },
  { key: "ASSIGNED", label: "Assigned & new", hint: "Words your teacher gave you" },
  { key: "LEARNING", label: "Learning", hint: "Words you are still learning" },
  { key: "ALL_MINE", label: "All my words", hint: "Everything in your collection" },
  { key: "FILTERS", label: "By level (CEFR)", hint: "Pick one or more levels" },
];

// which live count drives each scope chip (null = filter-driven, no badge)
const SCOPE_COUNT_KEY: Record<PracticeScope, keyof ScopeCounts | null> = {
  DUE: "due",
  ASSIGNED: "assigned",
  LEARNING: "learning",
  ALL_MINE: "all",
  FILTERS: null,
};

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const ITEM_SIZE = { min: 6, max: 20, default: 10 };
const PAIR_SIZE = { min: 4, max: 10, default: 6 };

export interface ScopeCounts {
  due: number;
  assigned: number;
  learning: number;
  all: number;
}

function PracticeSetupDialog({
  activityType,
  open,
  onOpenChange,
  onConfirm,
  starting,
  scopeCounts,
}: {
  activityType: ActivityTypeValue;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (cfg: PracticeConfig) => void;
  starting: boolean;
  scopeCounts: ScopeCounts;
}) {
  const isMemory = activityType === "MEMORY";
  // open on the first scope that actually has words — avoids dead-end defaults
  const firstNonEmpty =
    SCOPE_OPTIONS.find((o) => {
      const k = SCOPE_COUNT_KEY[o.key];
      return k === null ? true : scopeCounts[k] > 0;
    })?.key ?? "ALL_MINE";
  const [scope, setScope] = useState<PracticeScope>(firstNonEmpty);
  const [cefr, setCefr] = useState<string[]>([]);
  const [size, setSize] = useState<number>(isMemory ? PAIR_SIZE.default : ITEM_SIZE.default);

  const scopeCount = SCOPE_COUNT_KEY[scope] ? scopeCounts[SCOPE_COUNT_KEY[scope] as keyof ScopeCounts] : null;
  const scopeEmpty = scopeCount === 0 || (scope === "FILTERS" && cefr.length === 0);

  function toggleCefr(level: string) {
    setCefr((prev) => (prev.includes(level) ? prev.filter((c) => c !== level) : [...prev, level]));
  }

  function confirm() {
    onConfirm({
      activityType,
      scope,
      ...(scope === "FILTERS" ? { cefr } : {}),
      ...(isMemory ? { pairCount: size } : { itemCount: size }),
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Practice {ACTIVITY_LABELS[activityType]}</DialogTitle>
          <DialogDescription>Choose which words to practice and how many.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div>
            <p className="mb-2 text-sm font-medium">Which words?</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Word scope">
              {SCOPE_OPTIONS.map((opt) => {
                const countKey = SCOPE_COUNT_KEY[opt.key];
                const count = countKey ? scopeCounts[countKey] : null;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="radio"
                    aria-checked={scope === opt.key}
                    title={opt.hint}
                    onClick={() => setScope(opt.key)}
                    className={cn(
                      "inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors",
                      scope === opt.key
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                        : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50",
                    )}
                  >
                    {opt.label}
                    {count !== null && (
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none",
                          scope === opt.key ? "bg-white/25 text-white" : "bg-emerald-100 text-emerald-800",
                        )}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {scopeEmpty ? (
              <p
                className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-800"
                role="status"
              >
                <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {scope === "FILTERS"
                  ? "Pick at least one CEFR level above."
                  : scope === "DUE"
                    ? "Nothing is due right now — pick another group of words."
                    : "No words in this group yet — pick another one."}
              </p>
            ) : (
              scopeCount !== null && (
                <p className="mt-2.5 text-xs text-muted-foreground" role="status">
                  {scopeCount} {scopeCount === 1 ? "word" : "words"} ready in this group.
                </p>
              )
            )}
          </div>

          {scope === "FILTERS" && (
            <div>
              <p className="mb-2 text-sm font-medium">CEFR level</p>
              <div className="flex flex-wrap gap-2" aria-label="CEFR levels">
                {CEFR_LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={cefr.includes(level)}
                    onClick={() => toggleCefr(level)}
                    className={cn(
                      "min-h-[44px] min-w-[52px] rounded-lg border px-3 text-sm font-semibold transition-colors",
                      cefr.includes(level)
                        ? "border-emerald-600 bg-emerald-100 text-emerald-900"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                    )}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium">{isMemory ? "Pairs of cards" : "How many items?"}</p>
              <span
                className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-sm font-bold tabular-nums text-emerald-800"
                aria-live="polite"
              >
                {size}
              </span>
            </div>
            <Slider
              value={[size]}
              onValueChange={(v) => {
                const n = v[0];
                if (typeof n === "number") setSize(n);
              }}
              min={isMemory ? PAIR_SIZE.min : ITEM_SIZE.min}
              max={isMemory ? PAIR_SIZE.max : ITEM_SIZE.max}
              step={1}
              aria-label={isMemory ? "Number of card pairs" : "Number of items"}
              aria-valuetext={`${size} ${isMemory ? "pairs" : "items"}`}
              className="py-2"
            />
            <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted-foreground">
              <span>{isMemory ? PAIR_SIZE.min : ITEM_SIZE.min}</span>
              <span>{isMemory ? PAIR_SIZE.max : ITEM_SIZE.max}</span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="min-h-11 bg-emerald-600 hover:bg-emerald-700"
            disabled={scopeEmpty || starting}
            onClick={confirm}
          >
            Start practice
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export default function DashboardView({
  data,
  starting,
  onStartAssignment,
  onStartReview,
  onStartPractice,
  onOpenWords,
  onResumeSession,
}: DashboardViewProps) {
  const [dialogType, setDialogType] = useState<ActivityTypeValue | null>(null);
  const firstName = data.student.name.split(" ")[0] || data.student.name;
  const openAssignments = data.assignments.filter((a) => a.status !== "COMPLETED" && a.status !== "CANCELLED");
  const masteredTotal = data.progress.mastered;

  const dueSoon = data.assignments.some(
    (a) => a.dueAt && new Date(a.dueAt).getTime() - Date.now() < 24 * 3600 * 1000 && a.status !== "COMPLETED",
  );

  return (
    <div className="space-y-6">
      {/* greeting */}
      <section aria-labelledby="greeting">
        <h1 id="greeting" className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Hi, {firstName}! <span aria-hidden="true">👋</span>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground sm:text-base">
          Ready to grow your English? Little and often beats marathons.
        </p>
      </section>

      {/* gamification strip — level ring, XP progress, study streak */}
      <section aria-label="Your level and streak">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:gap-5 sm:p-5">
          {/* level medallion — conic-gradient XP ring (progress visible at a glance) */}
          <div className="flex items-center gap-3">
            {(() => {
              const xpPct = Math.min(100, Math.round((data.gamification.xpIntoLevel / data.gamification.xpForNextLevel) * 100));
              return (
                <div
                  className="flex size-16 shrink-0 items-center justify-center rounded-full shadow-md"
                  style={{ background: `conic-gradient(#f59e0b ${xpPct}%, var(--xp-ring-track, #f1f5f9) ${xpPct}%)` }}
                  role="img"
                  aria-label={`Level ${data.gamification.level} — ${xpPct}% of the way to level ${data.gamification.level + 1}`}
                >
                  <div className="relative flex size-[54px] items-center justify-center rounded-full bg-white shadow-inner">
                    <Zap className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-[17px] text-amber-400" fill="currentColor" aria-hidden />
                    <span className="mt-1.5 text-xl font-extrabold tabular-nums text-slate-900">{data.gamification.level}</span>
                  </div>
                </div>
              );
            })()}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900">{data.gamification.levelTitle}</p>
              <p className="text-xs text-muted-foreground tabular-nums">
                {data.gamification.xp} XP total
              </p>
            </div>
          </div>

          {/* XP progress to next level */}
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
              <span>Level {data.gamification.level}</span>
              <span className="tabular-nums">
                {data.gamification.xpIntoLevel}/{data.gamification.xpForNextLevel} XP to level {data.gamification.level + 1}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={data.gamification.xpIntoLevel} aria-valuemin={0} aria-valuemax={data.gamification.xpForNextLevel} aria-label="Progress to next level">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-[width] duration-700 ease-out"
                style={{ width: `${Math.min(100, Math.round((data.gamification.xpIntoLevel / data.gamification.xpForNextLevel) * 100))}%` }}
              />
            </div>
          </div>

          {/* streak flame */}
          <div
            className={cn(
              "flex shrink-0 items-center gap-2.5 rounded-xl border px-3.5 py-2.5",
              data.gamification.studiedToday
                ? "border-orange-200 bg-orange-50"
                : "border-slate-200 bg-slate-50",
            )}
            title={data.gamification.studiedToday ? "You already studied today — streak safe!" : "Complete a session today to keep the streak"}
          >
            <Flame
              className={cn(
                "h-6 w-6",
                data.gamification.studiedToday ? "text-orange-500" : "text-slate-400",
              )}
              aria-hidden="true"
            />
            <div>
              <p className={cn("text-lg font-extrabold leading-none tabular-nums", data.gamification.studiedToday ? "text-orange-600" : "text-slate-600")}>
                {data.gamification.streakDays}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                day streak{data.gamification.studiedToday ? " ✓" : ""}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* achievements — milestone badges (server-computed in core) */}
      {data.achievements.length > 0 && <AchievementsCard achievements={data.achievements} />}

      {/* training mix — per-activity accuracy ("your strongest activity") */}
      <section aria-label="Your training mix">
        <TrainingMix rows={data.byActivity ?? []} />
      </section>

      {/* due for review — prominent */}
      {data.dueCount > 0 ? (
        <section aria-labelledby="due-review">
          <Card className="overflow-hidden border-emerald-700/20 bg-gradient-to-br from-emerald-600 to-emerald-700 text-white shadow-lg">
            <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-white/15 backdrop-blur-sm">
                  <span className="text-3xl font-bold leading-none tabular-nums">{data.dueCount}</span>
                  <span className="text-[10px] font-medium uppercase tracking-wide text-emerald-100">due</span>
                </div>
                <div>
                  <h2 id="due-review" className="text-lg font-semibold">Due for review</h2>
                  <p className="text-sm text-emerald-100">
                    {data.nextDueAt
                      ? `Next word was due ${formatRelative(data.nextDueAt)}`
                      : "Your memory fades fast — bring them back!"}
                  </p>
                </div>
              </div>
              <Button
                size="lg"
                className="min-h-[48px] bg-white font-semibold text-emerald-800 shadow-sm hover:bg-emerald-50"
                onClick={onStartReview}
                disabled={starting}
              >
                <AlarmClock className="h-5 w-5" />
                Start review session
              </Button>
            </CardContent>
          </Card>
        </section>
      ) : (
        <section aria-label="Review status">
          <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <CheckCheck className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <p>
              <span className="font-semibold">All caught up!</span> Nothing is due for review right now — great job.
            </p>
          </div>
        </section>
      )}

      {/* your week ahead — review forecast */}
      {data.forecast?.length > 0 && (
        <section aria-labelledby="week-ahead">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle id="week-ahead" className="flex items-center gap-2 text-base">
                <CalendarDays className="h-5 w-5 text-teal-600" aria-hidden="true" />
                Your week ahead
                <span className="ml-auto text-xs font-normal text-muted-foreground">reviews planned by FSRS</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ForecastChart data={data.forecast} />
              <p className="mt-2 text-center text-xs text-muted-foreground">
                Words come back right before you&apos;d forget them — short sessions on busy days keep the plan on track.
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {/* my assignments */}
      <section aria-labelledby="assignments">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle id="assignments" className="flex items-center gap-2 text-base">
              <ClipboardList className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              My assignments
              {dueSoon && openAssignments.length > 0 && (
                <span className="ml-auto rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                  due soon
                </span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {data.assignments.length === 0 ? (
              <EmptyState
                title="No assignments right now"
                hint="When your teacher sends you an activity, it will appear here."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.assignments.map((a) => {
                  const dueMs = a.dueAt ? new Date(a.dueAt).getTime() - Date.now() : null;
                  const urgent = dueMs !== null && dueMs < 24 * 3600 * 1000;
                  const done = a.status === "COMPLETED";
                  return (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 py-3 sm:flex-nowrap sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-900">{a.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                            {ACTIVITY_LABELS[a.type]}
                          </span>
                          {a.dueAt && (
                            <span
                              className={cn(
                                "text-xs",
                                done
                                  ? "text-muted-foreground"
                                  : urgent
                                    ? "font-semibold text-rose-600"
                                    : "text-muted-foreground",
                              )}
                            >
                              {done ? "was due" : "due"} {formatRelative(a.dueAt)}
                            </span>
                          )}
                          {done && (
                            <span className="text-xs font-medium text-emerald-700">
                              {a.status.toLowerCase()}
                            </span>
                          )}
                        </div>
                      </div>
                      {done ? (
                        <span className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-50 px-3 text-sm font-medium text-emerald-700">
                          <CheckCheck className="h-4 w-4" aria-hidden="true" /> Done
                        </span>
                      ) : (
                        <Button
                          className="min-h-[44px] bg-emerald-600 hover:bg-emerald-700"
                          onClick={() => onStartAssignment(a.id)}
                          disabled={starting}
                          aria-label={`Start assignment ${a.title}`}
                        >
                          Start
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {/* quick practice */}
      <section aria-labelledby="quick-practice">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="quick-practice" className="text-lg font-bold tracking-tight text-slate-900">
            Quick practice
          </h2>
          <button
            type="button"
            onClick={onOpenWords}
            className="text-sm font-medium text-emerald-700 underline-offset-4 hover:underline"
          >
            See my words →
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PRACTICE_ACTIVITIES.map((act) => (
            <button
              key={act.type}
              type="button"
              onClick={() => setDialogType(act.type)}
              disabled={starting}
              className="group flex min-h-[44px] items-start gap-3 rounded-xl border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-60"
              aria-label={`Practice setup for ${ACTIVITY_LABELS[act.type]}`}
            >
              <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", act.ring)}>
                <act.icon className="h-6 w-6" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">{ACTIVITY_LABELS[act.type]}</span>
                  <span className={cn("rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", act.chip)}>
                    practice
                  </span>
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{act.tagline}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* progress */}
      <section aria-labelledby="progress">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle id="progress" className="flex items-center gap-2 text-base">
              <Trophy className="h-5 w-5 text-amber-500" aria-hidden="true" />
              Your progress
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5 text-sm font-medium text-teal-800">
                {data.progress.learning} learning
              </span>
              <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-sm font-medium text-violet-800">
                {data.progress.reviewing} reviewing
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800">
                {data.progress.mastered} mastered
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-600">
                {data.progress.totalActive} words total
              </span>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Mastered so far</span>
                <span className="font-semibold tabular-nums text-emerald-700">{data.progress.masteredPct}%</span>
              </div>
              <ProgressBar value={data.progress.masteredPct} className="h-2.5" />
            </div>

            {data.recentSessions.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium">Recent sessions</p>
                <ul className="space-y-1.5">
                  {data.recentSessions.slice(0, 5).map((s) => {
                    const resumable = s.status === "ACTIVE" || s.status === "PAUSED";
                    return (
                      <li
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2 text-sm"
                      >
                        <span className="font-medium text-slate-700">{ACTIVITY_LABELS[s.type]}</span>
                        <span className="text-xs text-muted-foreground">{formatRelative(s.startedAt)}</span>
                        {s.score !== null ? (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
                              s.score >= 80
                                ? "bg-emerald-100 text-emerald-800"
                                : s.score >= 50
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-rose-100 text-rose-700",
                            )}
                          >
                            {Math.round(s.score)}%
                          </span>
                        ) : resumable ? (
                          <button
                            type="button"
                            onClick={() => onResumeSession(s.id)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                            aria-label={`Resume ${ACTIVITY_LABELS[s.type]} session`}
                          >
                            <Play className="h-3 w-3" aria-hidden="true" /> Resume
                          </button>
                        ) : (
                          <StatusBadge status={s.status} />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* encouragement */}
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" aria-hidden="true" />
              <p className="text-sm text-amber-900">
                {data.dueCount === 0
                  ? "Perfect timing — you reviewed everything due. Come back tomorrow for a stronger memory!"
                  : masteredTotal > 0
                    ? `You've already mastered ${masteredTotal} ${masteredTotal === 1 ? "word" : "words"}. Keep the streak alive!`
                    : "Every card you flip makes the next one easier. Start with a short session!"}
              </p>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
              Tip: short daily sessions (10–15 items) beat one long weekly cram.
            </p>
          </CardContent>
        </Card>
      </section>

      {/* practice setup dialog */}
      {dialogType && (
        <PracticeSetupDialog
          activityType={dialogType}
          open
          onOpenChange={(open) => {
            if (!open) setDialogType(null);
          }}
          onConfirm={(cfg) => {
            setDialogType(null);
            onStartPractice(cfg);
          }}
          starting={starting}
          scopeCounts={data.scopeCounts}
        />
      )}
    </div>
  );
}
