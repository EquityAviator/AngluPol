"use client";
// ============================================================================
// FlashcardsPlayer — two-direction cards with FSRS self-assessment.
//   • 3D flip (CSS, respects prefers-reduced-motion)
//   • Front: big text + explicit direction chip (EN→PL / PL→EN) + pos hint
//   • Reveal → back: answer + definition
//   • Grade: Again(1) / Hard(2) / Good(3) / Easy(4)  → studentApi.answer
//   • Keyboard: space = reveal, 1–4 = grade
// ============================================================================

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { FlashcardItem } from "@/lib/client-types";
import { useToast } from "@/hooks/use-toast";
import { RotateCw } from "lucide-react";
import type { PlayerFrame } from "./activity-player";

const GRADES: { rating: number; label: string; key: string; classes: string }[] = [
  { rating: 1, label: "Again", key: "1", classes: "bg-rose-600 text-white hover:bg-rose-700 border-rose-600" },
  { rating: 2, label: "Hard", key: "2", classes: "bg-amber-500 text-white hover:bg-amber-600 border-amber-500" },
  { rating: 3, label: "Good", key: "3", classes: "bg-emerald-600 text-white hover:bg-emerald-700 border-emerald-600" },
  { rating: 4, label: "Easy", key: "4", classes: "bg-slate-700 text-white hover:bg-slate-800 border-slate-700" },
];

function DirectionChip({ direction }: { direction: "EN_PL" | "PL_EN" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold tracking-wide",
        direction === "EN_PL"
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-violet-200 bg-violet-50 text-violet-800",
      )}
    >
      {direction === "EN_PL" ? "EN → PL" : "PL → EN"}
    </span>
  );
}

