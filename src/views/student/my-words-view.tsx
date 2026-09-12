"use client";
// ============================================================================
// MyWordsView — the student's personal vocabulary list.
// Data comes from GET /api/student/words (owned by the orchestrator).
// If that endpoint is not deployed yet (404) we show a graceful "coming soon"
// state so the app never breaks. No answers are submitted from this view.
// ============================================================================

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { ApiClientError, getStudentToken } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, formatRelative, Spinner, StatusBadge } from "@/components/shared/ui-bits";
import { Flame, History, Hourglass } from "lucide-react";

export interface StudentWordRow {
  senseId: string;
  lemma: string;
  polish: string;
  status: string;
  due: boolean;
  nextReviewAt: string | null;
  streak: number;
  lapses: number;
}

type WordFilter = "all" | "due" | "LEARNING" | "REVIEWING" | "MASTERED";

const FILTERS: { key: WordFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "due", label: "Due now" },
  { key: "LEARNING", label: "Learning" },
  { key: "REVIEWING", label: "Reviewing" },
  { key: "MASTERED", label: "Mastered" },
];

function queryFor(filter: WordFilter): string {
  const sp = new URLSearchParams();
  if (filter === "due") sp.set("filter", "due");
  else if (filter !== "all") sp.set("status", filter);
  const q = sp.toString();
  return q ? `?${q}` : "";
}

async function fetchWords(filter: WordFilter): Promise<StudentWordRow[]> {
  const token = getStudentToken();
  const headers: Record<string, string> = { "X-Requested-With": "XMLHttpRequest" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`/api/student/words${queryFor(filter)}`, { headers, cache: "no-store" });
  if (!res.ok) {
    let code = "WORDS_FAILED";
    let message = `Could not load your words (${res.status})`;
    try {
      const data = (await res.json()) as { error?: { code?: string; message?: string } };
      if (data.error?.code) code = data.error.code;
      if (data.error?.message) message = data.error.message;
    } catch {
      /* not json */
    }
    throw new ApiClientError(res.status, code, message);
  }
  const data = (await res.json()) as { words?: StudentWordRow[] };
  return Array.isArray(data.words) ? data.words : [];
}

export default function MyWordsView({ onBackToDashboard }: { onBackToDashboard?: () => void }) {
  const [filter, setFilter] = useState<WordFilter>("all");
  const [words, setWords] = useState<StudentWordRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [notAvailable, setNotAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (f: WordFilter) => {
    setLoading(true);
    setError(null);
    setNotAvailable(false);
    try {
      const rows = await fetchWords(f);
      setWords(rows);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        setNotAvailable(true);
      } else {
        setError(err instanceof Error ? err.message : "Could not load your words.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  return (
    <div className="space-y-5">
      <section aria-labelledby="my-words-title">
        <h1 id="my-words-title" className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          My words
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Your personal vocabulary collection, with learning status and next review times.
        </p>
      </section>

      {/* status filters */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter words by status">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              "min-h-[44px] rounded-full border px-4 text-sm font-medium transition-colors",
              filter === f.key
                ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* states */}
      {loading && words === null ? (
        <div className="flex justify-center py-16" role="status" aria-live="polite">
          <Spinner className="h-6 w-6 text-emerald-600" />
        </div>
      ) : notAvailable ? (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              title="Your word list is coming soon"
              hint="This feature is being prepared. Your learning progress is already being tracked — check back a little later!"
              action={
                onBackToDashboard ? (
                  <Button variant="outline" className="mt-2 min-h-11" onClick={onBackToDashboard}>
                    Back to dashboard
                  </Button>
                ) : undefined
              }
            />
          </CardContent>
        </Card>
      ) : error ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="outline" className="min-h-11" onClick={() => void load(filter)}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : words !== null && words.length === 0 ? (
        <EmptyState
          title={filter === "all" ? "No words yet" : "Nothing here (yet)"}
          hint={
            filter === "all"
              ? "Practice an activity or wait for a teacher assignment — words will appear here."
              : "Try a different filter to see more of your words."
          }
        />
      ) : (
        <ul className="space-y-2">
          {(words ?? []).map((w) => (
            <li
              key={w.senseId}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-3 shadow-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-slate-900">{w.lemma}</p>
                <p className="truncate text-sm text-muted-foreground">{w.polish}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={w.status} />
                {w.due ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                    <Hourglass className="h-3 w-3" aria-hidden="true" /> due now
                  </span>
                ) : w.nextReviewAt ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <History className="h-3 w-3" aria-hidden="true" /> next {formatRelative(w.nextReviewAt)}
                  </span>
                ) : null}
                {w.streak > 0 && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700"
                    title={`${w.streak} correct answers in a row`}
                  >
                    <Flame className="h-3 w-3" aria-hidden="true" /> {w.streak}
                  </span>
                )}
                {w.lapses > 0 && (
                  <span
                    className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-500"
                    title={`${w.lapses} forgotten after learning`}
                  >
                    lapses: {w.lapses}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
