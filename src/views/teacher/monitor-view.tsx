"use client";
// ============================================================================
// MonitorView — "Live Teacher Mirror". Left: active sessions (auto-refresh
// 5 s). Right: selected session live projection via useMonitorSocket
// (socket.io realtime service with automatic 3 s polling fallback) + recent
// events mini-feed from the REST snapshot.
// ============================================================================

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Eye,
  Layers,
  LayoutGrid,
  ListChecks,
  PenLine,
  RadioTower,
  RefreshCw,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { monitorApi } from "@/lib/api-client";
import type { MonitorSessionRow } from "@/lib/client-types";
import { ACTIVITY_LABELS } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  ProgressBar,
  formatRelative,
} from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useMonitorSocket } from "./use-monitor-socket";

type SnapshotResponse = Awaited<ReturnType<typeof monitorApi.snapshot>>;

const TYPE_ICONS: Record<string, LucideIcon> = {
  FLASHCARDS: Layers,
  MEMORY: LayoutGrid,
  QUIZ: ListChecks,
  FILL_BLANK: PenLine,
};

// ---------------------------------------------------------------------------
// Defensive mirror parsing (the mirror is published by the student client)
// ---------------------------------------------------------------------------

function num(v: unknown, dflt = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : dflt;
}
function str(v: unknown, dflt = ""): string {
  return typeof v === "string" ? v : dflt;
}
function bool(v: unknown, dflt = false): boolean {
  return typeof v === "boolean" ? v : dflt;
}
function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

type MemoryCardLite = { cardId: string; side: string; text: string; state: string };

type Projection =
  | {
      kind: "FLASHCARDS";
      index: number; total: number; direction: string;
      front: string; back: string | null; revealed: boolean;
      lastRating: number | null; correct: number; incorrect: number; finished: boolean;
    }
  | {
      kind: "MEMORY";
      cards: { cardId: string; side: string; text: string; state: string }[];
      pairCount: number; matchedPairs: number; score: number; mistakes: number; finished: boolean;
    }
  | {
      kind: "QUIZ";
      index: number; total: number; prompt: string; options: string[];
      selectedIndex: number | null; correctIndex: number | null; answered: boolean;
      lastCorrect: boolean | null; score: number; correct: number; incorrect: number; finished: boolean;
    }
  | {
      kind: "FILL_BLANK";
      index: number; total: number; sentence: string; response: string | null;
      correctAnswer: string | null; answered: boolean; lastCorrect: boolean | null;
      score: number; correct: number; incorrect: number; finished: boolean;
    }
  | { kind: "NONE" };

