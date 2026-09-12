"use client";
// ============================================================================
// ActivityPlayer — the common shell around all four activity players.
// Responsibilities:
//   • load/resume the session (GET studentApi.session) — COMPLETED → summary
//   • progress chrome: index/total, correct/incorrect, pause, exit (confirm)
//   • answer gateway: studentApi.answer + learning-state micro feedback
//   • lifecycle events (CARD_SHOWN …) batched & flushed opportunistically
//     (pause events are written server-side by the pause endpoint)
//   • live mirror: createMirrorPublisher (REST + socket, debounced)
//   • completion: studentApi.complete → SessionComplete
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { studentApi, uuid } from "@/lib/api-client";
import { createMirrorPublisher, type MirrorPublisher } from "@/lib/client-mirror";
import type {
  ActivityTypeValue,
  AnswerResult,
  DirectionValue,
  FillBlankItem,
  FlashcardItem,
  MemoryBoard,
  QuizQuestion,
} from "@/lib/client-types";
import { ACTIVITY_LABELS } from "@/lib/client-types";
import { Button } from "@/components/ui/button";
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
import { ProgressBar, Spinner } from "@/components/shared/ui-bits";
import { useToast } from "@/hooks/use-toast";
import { Check, ChevronLeft, Pause, Play, X } from "lucide-react";
import FlashcardsPlayer from "./flashcards-player";
import MemoryPlayer from "./memory-player";
import QuizPlayer from "./quiz-player";
import FillBlankPlayer from "./fillblank-player";
import SessionComplete, { type SessionCompleteInfo } from "./session-complete";

// ---------------------------------------------------------------------------
// Shared player contracts (consumed by the four players)
// ---------------------------------------------------------------------------

export interface PlayerAnswerBody {
  senseId?: string;
  itemId?: string;
  payload?: Record<string, unknown>;
  direction?: DirectionValue;
  responseTimeMs?: number;
  rating?: number;
}

export interface PlayerLifecycleEvent {
  type: string;
  senseId?: string;
  direction?: string;
  responseTimeMs?: number;
  payload?: Record<string, unknown>;
}

export interface PlayerFrame {
  sessionId: string;
  activityType: ActivityTypeValue;
  title: string;
  total: number;
  startIndex: number;
  startCorrect: number;
  startIncorrect: number;
  paused: boolean;
  /** Submit an answer — the ONLY path for graded outcomes. */
  answer: (body: PlayerAnswerBody) => Promise<AnswerResult>;
  /** Queue a non-answer lifecycle event (batched, idempotent). */
  track: (ev: PlayerLifecycleEvent) => void;
  /** Publish live mirror state (debounced REST + socket). */
  publish: (state: Record<string, unknown>) => void;
  /** Report header progress (index = completed items). */
  reportProgress: (progress: { index: number; correct: number; incorrect: number }) => void;
  /** Toggle pause (server call handled by the shell). */
  setPaused: (paused: boolean) => void;
  /** Finish the session and show the summary. */
  complete: (score: number | undefined, finalMirror: Record<string, unknown>) => void;
}

// ---------------------------------------------------------------------------
// Flip animation + confetti CSS (shared by all players; reduced-motion aware)
// ---------------------------------------------------------------------------

export const ACTIVITY_CSS = `
.flip-scene { perspective: 1400px; }
.flip-inner {
  position: relative; width: 100%; height: 100%;
  transform-style: preserve-3d;
  transition: transform 480ms cubic-bezier(0.2, 0.7, 0.25, 1);
}
.flip-inner.is-flipped { transform: rotateY(180deg); }
.flip-face {
  position: absolute; inset: 0;
  backface-visibility: hidden; -webkit-backface-visibility: hidden;
}
.flip-face-back { transform: rotateY(180deg); }
@keyframes elp-pop {
  0% { transform: scale(0.85); opacity: 0; }
  60% { transform: scale(1.04); }
  100% { transform: scale(1); opacity: 1; }
}
.elp-pop { animation: elp-pop 260ms ease-out both; }
@keyframes elp-confetti-fall {
  0% { transform: translateY(-8vh) rotate(0deg); opacity: 1; }
  100% { transform: translateY(108vh) rotate(680deg); opacity: 0.1; }
}
.confetti-piece { position: fixed; top: -6vh; width: 10px; height: 15px; border-radius: 2px; z-index: 70; pointer-events: none; animation: elp-confetti-fall linear forwards; }
@keyframes elp-shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-6px) rotate(-1.5deg); }
  40% { transform: translateX(6px) rotate(1.5deg); }
  60% { transform: translateX(-4px) rotate(-1deg); }
  80% { transform: translateX(4px) rotate(1deg); }
}
.elp-shake { animation: elp-shake 420ms ease-in-out both; }
@media (prefers-reduced-motion: reduce) {
  .flip-inner { transition: none !important; }
  .confetti-piece { display: none !important; }
  .elp-pop { animation: none !important; }
  .elp-shake { animation: none !important; }
}
`;