export default function FlashcardsPlayer({ frame, items }: { frame: PlayerFrame; items: FlashcardItem[] }) {
  const { toast } = useToast();
  const [index, setIndex] = useState(() => Math.min(frame.startIndex, Math.max(0, items.length - 1)));
  const [revealed, setRevealed] = useState(false);
  const [counts, setCounts] = useState({ correct: frame.startCorrect, incorrect: frame.startIncorrect });
  const [busy, setBusy] = useState(false);
  const shownAtRef = useRef(Date.now());
  const shownIndexesRef = useRef<Set<number>>(new Set());

  const item = items[index];

  const publishState = useCallback(
    (opts: { idx: number; rev: boolean; lastRating: number | null; correct: number; incorrect: number }) => {
      const it = items[opts.idx];
      if (!it) return;
      frame.publish({
        activity: "FLASHCARDS" as const,
        index: opts.idx,
        total: items.length,
        direction: it.direction,
        front: it.front,
        back: opts.rev ? it.back : null,
        revealed: opts.rev,
        lastRating: opts.lastRating,
        correct: opts.correct,
        incorrect: opts.incorrect,
        finished: false,
      });
    },
    [frame, items],
  );

  // card shown → lifecycle event + mirror (also runs on mount / resume)
  useEffect(() => {
    const it = items[index];
    if (!it) return;
    shownAtRef.current = Date.now();
    setRevealed(false);
    if (!shownIndexesRef.current.has(index)) {
      shownIndexesRef.current.add(index);
      frame.track({ type: "CARD_SHOWN", senseId: it.senseId, direction: it.direction });
    }
    publishState({ idx: index, rev: false, lastRating: null, correct: counts.correct, incorrect: counts.incorrect });
     
  }, [index]);

  const grade = useCallback(
    async (rating: number) => {
      if (!item || busy || frame.paused) return;
      if (!revealed) {
        // grading before reveal makes no sense — reveal first
        setRevealed(true);
        publishState({ idx: index, rev: true, lastRating: null, correct: counts.correct, incorrect: counts.incorrect });
        return;
      }
      setBusy(true);
      const responseTimeMs = Date.now() - shownAtRef.current;
      try {
        const res = await frame.answer({
          senseId: item.senseId,
          payload: { itemId: item.itemId, rating },
          direction: item.direction,
          responseTimeMs,
          rating,
        });
        const nextCounts = {
          correct: counts.correct + (res.correct ? 1 : 0),
          incorrect: counts.incorrect + (res.correct ? 0 : 1),
        };
        setCounts(nextCounts);

        const nextIndex = index + 1;
        if (nextIndex >= items.length) {
          const totalAnswers = nextCounts.correct + nextCounts.incorrect;
          const score = totalAnswers > 0 ? Math.round((nextCounts.correct / totalAnswers) * 100) : 0;
          frame.publish({
            activity: "FLASHCARDS" as const,
            index: nextIndex,
            total: items.length,
            direction: item.direction,
            front: item.front,
            back: item.back,
            revealed: true,
            lastRating: rating,
            correct: nextCounts.correct,
            incorrect: nextCounts.incorrect,
            finished: true,
          });
          frame.reportProgress({ index: nextIndex, correct: nextCounts.correct, incorrect: nextCounts.incorrect });
          frame.complete(score, {
            activity: "FLASHCARDS",
            index: nextIndex,
            total: items.length,
            correct: nextCounts.correct,
            incorrect: nextCounts.incorrect,
          });
        } else {
          frame.reportProgress({ index: nextIndex, correct: nextCounts.correct, incorrect: nextCounts.incorrect });
          setIndex(nextIndex);
        }
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Couldn't save your answer",
          description: err instanceof Error ? err.message : "Please try again.",
        });
      } finally {
        setBusy(false);
      }
    },
    [item, busy, frame, revealed, index, counts, items.length, publishState, toast],
  );

  // keyboard: space = reveal, 1-4 = grade
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (frame.paused) return;
      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        if (!revealed) {
          setRevealed(true);
          publishState({ idx: index, rev: true, lastRating: null, correct: counts.correct, incorrect: counts.incorrect });
        }
        return;
      }
      if (["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        void grade(Number(e.key));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [frame.paused, revealed, index, counts, grade, publishState]);

  if (!item) return null;

  const progressPct = Math.round((index / Math.max(1, items.length)) * 100);

  return (
    <div className="mx-auto max-w-xl">
      <p className="mb-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {progressPct < 100 ? "Say the answer in your head, then flip" : ""}&nbsp;
      </p>

      {/* card */}
      <div className="flip-scene h-[300px] sm:h-[340px]" aria-live="polite">
        <div className={cn("flip-inner", revealed && "is-flipped")}>
          {/* front */}
          <button
            type="button"
            onClick={() => {
              if (!revealed) {
                setRevealed(true);
                publishState({ idx: index, rev: true, lastRating: null, correct: counts.correct, incorrect: counts.incorrect });
              }
            }}
            disabled={revealed}
            className="flip-face flex h-full w-full flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-md transition-shadow focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-default"
            aria-label={revealed ? "Card back" : "Card front — press to reveal answer"}
          >
            <div className="flex w-full items-center justify-between">
              <DirectionChip direction={item.direction} />
              <span className="text-xs tabular-nums text-muted-foreground">
                {index + 1}/{items.length}
              </span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
              <p className="text-4xl font-bold break-words text-slate-900 sm:text-5xl">{item.front}</p>
              {item.frontHint && <p className="text-sm text-muted-foreground">{item.frontHint}</p>}
            </div>
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" /> tap card or press Space to reveal
            </p>
          </button>

          {/* back */}
          <div
            className="flip-face flip-face-back flex h-full w-full flex-col rounded-2xl border border-emerald-200 bg-emerald-50 p-6 shadow-md"
            aria-hidden={!revealed}
          >
            <div className="flex w-full items-center justify-between">
              <DirectionChip direction={item.direction} />
              <span className="text-xs tabular-nums text-muted-foreground">
                {index + 1}/{items.length}
              </span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
              <p className="elp-pop text-4xl font-bold break-words text-emerald-900 sm:text-5xl">{item.back}</p>
              {item.backExtra && <p className="max-w-sm text-sm text-emerald-800/80 italic">{item.backExtra}</p>}
            </div>
            <p className="text-center text-xs text-emerald-700/70">How well did you know it?</p>
          </div>
        </div>
      </div>

      {/* reveal / grade controls */}
      <div className="mt-5">
        {!revealed ? (
          <button
            type="button"
            onClick={() => {
              setRevealed(true);
              publishState({ idx: index, rev: true, lastRating: null, correct: counts.correct, incorrect: counts.incorrect });
            }}
            disabled={busy || frame.paused}
            className="min-h-[52px] w-full rounded-xl bg-emerald-600 text-lg font-semibold text-white shadow-md transition-colors hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
          >
            Reveal answer
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Rate your recall">
            {GRADES.map((g) => (
              <button
                key={g.rating}
                type="button"
                onClick={() => void grade(g.rating)}
                disabled={busy || frame.paused}
                className={cn(
                  "flex min-h-[56px] items-center justify-center gap-2 rounded-xl border text-base font-semibold shadow-sm transition-all hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60",
                  g.classes,
                )}
                aria-label={`${g.label} (key ${g.key})`}
              >
                {g.label}
                <kbd className="rounded bg-white/20 px-1.5 py-0.5 text-[11px] font-bold">{g.key}</kbd>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