function parseMirror(mirror: Record<string, unknown> | null): Projection {
  if (!mirror) return { kind: "NONE" };
  const activity = str(mirror.activity).toUpperCase();

  if (activity === "FLASHCARDS") {
    return {
      kind: "FLASHCARDS",
      index: num(mirror.index),
      total: num(mirror.total),
      direction: str(mirror.direction, "EN_PL"),
      front: str(mirror.front, "—"),
      back: typeof mirror.back === "string" ? mirror.back : null,
      revealed: bool(mirror.revealed),
      lastRating: typeof mirror.lastRating === "number" ? mirror.lastRating : null,
      correct: num(mirror.correct),
      incorrect: num(mirror.incorrect),
      finished: bool(mirror.finished),
    };
  }

  if (activity === "MEMORY") {
    const rawCards = Array.isArray(mirror.cards) ? mirror.cards : [];
    const seen = new Set<string>();
    const cards: MemoryCardLite[] = [];
    for (const c of rawCards) {
      if (typeof c !== "object" || c === null) continue;
      const card = c as Record<string, unknown>;
      const id = str(card.cardId);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      cards.push({
        cardId: id,
        side: str(card.side, "EN"),
        text: str(card.text, "?"),
        state: str(card.state, "hidden"),
      });
    }
    return {
      kind: "MEMORY",
      cards,
      pairCount: num(mirror.pairCount),
      matchedPairs: num(mirror.matchedPairs),
      score: num(mirror.score),
      mistakes: num(mirror.mistakes),
      finished: bool(mirror.finished),
    };
  }

  if (activity === "QUIZ") {
    return {
      kind: "QUIZ",
      index: num(mirror.index),
      total: num(mirror.total),
      prompt: str(mirror.prompt, "—"),
      options: strArr(mirror.options),
      selectedIndex: typeof mirror.selectedIndex === "number" ? mirror.selectedIndex : null,
      correctIndex: typeof mirror.correctIndex === "number" ? mirror.correctIndex : null,
      answered: bool(mirror.answered),
      lastCorrect: typeof mirror.lastCorrect === "boolean" ? mirror.lastCorrect : null,
      score: num(mirror.score),
      correct: num(mirror.correct),
      incorrect: num(mirror.incorrect),
      finished: bool(mirror.finished),
    };
  }

  if (activity === "FILL_BLANK") {
    return {
      kind: "FILL_BLANK",
      index: num(mirror.index),
      total: num(mirror.total),
      sentence: str(mirror.sentence, "—"),
      response: typeof mirror.response === "string" ? mirror.response : null,
      correctAnswer: typeof mirror.correctAnswer === "string" ? mirror.correctAnswer : null,
      answered: bool(mirror.answered),
      lastCorrect: typeof mirror.lastCorrect === "boolean" ? mirror.lastCorrect : null,
      score: num(mirror.score),
      correct: num(mirror.correct),
      incorrect: num(mirror.incorrect),
      finished: bool(mirror.finished),
    };
  }

  return { kind: "NONE" };
}

// ---------------------------------------------------------------------------
// Projection renderers
// ---------------------------------------------------------------------------

const MEMORY_CARD_STYLES: Record<string, string> = {
  matched: "border-emerald-400 bg-emerald-100 text-emerald-900",
  flipped: "border-amber-400 bg-amber-100 text-amber-900",
  failed: "border-rose-400 bg-rose-100 text-rose-900",
  hidden: "border-slate-200 bg-slate-100 text-slate-400",
};

function ScoreChips({ correct, incorrect, extra }: { correct: number; incorrect: number; extra?: string }) {
  return (
    <div className="flex items-center gap-2 text-xs font-medium tabular-nums">
      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">✓ {correct}</span>
      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-600">✗ {incorrect}</span>
      {extra && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{extra}</span>}
    </div>
  );
}

function FinishedBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p className="mb-3 flex items-center justify-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
      <CheckCircle2 className="size-4" aria-hidden /> Session finished — great job!
    </p>
  );
}

function ProgressRow({ index, total }: { index: number; total: number }) {
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
        <span>Item {Math.min(index + 1, Math.max(total, 1))} of {total || "—"}</span>
        <span className="tabular-nums">{total > 0 ? `${Math.round(((index + 1) / total) * 100)}%` : ""}</span>
      </div>
      <ProgressBar value={index + 1} max={Math.max(total, 1)} />
    </div>
  );
}

function FlashcardsProjection({ p }: { p: Extract<Projection, { kind: "FLASHCARDS" }> }) {
  const ratingLabel = p.lastRating === 1 ? "Again" : p.lastRating === 2 ? "Hard" : p.lastRating === 3 ? "Good" : p.lastRating === 4 ? "Easy" : null;
  return (
    <div>
      <FinishedBanner show={p.finished} />
      <ProgressRow index={p.index} total={p.total} />
      <div className="flex min-h-44 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {p.direction === "PL_EN" ? "Polish → English" : "English → Polish"}
        </span>
        <span className="text-3xl font-semibold">{p.front}</span>
        {p.revealed && p.back !== null && (
          <>
            <span className="h-px w-16 bg-slate-300" aria-hidden />
            <span className="text-2xl font-medium text-emerald-700">{p.back}</span>
          </>
        )}
        {!p.revealed && <span className="text-xs text-muted-foreground">answer not revealed yet</span>}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <ScoreChips correct={p.correct} incorrect={p.incorrect} />
        {ratingLabel && (
          <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-600">
            rated: {ratingLabel}
          </span>
        )}
      </div>
    </div>
  );
}

