"use client";
// ============================================================================
// SessionComplete — end-of-session summary shown after studentApi.complete.
//   • score %, correct/incorrect counts, per-activity summary
//   • learning-state change highlights
//   • CSS-only confetti for ≥80% (no dependency, reduced-motion aware)
//   • buttons: back to dashboard / practice again (same type + size)
// ============================================================================

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { getStudentToken, studentApi } from "@/lib/api-client";
import { navigate } from "@/lib/hash-router";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ACTIVITY_LABELS, type ActivityTypeValue, type SessionAward } from "@/lib/client-types";
import { Brain, Check, Flame, Home, PartyPopper, RotateCcw, Sparkles, TrendingUp, X, Zap } from "lucide-react";

export interface SessionCompleteInfo {
  type: ActivityTypeValue;
  title: string;
  /** 0..100 for graded activities; raw points for MEMORY */
  score: number | null;
  correctCount: number;
  incorrectCount: number;
  total: number;
  stateChanges: number;
  config: Record<string, unknown>;
  /** XP/streak award granted for this completion (null when none/already completed) */
  award: SessionAward | null;
}

const CONFETTI_COLORS = ["#059669", "#10b981", "#f59e0b", "#fbbf24", "#f43f5e", "#8b5cf6"];

const COMPLETE_CSS = `
@keyframes elp-confetti-fall {
  0% { transform: translateY(-8vh) rotate(0deg); opacity: 1; }
  100% { transform: translateY(108vh) rotate(680deg); opacity: 0.1; }
}
.confetti-piece { position: fixed; top: -6vh; width: 10px; height: 15px; border-radius: 2px; z-index: 70; pointer-events: none; animation: elp-confetti-fall linear forwards; }
@media (prefers-reduced-motion: reduce) {
  .confetti-piece { display: none !important; }
}
`;

