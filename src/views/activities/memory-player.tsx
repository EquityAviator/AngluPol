"use client";
// ============================================================================
// MemoryPlayer — flip-card matching with the server-validated practice-miss
// rule:
//   • two cards flipped → matched LOCALLY first (same senseId) for instant
//     feedback, then submitted: answer({senseId, cardA, cardB})
//   • 1st failed attempt on a pair → practice miss (rating 0): brief rose
//     flash, pair stays on the board, attempts++
//   • when the server answers rating 1 (Again) for a pair → both cards are
//     marked failed and removed (greyed, words stay visible)
//   • server is always trusted when it disagrees with the local check
//   • score = matchedPairs*100 − mistakes*20 (min 0)
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { AnswerResult, MemoryBoard, MemoryCard } from "@/lib/client-types";
import { useToast } from "@/hooks/use-toast";
import type { PlayerFrame } from "./activity-player";

type CardState = "hidden" | "flipped" | "matched" | "failed";

interface MemCard extends MemoryCard {
  state: CardState;
}

const FLASH_MS = 900;

function computeScore(matched: number, mistakes: number): number {
  return Math.max(0, matched * 100 - mistakes * 20);
}

export default function MemoryPlayer({ frame, board }: { frame: PlayerFrame; board: MemoryBoard }) {
  const { toast } = useToast();

  const buildInitial = useCallback((): MemCard[] => {
    // Resume: reconstruct from server counters. We cannot know WHICH pairs
    // were resolved, so resolve the first N senses deterministically in
    // board order — the remaining pairs stay playable and completable.
    const order: string[] = [];
    for (const c of board.cards) {
      if (!order.includes(c.senseId)) order.push(c.senseId);
    }
    const matchedSenses = new Set(order.slice(0, Math.min(frame.startCorrect, order.length)));
    const failedSenses = new Set(
      order.slice(frame.startCorrect, Math.min(frame.startCorrect + frame.startIncorrect, order.length)),
    );
    return board.cards.map((c) => ({
      ...c,
      state: matchedSenses.has(c.senseId)
        ? ("matched" as CardState)
        : failedSenses.has(c.senseId)
          ? ("failed" as CardState)
          : ("hidden" as CardState),
    }));
  }, [board.cards, frame.startCorrect, frame.startIncorrect, frame.startIndex]);

  const [cards, setCards] = useState<MemCard[]>(buildInitial);
  const [mistakes, setMistakes] = useState(0);
  const [shakeIds, setShakeIds] = useState<ReadonlySet<string>>(new Set());
  const [focusIdx, setFocusIdx] = useState(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const attemptsRef = useRef<Record<string, number>>({});
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const finishedRef = useRef(false);

  const stats = useMemo(() => {
    const matched = cards.filter((c) => c.state === "matched").length / 2;
    const failed = cards.filter((c) => c.state === "failed").length / 2;
    return { matched, failed };
  }, [cards]);

  const matchedPairs = stats.matched;
  const score = computeScore(matchedPairs, mistakes);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  const publishState = useCallback(
    (snapshot: MemCard[], matched: number, mst: number, finished: boolean) => {
      frame.publish({
        activity: "MEMORY" as const,
        cards: snapshot.map((c) => ({
          cardId: c.cardId,
          senseId: c.senseId,
          side: c.side,
          text: c.text,
          state: c.state,
        })),
        pairCount: board.pairCount,
        matchedPairs: matched,
        score: computeScore(matched, mst),
        mistakes: mst,
        finished,
      });
    },
    [frame, board.pairCount],
  );

  const maybeFinish = useCallback(
    (snapshot: MemCard[], finalMistakes: number) => {
      if (finishedRef.current) return;
      const matched = snapshot.filter((c) => c.state === "matched").length / 2;
      const failed = snapshot.filter((c) => c.state === "failed").length / 2;
      frame.reportProgress({ index: matched + failed, correct: matched, incorrect: failed });
      if (matched + failed >= board.pairCount) {
        finishedRef.current = true;
        publishState(snapshot, matched, finalMistakes, true);
        frame.complete(computeScore(matched, finalMistakes), {
          activity: "MEMORY",
          matchedPairs: matched,
          failedPairs: failed,
          mistakes: finalMistakes,
          score: computeScore(matched, finalMistakes),
        });
      }
    },
    [frame, board.pairCount, publishState],
  );

  const handleCheck = useCallback(
    async (a: MemCard, b: MemCard, snapshotAfterFlip: MemCard[]) => {
      busyRef.current = true;
      setBusy(true);
      const firstSense = a.senseId;
      const localMatch = a.senseId === b.senseId;
      const matchedBefore = matchedPairs;
      const mistakesBefore = mistakes;

      try {
        let res: AnswerResult;
        try {
          res = await frame.answer({
            senseId: firstSense,
            payload: {
              senseId: firstSense,
              cardA: a.cardId,
              cardB: b.cardId,
              attempts: attemptsRef.current[firstSense] ?? 0,
            },
          });
        } catch (err) {
          // network/API failure → flip back, keep the pair in play
          toast({
            variant: "destructive",
            title: "Connection hiccup",
            description: err instanceof Error ? err.message : "Couldn't register that try. Please retry.",
          });
          const restored = snapshotAfterFlip.map((c) =>
            c.state === "flipped" ? { ...c, state: "hidden" as CardState } : c,
          );
          setCards(restored);
          publishState(restored, matchedBefore, mistakesBefore, false);
          return;
        }

        let next: MemCard[] = snapshotAfterFlip;

        if (res.correct) {
          // server trust: even if the local check disagreed, obey "correct"
          next = snapshotAfterFlip.map((c) =>
            c.cardId === a.cardId || c.cardId === b.cardId ? { ...c, state: "matched" as CardState } : c,
          );
          setCards(next);
          publishState(next, matchedBefore + 1, mistakesBefore, false);
          maybeFinish(next, mistakesBefore);
        } else if (res.rating === 1) {
          // pair resolved as failed (Again) → mark both cards, words stay visible
          next = snapshotAfterFlip
            .map((c) =>
              c.senseId === firstSense && c.state !== "matched" ? { ...c, state: "failed" as CardState } : c,
            )
            .map((c) =>
              c.cardId === b.cardId && c.state === "flipped" ? { ...c, state: "hidden" as CardState } : c,
            );
          setMistakes(mistakesBefore + 1);
          setCards(next);
          publishState(next, matchedBefore, mistakesBefore + 1, false);
          maybeFinish(next, mistakesBefore + 1);
        } else {
          // practice miss (rating 0) → brief rose shake, pair stays on the board
          attemptsRef.current[firstSense] = (attemptsRef.current[firstSense] ?? 0) + 1;
          setMistakes(mistakesBefore + 1);
          setShakeIds(new Set([a.cardId, b.cardId]));
          const flashing = snapshotAfterFlip.map((c) =>
            c.cardId === a.cardId || c.cardId === b.cardId ? { ...c, state: "failed" as CardState } : c,
          );
          setCards(flashing);
          publishState(flashing, matchedBefore, mistakesBefore + 1, false);

          const t = setTimeout(() => {
            setShakeIds(new Set());
            setCards((prev) =>
              prev.map((c) =>
                c.state === "failed" && (c.cardId === a.cardId || c.cardId === b.cardId)
                  ? { ...c, state: "hidden" as CardState }
                  : c,
              ),
            );
            publishState(
              flashing.map((c) =>
                c.state === "failed" && (c.cardId === a.cardId || c.cardId === b.cardId)
                  ? { ...c, state: "hidden" as CardState }
                  : c,
              ),
              matchedBefore,
              mistakesBefore + 1,
              false,
            );
          }, FLASH_MS);
          timersRef.current.push(t);

          busyRef.current = false;
          setBusy(false);
          maybeFinish(flashing, mistakesBefore + 1);
          return;
        }
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [frame, matchedPairs, mistakes, publishState, maybeFinish, toast],
  );

  const flipCard = useCallback(
    (cardId: string) => {
      if (busyRef.current || busy || frame.paused || finishedRef.current) return;
      const target = cards.find((c) => c.cardId === cardId);
      if (!target || target.state !== "hidden") return;

      const flippedNow = cards.filter((c) => c.state === "flipped");
      const next = cards.map((c) => (c.cardId === cardId ? { ...c, state: "flipped" as CardState } : c));
      setCards(next);

      if (flippedNow.length === 1) {
        const a = flippedNow[0];
        const b = next.find((c) => c.cardId === cardId);
        if (b) {
          publishState(next, matchedPairs, mistakes, false);
          void handleCheck(a, b, next);
          return;
        }
      }

      publishState(next, matchedPairs, mistakes, false);
    },
    [cards, busy, frame.paused, matchedPairs, mistakes, publishState, handleCheck],
  );

  // initial mirror snapshot (incl. resume state)
  const initialPublish = useRef(false);
  useEffect(() => {
    if (initialPublish.current) return;
    initialPublish.current = true;
    publishState(cards, stats.matched, mistakes, false);
     
  }, []);

  // keyboard: grid arrow navigation (ARIA grid pattern; up/down assumes the
  // ≥2-column layouts). DOM focus moves with the highlight, so Enter/Space
  // activate the highlighted card via the button's native click.
  const onBoardKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (frame.paused) return;
      const count = cards.length;
      if (count === 0) return;
      let next: number | null = null;
      switch (e.key) {
        case "ArrowRight": next = (focusIdx + 1) % count; break;
        case "ArrowLeft": next = (focusIdx - 1 + count) % count; break;
        case "ArrowDown": next = (focusIdx + 4) % count; break;
        case "ArrowUp": next = (focusIdx - 4 + count) % count; break;
        default:
          return;
      }
      e.preventDefault();
      setFocusIdx(next);
      const btn = gridRef.current?.querySelectorAll<HTMLButtonElement>("button")[next];
      btn?.focus();
    },
    [cards.length, focusIdx, frame.paused],
  );

  return (
    <div className="mx-auto max-w-2xl">
      {/* score strip */}
      <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-white px-4 py-2.5 shadow-sm">
        <div className="flex items-baseline gap-1.5" aria-live="polite">
          <span className="text-2xl font-bold tabular-nums text-emerald-700">{score}</span>
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">points</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="font-medium text-emerald-700">
            {matchedPairs}/{board.pairCount} matched
          </span>
          <span className={cn("font-medium", mistakes > 0 ? "text-rose-600" : "text-muted-foreground")}>
            {mistakes} {mistakes === 1 ? "miss" : "misses"}
          </span>
        </div>
      </div>

      <p className="mb-3 text-center text-sm text-muted-foreground">
        Find the English–Polish pairs. A wrong try is just practice — every pair counts!
        <span className="ml-1 hidden sm:inline">Use arrow keys + Enter to play from the keyboard.</span>
      </p>

      {/* board */}
      <div
        ref={gridRef}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4"
        role="grid"
        aria-label="Memory board — use arrow keys to move between cards, Enter to flip"
        onKeyDown={onBoardKeyDown}
      >
        {cards.map((c, i) => {
          const revealed = c.state !== "hidden";
          return (
            <div key={c.cardId} className="flip-scene h-24 sm:h-28">
              <div className={cn("flip-inner", revealed && "is-flipped")}>
                {/* cover */}
                <button
                  type="button"
                  onClick={() => {
                    setFocusIdx(i);
                    flipCard(c.cardId);
                  }}
                  onFocus={() => setFocusIdx(i)}
                  tabIndex={i === focusIdx ? 0 : -1}
                  disabled={revealed || busy || frame.paused}
                  aria-label={`Hidden card ${i + 1} of ${cards.length} — flip to reveal ${c.side === "EN" ? "an English word" : "a Polish word"}`}
                  className={cn(
                    "flip-face flex h-full w-full items-center justify-center rounded-xl border border-slate-300 bg-slate-700 text-2xl font-bold text-white/90 shadow-sm transition-colors hover:bg-slate-600 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:cursor-default",
                    i === focusIdx && !revealed && "ring-2 ring-emerald-400/60 ring-offset-2 ring-offset-transparent",
                  )}
                >
                  <span aria-hidden="true">?</span>
                </button>
                {/* word face */}
                <div
                  className={cn(
                    "flip-face flip-face-back flex h-full w-full items-center justify-center rounded-xl border p-2 text-center shadow-sm",
                    c.state === "flipped" && "border-amber-300 bg-amber-100",
                    c.state === "matched" && "elp-pop border-emerald-400 bg-emerald-100",
                    c.state === "failed" && "border-rose-300 bg-rose-100",
                    c.state === "failed" && !shakeIds.has(c.cardId) && "opacity-60 grayscale",
                  )}
                  aria-hidden={!revealed}
                >
                  <span
                    className={cn(
                      "line-clamp-3 text-sm font-semibold break-words sm:text-base",
                      c.side === "EN" ? "text-slate-900" : "text-slate-700",
                      shakeIds.has(c.cardId) && "elp-shake",
                    )}
                  >
                    {c.text}
                    <span className="ml-1 align-top text-[10px] font-bold text-slate-400">{c.side}</span>
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