export function ActivityStyles() {
  return <style>{ACTIVITY_CSS}</style>;
}

// ---------------------------------------------------------------------------
// Item type guards (server sends sanitized `unknown[]`)
// ---------------------------------------------------------------------------

function isFlashcardItems(v: unknown): v is FlashcardItem[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    typeof v[0] === "object" &&
    v[0] !== null &&
    "front" in v[0] &&
    "back" in v[0] &&
    "direction" in v[0]
  );
}
function isMemoryBoard(v: unknown): v is MemoryBoard {
  return (
    typeof v === "object" && v !== null && Array.isArray((v as MemoryBoard).cards) && "pairCount" in (v as MemoryBoard)
  );
}
function isQuizItems(v: unknown): v is QuizQuestion[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    typeof v[0] === "object" &&
    v[0] !== null &&
    "prompt" in v[0] &&
    "options" in v[0]
  );
}
function isFillBlankItems(v: unknown): v is FillBlankItem[] {
  return (
    Array.isArray(v) && v.length > 0 && typeof v[0] === "object" && v[0] !== null && "sentence" in v[0] && "hint" in v[0]
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

interface SessionData {
  id: string;
  type: ActivityTypeValue;
  status: string;
  title: string;
  items: unknown;
  config: Record<string, unknown>;
  currentIndex: number;
  correctCount: number;
  incorrectCount: number;
  score: number | null;
  startedAt: string;
  endedAt: string | null;
}

export default function ActivityPlayer({ sessionId, onExit }: { sessionId: string; onExit: () => void }) {
  const { toast } = useToast(); // error toasts only
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionData | null>(null);
  const [paused, setPausedState] = useState(false);
  const [completed, setCompleted] = useState<SessionCompleteInfo | null>(null);
  const [confirmExit, setConfirmExit] = useState(false);

  const publisherRef = useRef<MirrorPublisher | null>(null);
  const stateChangesRef = useRef(0);
  const completedRef = useRef(false);
  const pendingEventsRef = useRef<(PlayerLifecycleEvent & { eventId: string })[]>([]);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [progress, setProgress] = useState({ index: 0, correct: 0, incorrect: 0 });
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const totalRef = useRef(0);

  const reportProgress = useCallback((p: { index: number; correct: number; incorrect: number }) => {
    setProgress(p);
  }, []);

  // ---- load / resume ------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await studentApi.session(sessionId);
        if (cancelled) return;
        setSession(res.session);
        setPausedState(res.session.status === "PAUSED");
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load this activity.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // publisher lifecycle
  useEffect(() => {
    if (!session || completed) return;
    const pub = createMirrorPublisher({ sessionId, activityType: session.type });
    publisherRef.current = pub;
    return () => {
      pub.close();
      publisherRef.current = null;
    };
  }, [sessionId, session, completed]);

  const flushEvents = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const batch = pendingEventsRef.current;
    pendingEventsRef.current = [];
    if (batch.length === 0) return;
    studentApi.sendEvents(sessionId, batch).catch(() => undefined);
  }, [sessionId]);

  // flush pending events on unmount
  useEffect(() => {
    return () => flushEvents();
  }, [flushEvents]);

  const track = useCallback(
    (ev: PlayerLifecycleEvent) => {
      pendingEventsRef.current.push({ eventId: uuid(), ...ev });
      if (pendingEventsRef.current.length >= 4) {
        flushEvents();
      } else if (flushTimerRef.current === null) {
        flushTimerRef.current = setTimeout(flushEvents, 2000);
      }
    },
    [flushEvents],
  );

  // ---- answer gateway (grades via server; counts learning-state changes) ---
  const answer = useCallback(
    async (body: PlayerAnswerBody): Promise<AnswerResult> => {
      const res = await studentApi.answer(sessionId, body);
      // count state transitions for the completion summary (no toasts here —
      // toasts are reserved for errors; the summary reports moved words)
      const ls = res.learningState;
      if (ls && ls.statusBefore !== ls.statusAfter) {
        stateChangesRef.current += 1;
      }
      return res;
    },
    [sessionId],
  );

  // ---- pause ---------------------------------------------------------------
  const setPaused = useCallback(
    (next: boolean) => {
      setPausedState(next);
      studentApi.pause(sessionId, next).catch(() => undefined);
      // NOTE: ACTIVITY_PAUSED / ACTIVITY_RESUMED events are appended
      // server-side by the pause endpoint — no client event needed.
    },
    [sessionId],
  );

  // ---- completion ----------------------------------------------------------
  const finishWithSummary = useCallback(
    (info: SessionCompleteInfo) => {
      if (completedRef.current) return;
      completedRef.current = true;
      flushEvents();
      setCompleted(info);
    },
    [flushEvents],
  );

  const complete = useCallback(
    (score: number | undefined, finalMirror: Record<string, unknown>) => {
      if (completedRef.current || !session) return;
      const correct = progressRef.current.correct;
      const incorrect = progressRef.current.incorrect;
      studentApi
        .complete(sessionId, { score, finalMirror: { ...finalMirror, finished: true } })
        .then((res) => {
          finishWithSummary({
            type: session.type,
            title: session.title,
            score: res.score ?? score ?? null,
            correctCount: res.correctCount,
            incorrectCount: res.incorrectCount,
            total: totalRef.current || correct + incorrect,
            stateChanges: stateChangesRef.current,
            config: session.config,
            award: res.award ?? null,
          });
        })
        .catch(() => {
          toast({ variant: "destructive", title: "Could not save your results", description: "Your progress may not be stored. Check your connection." });
          finishWithSummary({
            type: session.type,
            title: session.title,
            score: score ?? (correct + incorrect > 0 ? Math.round((correct / (correct + incorrect)) * 100) : 0),
            correctCount: correct,
            incorrectCount: incorrect,
            total: totalRef.current || correct + incorrect,
            stateChanges: stateChangesRef.current,
            config: session.config,
            award: null,
          });
        });
    },
    [sessionId, session, finishWithSummary, toast],
  );

  // ---- header progress ------------------------------------------------------
  const total = useMemo(() => {
    if (!session) return 0;
    if (isMemoryBoard(session.items)) return session.items.pairCount;
    if (Array.isArray(session.items)) return session.items.length;
    return 0;
  }, [session]);
  totalRef.current = total;

  useEffect(() => {
    if (session) {
      setProgress({ index: session.currentIndex, correct: session.correctCount, incorrect: session.incorrectCount });
    }
  }, [session]);

  // ---- render states ---------------------------------------------------------
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingInline label="Preparing your activity…" />
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-sm text-destructive max-w-md">{error ?? "Activity not found."}</p>
        <Button variant="outline" className="min-h-11" onClick={onExit}>
          <ChevronLeft className="h-4 w-4" /> Back to dashboard
        </Button>
      </div>
    );
  }

  if (session.status === "COMPLETED" && !completed) {
    return (
      <>
        <ActivityStyles />
        <SessionComplete
          info={{
            type: session.type,
            title: session.title,
            score: session.score,
            correctCount: session.correctCount,
            incorrectCount: session.incorrectCount,
            total: total || session.correctCount + session.incorrectCount,
            stateChanges: 0,
            config: session.config,
            award: null,
          }}
        />
      </>
    );
  }

  const items = session.items;
  const startCorrect = session.correctCount;
  const startIncorrect = session.incorrectCount;

  let player: React.ReactNode = null;
  if (session.type === "FLASHCARDS" && isFlashcardItems(items)) {
    player = (
      <FlashcardsPlayer
        frame={{
          sessionId,
          activityType: "FLASHCARDS",
          title: session.title,
          total,
          startIndex: session.currentIndex,
          startCorrect,
          startIncorrect,
          paused,
          answer,
          track,
          publish: (state) => publisherRef.current?.publish(state),
          reportProgress,
          setPaused,
          complete,
        }}
        items={items}
      />
    );
  } else if (session.type === "MEMORY" && isMemoryBoard(items)) {
    player = (
      <MemoryPlayer
        frame={{
          sessionId,
          activityType: "MEMORY",
          title: session.title,
          total,
          startIndex: session.currentIndex,
          startCorrect,
          startIncorrect,
          paused,
          answer,
          track,
          publish: (state) => publisherRef.current?.publish(state),
          reportProgress,
          setPaused,
          complete,
        }}
        board={items}
      />
    );
  } else if (session.type === "QUIZ" && isQuizItems(items)) {
    player = (
      <QuizPlayer
        frame={{
          sessionId,
          activityType: "QUIZ",
          title: session.title,
          total,
          startIndex: session.currentIndex,
          startCorrect,
          startIncorrect,
          paused,
          answer,
          track,
          publish: (state) => publisherRef.current?.publish(state),
          reportProgress,
          setPaused,
          complete,
        }}
        items={items}
      />
    );
  } else if (session.type === "FILL_BLANK" && isFillBlankItems(items)) {
    player = (
      <FillBlankPlayer
        frame={{
          sessionId,
          activityType: "FILL_BLANK",
          title: session.title,
          total,
          startIndex: session.currentIndex,
          startCorrect,
          startIncorrect,
          paused,
          answer,
          track,
          publish: (state) => publisherRef.current?.publish(state),
          reportProgress,
          setPaused,
          complete,
        }}
        items={items}
      />
    );
  } else {
    player = (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">
          This activity type ({ACTIVITY_LABELS[session.type] ?? session.type}) could not be loaded.
        </p>
        <Button variant="outline" className="min-h-11" onClick={onExit}>
          <ChevronLeft className="h-4 w-4" /> Back to dashboard
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-slate-50 to-emerald-50/40 dark:from-[#111815] dark:to-[#13261e]/40">
      <ActivityStyles />

      {!completed && (
        <>
          {/* progress header */}
          <header className="sticky top-0 z-30 border-b border-emerald-100 bg-white/90 backdrop-blur">
            <div className="mx-auto w-full max-w-3xl px-3 py-2.5 sm:px-4">
              <div className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setConfirmExit(true)}
                  aria-label="Exit activity"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="h-5 w-5" />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-slate-700">{session.title}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground" aria-live="polite">
                      {Math.min(progress.index, total)}/{total}
                    </span>
                  </div>
                  <ProgressBar value={total > 0 ? Math.min(progress.index, total) : 0} max={total || 1} className="mt-1 h-1.5" />
                </div>

                <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold tabular-nums" aria-live="polite">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-1 text-emerald-800" title="Correct">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" /> {progress.correct}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-1 text-rose-700"
                    title="Incorrect"
                    aria-label={`${progress.incorrect} incorrect`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" /> {progress.incorrect}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setPaused(!paused)}
                  aria-label={paused ? "Resume activity" : "Pause activity"}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-amber-50 hover:text-amber-700"
                >
                  {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </button>
              </div>
            </div>
          </header>

          {/* player body */}
          <main className="mx-auto w-full max-w-3xl flex-1 px-3 py-5 sm:px-4">{player}</main>

          {/* pause overlay */}
          {paused && (
            <div
              className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-slate-900/60 backdrop-blur-sm"
              role="dialog"
              aria-label="Activity paused"
            >
              <p className="text-2xl font-bold text-white">Paused</p>
              <p className="text-sm text-slate-200">Take a breath — your teacher can see you paused.</p>
              <Button
                size="lg"
                className="min-h-[52px] bg-white px-8 text-lg font-semibold text-emerald-800 hover:bg-emerald-50"
                onClick={() => setPaused(false)}
              >
                <Play className="h-6 w-6" /> Resume
              </Button>
            </div>
          )}
        </>
      )}

      {/* completion summary replaces the playing chrome */}
      {completed && (
        <main className="mx-auto w-full max-w-3xl flex-1 px-3 py-6 sm:px-4">
          <SessionComplete info={completed} />
        </main>
      )}

      {/* exit confirmation */}
      <AlertDialog open={confirmExit} onOpenChange={setConfirmExit}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Leave this activity?</AlertDialogTitle>
            <AlertDialogDescription>
              Your progress in this session will be lost and it will be marked as abandoned.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Keep playing</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 bg-rose-600 hover:bg-rose-700"
              onClick={() => {
                flushEvents();
                studentApi.abandonSession(sessionId).catch(() => undefined);
                publisherRef.current?.close();
                onExit();
              }}
            >
              Leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function LoadingInline({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status" aria-live="polite">
      <Spinner className="h-5 w-5" /> {label}
    </div>
  );
}