function ScoreRing({ pct, label }: { pct: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  const color = clamped >= 80 ? "#059669" : clamped >= 50 ? "#f59e0b" : "#f43f5e";
  return (
    <div className="relative mx-auto h-32 w-32" role="img" aria-label={`Score ${clamped} percent`}>
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle cx="64" cy="64" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="12" />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold tabular-nums text-slate-900">{clamped}</span>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
      </div>
    </div>
  );
}

export default function SessionComplete({ info }: { info: SessionCompleteInfo }) {
  const { toast } = useToast();
  const [againBusy, setAgainBusy] = useState(false);

  const answered = info.correctCount + info.incorrectCount;
  const pct = answered > 0 ? Math.round((info.correctCount / answered) * 100) : 0;
  const celebrate = pct >= 80 && answered > 0;
  const isMemory = info.type === "MEMORY";

  const confetti = useMemo(
    () =>
      celebrate
        ? Array.from({ length: 36 }, (_, i) => ({
            id: i,
            left: Math.round((i * 37 + 11) % 100),
            duration: 2.4 + ((i * 13) % 20) / 10,
            delay: ((i * 7) % 18) / 10,
            color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          }))
        : [],
    [celebrate],
  );

  async function practiceAgain() {
    if (againBusy) return;
    setAgainBusy(true);
    try {
      const itemCount = typeof info.config.itemCount === "number" ? info.config.itemCount : undefined;
      const pairCount = typeof info.config.pairCount === "number" ? info.config.pairCount : undefined;
      const res = await studentApi.createSession({
        kind: "SELF_PRACTICE",
        activityType: info.type,
        scope: "ALL_MINE",
        ...(info.type === "MEMORY" ? { pairCount: pairCount ?? 6 } : { itemCount: itemCount ?? 10 }),
      });
      navigate(`/s/activity/${res.sessionId}`);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Couldn't start another round",
        description: err instanceof Error ? err.message : "Please try again from the dashboard.",
      });
      setAgainBusy(false);
    }
  }

  function backToDashboard() {
    const token = getStudentToken();
    if (token) navigate(`/s/${token}`);
    else navigate("/");
  }

  return (
    <div className="relative mx-auto max-w-xl py-6">
      <style>{COMPLETE_CSS}</style>

      {confetti.map((c) => (
        <span
          key={c.id}
          className="confetti-piece"
          style={{
            left: `${c.left}%`,
            backgroundColor: c.color,
            animationDuration: `${c.duration}s`,
            animationDelay: `${c.delay}s`,
          }}
          aria-hidden="true"
        />
      ))}

      <div className="rounded-2xl border bg-white p-6 text-center shadow-lg sm:p-8">
        <div
          className={cn(
            "mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl",
            celebrate ? "bg-amber-100 text-amber-600" : "bg-emerald-100 text-emerald-700",
          )}
        >
          {celebrate ? <PartyPopper className="h-7 w-7" aria-hidden="true" /> : <Brain className="h-7 w-7" aria-hidden="true" />}
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {celebrate ? "Fantastic work!" : "Session complete!"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {info.title} · {ACTIVITY_LABELS[info.type]}
        </p>

        <div className="mt-5">
          <ScoreRing pct={pct} label={isMemory ? "% matched" : "% correct"} />
          {isMemory && info.score !== null && (
            <p className="mt-2 text-sm font-medium text-emerald-700">
              {Math.round(info.score)} points earned
            </p>
          )}
        </div>

        {/* counts */}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3">
            <p className="flex items-center justify-center gap-1.5 text-2xl font-bold tabular-nums text-emerald-700">
              <Check className="h-5 w-5" aria-hidden="true" />
              {info.correctCount}
            </p>
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-700/70">
              {isMemory ? "pairs matched" : "correct"}
            </p>
          </div>
          <div className="rounded-xl border border-rose-100 bg-rose-50 px-4 py-3">
            <p className="flex items-center justify-center gap-1.5 text-2xl font-bold tabular-nums text-rose-700">
              <X className="h-5 w-5" aria-hidden="true" />
              {info.incorrectCount}
            </p>
            <p className="text-xs font-medium uppercase tracking-wide text-rose-700/70">
              {isMemory ? "pairs missed" : "incorrect"}
            </p>
          </div>
        </div>

        {/* XP + streak award */}
        {info.award && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-center gap-2 rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 px-4 py-3 text-sm text-amber-900">
              <Zap className="h-4 w-4 shrink-0 text-amber-500" fill="currentColor" aria-hidden="true" />
              <span>
                <span className="font-bold">+{info.award.xpEarned} XP</span> · {info.award.xpTotal} XP total · Level {info.award.level} ({info.award.levelTitle})
              </span>
            </div>
            {info.award.levelUp && (
              <div className="elp-pop flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-100 px-4 py-2.5 text-sm font-bold text-amber-900">
                <PartyPopper className="h-4 w-4 shrink-0" aria-hidden="true" /> Level up! You reached Level {info.award.level} — {info.award.levelTitle}!
              </div>
            )}
            <div
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm",
                info.award.streakIncreased ? "border-orange-200 bg-orange-50 text-orange-900" : "border-slate-200 bg-slate-50 text-slate-600",
              )}
            >
              <Flame className={cn("h-4 w-4 shrink-0", info.award.streakIncreased ? "text-orange-500" : "text-slate-400")} aria-hidden="true" />
              <span>
                {info.award.streakIncreased
                  ? `Streak extended — ${info.award.streakDays} ${info.award.streakDays === 1 ? "day" : "days"} in a row!`
                  : `Current streak: ${info.award.streakDays} ${info.award.streakDays === 1 ? "day" : "days"} — come back tomorrow to grow it.`}
              </span>
            </div>
          </div>
        )}

        {/* state changes */}
        <div className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-900">
          <TrendingUp className="h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" />
          {info.stateChanges > 0 ? (
            <span>
              <span className="font-bold">{info.stateChanges}</span> {info.stateChanges === 1 ? "word moved" : "words moved"} forward in your memory —
              reviews were scheduled automatically.
            </span>
          ) : (
            <span>Your learning states are stable — keep practicing to strengthen them!</span>
          )}
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Words you found tricky will come back for review sooner.
        </p>

        {/* actions */}
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button variant="outline" className="min-h-[48px]" onClick={backToDashboard}>
            <Home className="h-4 w-4" /> Back to dashboard
          </Button>
          <Button
            className="min-h-[48px] bg-emerald-600 hover:bg-emerald-700"
            onClick={() => void practiceAgain()}
            disabled={againBusy}
          >
            <RotateCcw className={cn("h-4 w-4", againBusy && "animate-spin")} /> Practice again
          </Button>
        </div>
      </div>
    </div>
  );
}