function MemoryProjection({ p }: { p: Extract<Projection, { kind: "MEMORY" }> }) {
  const cols = p.cards.length > 16 ? "grid-cols-6" : p.cards.length > 8 ? "grid-cols-4" : "grid-cols-3";
  return (
    <div>
      <FinishedBanner show={p.finished} />
      <div className="mb-3">
        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
          <span>Pairs matched</span>
          <span className="tabular-nums">{p.matchedPairs} / {p.pairCount || "—"}</span>
        </div>
        <ProgressBar value={p.matchedPairs} max={Math.max(p.pairCount, 1)} />
      </div>
      <div className={cn("grid gap-2", cols)} role="list" aria-label="Memory board">
        {p.cards.map((c) => (
          <div
            key={c.cardId}
            role="listitem"
            className={cn(
              "flex min-h-16 items-center justify-center rounded-lg border p-2 text-center text-xs font-medium transition-colors",
              MEMORY_CARD_STYLES[c.state] ?? MEMORY_CARD_STYLES.hidden,
            )}
            title={`${c.side}: ${c.state}`}
          >
            {c.state === "hidden" ? <span className="text-lg">?</span> : <span className="line-clamp-3 break-words">{c.text}</span>}
          </div>
        ))}
      </div>
      <div className="mt-3">
        <ScoreChips correct={p.matchedPairs} incorrect={p.mistakes} extra={p.score ? `score ${Math.round(p.score)}` : undefined} />
      </div>
    </div>
  );
}

