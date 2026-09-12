"use client";
// ============================================================================
// FillBlankPlayer — type the missing word in a sentence.
//   • sentence "____" is rendered as a big inline-feeling input
//   • toggleable definition hint chip
//   • Submit (or Enter) → answer({itemId, response}) → server normalizes
//   • feedback: emerald check + sentence with the answer filled, or rose with
//     the correct word shown
// ============================================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { FillBlankItem } from "@/lib/client-types";
import { useToast } from "@/hooks/use-toast";
import { Check, ChevronRight, Lightbulb, X } from "lucide-react";
import type { PlayerFrame } from "./activity-player";

const ADVANCE_MS = 1400;

function SentenceWithAnswer({ sentence, answer, correct }: { sentence: string; answer: string; correct: boolean }) {
  const parts = sentence.split("____");
  return (
    <p className="text-lg leading-relaxed text-slate-800">
      {parts.map((part, i) => (
        <span key={i}>
          {part}
          {i < parts.length - 1 && (
            <span
              className={cn(
                "elp-pop mx-1 inline-block rounded-md px-2 py-0.5 font-bold",
                correct ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800",
              )}
            >
              {answer}
            </span>
          )}
        </span>
      ))}
    </p>
  );
}

export default function FillBlankPlayer({ frame, items }: { frame: PlayerFrame; items: FillBlankItem[] }) {
  const { toast } = useToast();
  const [index, setIndex] = useState(() => Math.min(frame.startIndex, Math.max(0, items.length - 1)));
  const [counts, setCounts] = useState({ correct: frame.startCorrect, incorrect: frame.startIncorrect });
  const [value, setValue] = useState("");
  const [answered, setAnswered] = useState(false);
  const [result, setResult] = useState<{ correct: boolean; answer: string } | null>(null);
  const [showHint, setShowHint] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const shownAtRef = useRef(Date.now());
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownIndexesRef = useRef<Set<number>>(new Set());

  const item = items[index];

  useEffect(() => {
    const it = items[index];
    if (!it) return;
    shownAtRef.current = Date.now();
    setValue("");
    setAnswered(false);
    setResult(null);
    setShowHint(false);
    if (!shownIndexesRef.current.has(index)) {
      shownIndexesRef.current.add(index);
      frame.track({ type: "CARD_SHOWN", senseId: it.senseId, direction: "EN_PL" });
    }
    frame.publish({
      activity: "FILL_BLANK" as const,
      index,
      total: items.length,
      sentence: it.sentence,
      response: null,
      correctAnswer: null,
      answered: false,
      lastCorrect: null,
      score: frame.startCorrect,
      correct: frame.startCorrect,
      incorrect: frame.startIncorrect,
      finished: false,
    });
    // focus the input shortly after render (desktop & mobile keyboards)
    const t = setTimeout(() => inputRef.current?.focus(), 120);
    return () => clearTimeout(t);
     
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
        activity: "FILL_BLANK",
        index: nextIndex,
        total: items.length,
        correct: nextCounts.correct,
        incorrect: nextCounts.incorrect,
      });
      return true;
    },
    [frame, index, items.length],
  );

  const advance = useCallback(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    setIndex((i) => i + 1);
  }, []);

  // keyboard: Enter submits, and once feedback is shown Enter advances
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (frame.paused) return;
      if (e.key === "Enter" && answered && result && index + 1 < items.length) {
        e.preventDefault();
        advance();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [frame.paused, answered, result, index, items.length, advance]);

  const submit = useCallback(async () => {
    if (!item || answered || frame.paused) return;
    const response = value.trim();
    if (response.length === 0) return;
    setAnswered(true);
    const responseTimeMs = Date.now() - shownAtRef.current;
    try {
      const res = await frame.answer({
        itemId: item.itemId,
        senseId: item.senseId,
        payload: { itemId: item.itemId, response },
        responseTimeMs,
      });
      const correctAnswer = res.feedback.correctAnswer ?? "";
      setResult({ correct: res.correct, answer: res.correct ? response : correctAnswer });
      const nextCounts = {
        correct: counts.correct + (res.correct ? 1 : 0),
        incorrect: counts.incorrect + (res.correct ? 0 : 1),
      };
      setCounts(nextCounts);

      frame.publish({
        activity: "FILL_BLANK" as const,
        index,
        total: items.length,
        sentence: item.sentence,
        response,
        correctAnswer,
        answered: true,
        lastCorrect: res.correct,
        score: nextCounts.correct,
        correct: nextCounts.correct,
        incorrect: nextCounts.incorrect,
        finished: false,
      });

      if (finishIfDone(nextCounts)) return;
      frame.reportProgress({ index: index + 1, correct: nextCounts.correct, incorrect: nextCounts.incorrect });
      advanceTimerRef.current = setTimeout(advance, ADVANCE_MS);
    } catch (err) {
      setAnswered(false);
      toast({
        variant: "destructive",
        title: "Couldn't save your answer",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    }
  }, [item, answered, frame.paused, value, frame, counts, index, items.length, finishIfDone, advance, toast]);

  if (!item) return null;

  // inline input inside the sentence + a big fallback input below
  const parts = item.sentence.split("____");

  return (
    <div className="mx-auto max-w-xl">
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold tracking-wide text-emerald-800">
          EN → PL sentence
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          Sentence {index + 1} of {items.length}
        </span>
      </div>

      <div className="rounded-2xl border bg-white p-5 shadow-sm sm:p-6">
        {/* sentence with inline input */}
        <div className="text-lg leading-loose text-slate-900">
          {parts.map((part, i) => (
            <span key={i}>
              <span className="break-words">{part}</span>
              {i < parts.length - 1 && (
                <input
                  ref={i === 0 ? inputRef : undefined}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !answered) {
                      e.preventDefault();
                      void submit();
                    }
                  }}
                  disabled={answered}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  inputMode="text"
                  aria-label="Missing word"
                  className={cn(
                    "mx-1 inline-block w-32 rounded-md border-b-2 border-emerald-400 bg-emerald-50/60 px-2 py-1 text-center text-lg font-semibold text-slate-900 outline-none transition-colors focus:border-emerald-600 focus:bg-emerald-50 sm:w-40",
                    answered && result?.correct && "border-emerald-500 bg-emerald-100",
                    answered && !result?.correct && "border-rose-400 bg-rose-50 line-through decoration-rose-400",
                  )}
                />
              )}
            </span>
          ))}
        </div>

        {/* hint */}
        {item.hint && (
          <div className="mt-4">
            {showHint ? (
              <p className="elp-pop inline-block rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 italic">
                {item.hint}
              </p>
            ) : (
              <button
                type="button"
                onClick={() => setShowHint(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 text-sm font-medium text-amber-800 transition-colors hover:bg-amber-100"
              >
                <Lightbulb className="h-4 w-4" aria-hidden="true" /> Show hint
              </button>
            )}
          </div>
        )}
      </div>

      {/* big input (easier target on mobile) */}
      {!answered && (
        <div className="mt-4 flex gap-2">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
            disabled={answered}
            placeholder="Type the missing word…"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-label="Your answer"
            className="min-h-[52px] flex-1 rounded-xl border border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none transition-colors focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30"
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={value.trim().length === 0 || frame.paused}
            className="min-h-[52px] rounded-xl bg-emerald-600 px-6 text-base font-semibold text-white shadow-md transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-50"
          >
            Check
          </button>
        </div>
      )}

      {/* feedback */}
      {answered && result && (
        <div
          className={cn(
            "elp-pop mt-4 rounded-xl border p-4",
            result.correct ? "border-emerald-300 bg-emerald-50" : "border-rose-300 bg-rose-50",
          )}
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            {result.correct ? (
              <>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <Check className="h-4 w-4" aria-hidden="true" />
                </span>
                <p className="font-semibold text-emerald-800">Correct — great sentence!</p>
              </>
            ) : (
              <>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-rose-600 text-white">
                  <X className="h-4 w-4" aria-hidden="true" />
                </span>
                <p className="font-semibold text-rose-800">
                  The word was <span className="font-bold underline">{result.answer}</span>
                </p>
              </>
            )}
          </div>
          {index + 1 < items.length && (
            <div className="mt-3 flex items-center justify-between">
              <span className="hidden text-xs text-muted-foreground sm:block">
                press <kbd className="rounded border border-slate-200 bg-white px-1 font-semibold">Enter</kbd> to continue
              </span>
              <button
                type="button"
                onClick={advance}
                className="ml-auto inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          {!result.correct && (
            <div className="mt-3 border-t border-rose-200 pt-3">
              <SentenceWithAnswer sentence={item.sentence} answer={result.answer} correct={false} />
            </div>
          )}
          {result.correct && (
            <div className="mt-3 border-t border-emerald-200 pt-3">
              <SentenceWithAnswer sentence={item.sentence} answer={result.answer} correct={true} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
