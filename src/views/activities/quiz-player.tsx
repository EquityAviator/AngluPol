"use client";
// ============================================================================
// QuizPlayer — multiple-choice with server-side grading.
//   • big prompt (+ toggleable definition hint) + explicit direction chip
//   • options as large touch targets (≥48px)
//   • on select → answer({itemId, optionId}) → correct option highlighted
//     emerald, wrong choice rose, auto-advance after 1.2s
// ============================================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { QuizQuestion } from "@/lib/client-types";
import { useToast } from "@/hooks/use-toast";
import { Check, ChevronRight, Lightbulb, X } from "lucide-react";
import type { PlayerFrame } from "./activity-player";

const ADVANCE_MS = 1200;

export default function QuizPlayer({ frame, items }: { frame: PlayerFrame; items: QuizQuestion[] }) {
  const { toast } = useToast();
  const [index, setIndex] = useState(() => Math.min(frame.startIndex, Math.max(0, items.length - 1)));
  const [counts, setCounts] = useState({ correct: frame.startCorrect, incorrect: frame.startIncorrect });
  const [selected, setSelected] = useState<string | null>(null);
  const [correctOptionId, setCorrectOptionId] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const shownAtRef = useRef(Date.now());
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownIndexesRef = useRef<Set<number>>(new Set());

  const item = items[index];

  // show next question (also runs on mount / resume)
  useEffect(() => {
    const it = items[index];
    if (!it) return;
    shownAtRef.current = Date.now();
    setSelected(null);
    setCorrectOptionId(null);
    setAnswered(false);
    setShowHint(false);
    if (!shownIndexesRef.current.has(index)) {
      shownIndexesRef.current.add(index);
      frame.track({ type: "CARD_SHOWN", senseId: it.senseId, direction: it.direction });
    }
    frame.publish({
      activity: "QUIZ" as const,
      index,
      total: items.length,
      prompt: it.prompt,
      options: it.options.map((o) => o.text),
      selectedIndex: null,
      correctIndex: null,
      answered: false,
      lastCorrect: null,
      score: frame.startCorrect,
      correct: frame.startCorrect,
      incorrect: frame.startIncorrect,
      finished: false,
    });
     
  }, [index]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    };
  }, []);

  const finishIfDone = useCallback(
    (nextCounts: { correct: number; incorrect: number }) => {
      const nextIndex = index + 1;
      if (nextIndex < items.length) return false;
      const totalAnswers = nextCounts.correct + nextCounts.incorrect;
      const score = totalAnswers > 0 ? Math.round((nextCounts.correct / totalAnswers) * 100) : 0;
      frame.reportProgress({ index: nextIndex, correct: nextCounts.correct, incorrect: nextCounts.incorrect });
      frame.complete(score, {
        activity: "QUIZ",
        index: nextIndex,
        total: items.length,
        correct: nextCounts.correct,
        incorrect: nextCounts.incorrect,
      });
      return true;
    },
    [frame, index, items.length],
  );

  const choose = useCallback(
    async (optionId: string) => {
      if (!item || answered || frame.paused) return;
      setSelected(optionId);
      setAnswered(true);
      const responseTimeMs = Date.now() - shownAtRef.current;
      try {
        const res = await frame.answer({
          itemId: item.itemId,
          senseId: item.senseId,
          payload: { itemId: item.itemId, optionId },
          direction: item.direction,
          responseTimeMs,
        });
        const isCorrect = res.correct;
        const correctId = res.feedback.correctOptionId ?? res.feedback.correctAnswer ?? null;
        setCorrectOptionId(correctId);
        const nextCounts = {
          correct: counts.correct + (isCorrect ? 1 : 0),
          incorrect: counts.incorrect + (isCorrect ? 0 : 1),
        };
        setCounts(nextCounts);

        frame.publish({
          activity: "QUIZ" as const,
          index,
          total: items.length,
          prompt: item.prompt,
          options: item.options.map((o) => o.text),
          selectedIndex: item.options.findIndex((o) => o.optionId === optionId),
          correctIndex: correctId ? item.options.findIndex((o) => o.optionId === correctId) : null,
          answered: true,
          lastCorrect: isCorrect,
          score: nextCounts.correct,
          correct: nextCounts.correct,
          incorrect: nextCounts.incorrect,
          finished: false,
        });

        if (finishIfDone(nextCounts)) return;
        frame.reportProgress({ index: index + 1, correct: nextCounts.correct, incorrect: nextCounts.incorrect });
        advanceTimerRef.current = setTimeout(() => {
          setIndex((i) => i + 1);
        }, ADVANCE_MS);
      } catch (err) {
        // allow retrying after a failure
        setSelected(null);
        setAnswered(false);
        toast({
          variant: "destructive",
          title: "Couldn't save your answer",
          description: err instanceof Error ? err.message : "Please try again.",
        });
      }
    },
    [item, answered, frame, counts, index, items.length, finishIfDone, toast],
  );

  // keyboard: 1..4 select options, h = toggle hint
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (frame.paused) return;
      if (e.key === "h" || e.key === "H") {
        if (item?.promptHint && !answered) {
          e.preventDefault();
          setShowHint(true);
        }
        return;
      }
      const n = Number(e.key);
      if (item && !answered && n >= 1 && n <= item.options.length) {
        e.preventDefault();
        void choose(item.options[n - 1].optionId);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [frame.paused, item, answered, choose]);

  if (!item) return null;

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-3 flex items-center justify-between">
        <span
          className={cn(
            "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold tracking-wide",
            item.direction === "EN_PL"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-violet-200 bg-violet-50 text-violet-800",
          )}
        >
          {item.direction === "EN_PL" ? "EN → PL" : "PL → EN"}
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          Question {index + 1} of {items.length}
        </span>
      </div>

      {/* prompt */}
      <div className="rounded-2xl border bg-white p-5 text-center shadow-sm">
        <h2 className="text-3xl font-bold break-words text-slate-900 sm:text-4xl">{item.prompt}</h2>
        {item.promptHint && (
          <div className="mt-3">
            {showHint ? (
              <p className="elp-pop mx-auto max-w-sm rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 italic">
                {item.promptHint}
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setShowHint(true)}
                className="mx-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 text-sm font-medium text-amber-800 transition-colors hover:bg-amber-100"
              >
                <Lightbulb className="h-4 w-4" aria-hidden="true" /> Show hint
              </button>
            )}
          </div>
        )}
      </div>

      {/* options */}
      <div className="mt-4 space-y-2" role="group" aria-label="Answer options">
        {item.options.map((o, i) => {
          const isChosen = selected === o.optionId;
          const isCorrect = correctOptionId === o.optionId;
          const wrongChosen = answered && isChosen && !isCorrect;
          return (
            <button
              key={o.optionId}
              type="button"
              onClick={() => void choose(o.optionId)}
              disabled={answered || frame.paused}
              aria-pressed={isChosen}
              className={cn(
                "flex min-h-[52px] w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-base font-medium shadow-sm transition-all focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-default",
                !answered && "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md",
                answered && isCorrect && "elp-pop border-emerald-500 bg-emerald-50 text-emerald-900",
                wrongChosen && "border-rose-400 bg-rose-50 text-rose-900",
                answered && !isCorrect && !wrongChosen && "border-slate-200 bg-white opacity-50",
              )}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold",
                  answered && isCorrect
                    ? "bg-emerald-600 text-white"
                    : wrongChosen
                      ? "bg-rose-600 text-white"
                      : "bg-slate-100 text-slate-600",
                )}
                aria-hidden="true"
              >
                {answered && isCorrect ? <Check className="h-4 w-4" /> : wrongChosen ? <X className="h-4 w-4" /> : i + 1}
              </span>
              <span className="min-w-0 break-words">{o.text}</span>
              {!answered && (
                <kbd className="ml-auto rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-400" aria-hidden="true">
                  {i + 1}
                </kbd>
              )}
            </button>
          );
        })}
      </div>

      {!answered && item.options.length > 1 && (
        <p className="mt-3 hidden text-center text-xs text-muted-foreground sm:block">
          Tip: press <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-semibold">1</kbd>–
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-semibold">{item.options.length}</kbd> to answer
          {item.promptHint ? (
            <>
              , <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-semibold">H</kbd> for hint
            </>
          ) : null}
        </p>
      )}

      {answered && (
        <p
          className={cn(
            "elp-pop mt-4 text-center text-sm font-medium",
            correctOptionId === selected ? "text-emerald-700" : "text-rose-700",
          )}
          aria-live="polite"
        >
          {correctOptionId === selected ? "Correct! Nice one." : "Not quite — the highlighted answer is correct."}
          <span className="ml-2 inline-flex items-center text-muted-foreground">
            Next <ChevronRight className="h-4 w-4 animate-pulse" aria-hidden="true" />
          </span>
        </p>
      )}
    </div>
  );
}