function QuizProjection({ p }: { p: Extract<Projection, { kind: "QUIZ" }> }) {
  return (
    <div>
      <FinishedBanner show={p.finished} />
      <ProgressRow index={p.index} total={p.total} />
      <p className="mb-3 rounded-xl bg-slate-50 p-4 text-center text-lg font-semibold">{p.prompt}</p>
      <ul className="space-y-2">
        {p.options.map((opt, i) => {
          const isCorrect = p.answered && p.correctIndex === i;
          const isWrongPick = p.answered && p.selectedIndex === i && p.correctIndex !== i;
          return (
            <li
              key={i}
              className={cn(
                "flex min-h-10 items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors",
                isCorrect && "border-emerald-400 bg-emerald-50 font-medium text-emerald-900",
                isWrongPick && "border-rose-400 bg-rose-50 text-rose-900",
                !isCorrect && !isWrongPick && "border-slate-200 bg-white",
              )}
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold">
                {String.fromCharCode(65 + i)}
              </span>
              <span className="min-w-0 flex-1">{opt}</span>
              {isCorrect && <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-label="correct answer" />}
              {isWrongPick && <XCircle className="size-4 shrink-0 text-rose-500" aria-label="chosen answer" />}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex items-center justify-between">
        <ScoreChips correct={p.correct} incorrect={p.incorrect} extra={p.answered && p.lastCorrect !== null ? (p.lastCorrect ? "last: correct" : "last: incorrect") : undefined} />
      </div>
      {!p.answered && <p className="mt-2 text-center text-xs text-muted-foreground">Answer highlights appear once the student responds.</p>}
    </div>
  );
}

function FillBlankProjection({ p }: { p: Extract<Projection, { kind: "FILL_BLANK" }> }) {
  return (
    <div>
      <FinishedBanner show={p.finished} />
      <ProgressRow index={p.index} total={p.total} />
      <p className="rounded-xl bg-slate-50 p-4 text-center text-lg font-semibold leading-relaxed">{p.sentence}</p>
      <div className="mt-3 rounded-lg border p-3 text-sm">
        {p.answered ? (
          <div className="space-y-1.5">
            <p className={cn("font-medium", p.lastCorrect === true ? "text-emerald-700" : p.lastCorrect === false ? "text-rose-600" : "")}>
              Student answered: <span className="font-mono">{p.response ?? "—"}</span>
              {p.lastCorrect !== null && (
                <span className={cn("ml-2 text-xs", p.lastCorrect ? "text-emerald-600" : "text-rose-500")}>
                  {p.lastCorrect ? "✓ correct" : "✗ incorrect"}
                </span>
              )}
            </p>
            {p.correctAnswer !== null && (
              <p className="text-muted-foreground">
                Correct answer: <span className="font-mono text-foreground">{p.correctAnswer}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="text-center text-muted-foreground">Student is typing…</p>
        )}
      </div>
      <div className="mt-3">
        <ScoreChips correct={p.correct} incorrect={p.incorrect} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Session panel (right side)
// ---------------------------------------------------------------------------

function TransportPill({ transport, pollError }: { transport: string; pollError: string | null }) {
  const map: Record<string, { label: string; cls: string }> = {
    socket: { label: "Live · realtime", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    polling: { label: "Live · polling (3s)", cls: "bg-amber-50 text-amber-700 border-amber-200" },
    connecting: { label: "Connecting…", cls: "bg-slate-100 text-slate-600 border-slate-200" },
    offline: { label: "Offline", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  };
  const cfg = map[transport] ?? map.connecting;
  return (
    <span title={pollError ?? undefined} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium", cfg.cls)}>
      <span className={cn("size-1.5 rounded-full", transport === "socket" ? "bg-emerald-500" : transport === "polling" ? "bg-amber-500" : "bg-slate-400")} />
      {cfg.label}
    </span>
  );
}

function SessionMonitor({ id }: { id: string }) {
  const [snap, setSnap] = useState<SnapshotResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const sock = useMonitorSocket(id);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const s = await monitorApi.snapshot(id);
        if (alive) {
          setSnap(s);
          setError(null);
          setLoading(false);
        }
      } catch (err) {
        if (alive) {
          setError(err instanceof Error ? err.message : "Could not load session");
          setLoading(false);
        }
      }
    };
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id]);

  // reconcile: prefer the freshest mirror by version (socket vs REST snapshot)
  const restVersion = snap?.session.mirrorVersion ?? 0;
  const useSocketMirror = sock.mirrorVersion >= restVersion && (sock.mirror !== null || restVersion === 0);
  const mirror = useSocketMirror ? sock.mirror : (snap?.session.mirror ?? null);
  const projection = parseMirror(mirror);
  const session = snap?.session ?? null;

  if (loading && !snap) return <LoadingBlock label="Connecting to session…" />;
  if (error && !snap) return <ErrorBlock message={error} />;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {session?.student.name ?? "Student"}
              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                {session ? ACTIVITY_LABELS[session.type] ?? session.type : ""}
              </span>
              {session && <span className="text-xs font-normal text-muted-foreground">{session.title}</span>}
            </CardTitle>
            <CardDescription className="mt-1">
              Started {formatRelative(session?.startedAt ?? null)} · {" "}
              <span className="text-emerald-600">✓ {session?.correctCount ?? 0}</span>{" "}
              <span className="text-rose-500">✗ {session?.incorrectCount ?? 0}</span>
              {" "}· updated {sock.lastUpdateAt ? formatRelative(new Date(sock.lastUpdateAt).toISOString()) : "waiting"}
            </CardDescription>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <TransportPill transport={sock.transport} pollError={sock.pollError} />
            <span className="text-[11px] text-muted-foreground">mirror v{Math.max(sock.mirrorVersion, restVersion)}</span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {projection.kind === "NONE" ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-12">
            <Eye className="size-6 text-slate-300" aria-hidden />
            <p className="font-medium">Awaiting live state from student…</p>
            <p className="max-w-sm text-center text-sm text-muted-foreground">
              Session stats refresh automatically. The live projection appears as soon as the student publishes
              their activity state.
            </p>
          </div>
        ) : projection.kind === "FLASHCARDS" ? (
          <FlashcardsProjection p={projection} />
        ) : projection.kind === "MEMORY" ? (
          <MemoryProjection p={projection} />
        ) : projection.kind === "QUIZ" ? (
          <QuizProjection p={projection} />
        ) : (
          <FillBlankProjection p={projection} />
        )}

        {/* recent events */}
        <div className="mt-5 border-t pt-3">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recent events</p>
          {(snap?.recentEvents ?? []).length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">No events yet in this session.</p>
          ) : (
            <ul className="max-h-40 space-y-0.5 overflow-y-auto">
              {(snap?.recentEvents ?? []).map((e) => (
                <li key={e.sequence} className="flex min-h-8 items-center gap-2 text-xs">
                  {e.correct === true && <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden />}
                  {e.correct === false && <XCircle className="size-3.5 text-rose-500" aria-hidden />}
                  {e.correct === null && <span className="w-3.5" aria-hidden />}
                  <span className="w-32 shrink-0 truncate text-muted-foreground">{e.type.toLowerCase().replaceAll("_", " ")}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{e.lemma ?? "—"}</span>
                  <span className="shrink-0 text-muted-foreground">{formatRelative(e.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export default function MonitorView({ focusSessionId }: { focusSessionId: string | null }) {
  const [sessions, setSessions] = useState<MonitorSessionRow[]>([]);
  const [serverTime, setServerTime] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(focusSessionId);

  const loadSessions = useCallback(async () => {
    try {
      const res = await monitorApi.sessions();
      setSessions(res.sessions);
      setServerTime(res.serverTime);
      setListError(null);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Could not load sessions");
    } finally {
      setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
    const t = setInterval(() => void loadSessions(), 5000);
    return () => clearInterval(t);
  }, [loadSessions]);

  useEffect(() => {
    if (focusSessionId) setSelectedId(focusSessionId);
  }, [focusSessionId]);

  // auto-focus the most recent session on first load (desktop monitor UX)
  useEffect(() => {
    if (!listLoading && selectedId === null && sessions.length > 0) {
      setSelectedId(sessions[0].id);
    }
  }, [listLoading, selectedId, sessions]);

  const select = (id: string) => {
    setSelectedId(id);
    navigate(`/teacher/monitor/${id}`);
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <RadioTower className="size-6 text-emerald-600" aria-hidden />
            Live monitor
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Watch structured activity state as students practice — no video, no audio, just learning in progress.
          </p>
        </div>
        <Button variant="outline" className="h-10 gap-2" onClick={() => void loadSessions()} aria-label="Refresh sessions list">
          <RefreshCw className={cn("size-4", listLoading && "animate-spin")} /> Refresh
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        {/* session list */}
        <Card className="h-fit">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Active sessions
            </CardTitle>
            {serverTime && (
              <CardDescription>server time {formatRelative(serverTime).replace(" ago", " ago (sync)")}</CardDescription>
            )}
          </CardHeader>
          <CardContent className="pt-0">
            {listLoading && sessions.length === 0 ? (
              <LoadingBlock label="Loading…" />
            ) : listError && sessions.length === 0 ? (
              <ErrorBlock message={listError} onRetry={() => void loadSessions()} />
            ) : sessions.length === 0 ? (
              <EmptyState title="No active sessions" hint="Sessions appear when a student starts an activity." />
            ) : (
              <ul className="max-h-[480px] space-y-1 overflow-y-auto">
                {sessions.map((s) => {
                  const Icon = TYPE_ICONS[s.type] ?? Layers;
                  const active = selectedId === s.id;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => select(s.id)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "flex w-full min-h-14 items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors",
                          active ? "border-emerald-300 bg-emerald-50" : "border-transparent hover:bg-accent",
                        )}
                      >
                        <span className="relative flex size-2 shrink-0" title="live">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{s.student.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {ACTIVITY_LABELS[s.type] ?? s.type} · {s.hasMirror ? `item ${s.currentIndex + 1}` : "starting…"} · {formatRelative(s.lastUpdate)}
                          </span>
                        </span>
                        <Icon className={cn("size-4 shrink-0", active ? "text-emerald-600" : "text-slate-400")} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* live projection */}
        <div>
          {selectedId ? (
            <SessionMonitor key={selectedId} id={selectedId} />
          ) : (
            <EmptyState
              title="Select a session"
              hint="Pick a live session on the left to watch its structured state update in real time."
            />
          )}
        </div>
      </div>
    </div>
  );
}
