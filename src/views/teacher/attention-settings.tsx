"use client";
// ============================================================================
// AttentionSettingsCard (round 12) — per-teacher tuning of the "Needs
// attention" coaching thresholds, living in Settings → Coaching signals.
// Three sliders share clamp ranges with the server (ATTENTION_LIMITS), show a
// live value pill + what-changes explainer, and a preview line that applies
// the current draft to the live feed data ("with these thresholds, Bartek
// would be flagged for: never practiced"). Save persists via
// TeacherSettings; Reset restores defaults without a round-trip.
// ============================================================================

import { useEffect, useMemo, useState } from "react";
import { Gauge, RotateCcw, SlidersHorizontal } from "lucide-react";
import { dashboardApi } from "@/lib/api-client";
import type { AttentionResponse, AttentionSettingsResponse, AttentionThresholds } from "@/lib/client-types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { LoadingBlock, ErrorBlock } from "@/components/shared/ui-bits";
import { apiErrorMessage } from "./teacher-shell";
import { useToast } from "@/hooks/use-toast";

type Limits = AttentionSettingsResponse["limits"];

function ValuePill({ value, suffix, dirty }: { value: number; suffix?: string; dirty: boolean }) {
  return (
    <span
      className={cn(
        "elp-pop inline-flex min-w-14 items-center justify-center rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums transition-colors",
        dirty
          ? "bg-emerald-600 text-white shadow-sm"
          : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
      )}
    >
      {value}
      {suffix ? <span className="ml-0.5 font-semibold">{suffix}</span> : null}
    </span>
  );
}

/** Apply draft thresholds to the live feed rows client-side (mirror of the
 *  server rules) — powers the "who would be flagged" preview. */
function previewFlagged(
  feed: AttentionResponse | null,
  draft: AttentionThresholds,
): { name: string }[] {
  if (!feed) return [];
  const out: { name: string }[] = [];
  for (const row of feed.rows) {
    let flagged = false;
    for (const s of row.signals) {
      if (s.kind === "STRUGGLING") {
        const acc = Number(/(\d+)%/.exec(s.label)?.[1] ?? NaN);
        const answers = Number(/of (\d+) answers/.exec(s.detail)?.[1] ?? NaN);
        if (!Number.isNaN(acc) && acc < draft.struggleAccuracy && (!Number.isNaN(answers) ? answers >= draft.struggleMinAnswers : true))
          flagged = true;
      } else if (s.kind === "DUE_BACKLOG") {
        const due = Number(/(\d+) words due/.exec(s.label)?.[1] ?? NaN);
        if (!Number.isNaN(due) && due >= draft.dueBacklogMin) flagged = true;
      } else {
        flagged = true;
      }
    }
    if (flagged) out.push({ name: row.name });
  }
  return out;
}

export function AttentionSettingsCard() {
  const { toast } = useToast();
  const [state, setState] = useState<{
    loading: boolean;
    error: string | null;
    data: AttentionSettingsResponse | null;
  }>({ loading: true, error: null, data: null });
  const [draft, setDraft] = useState<AttentionThresholds | null>(null);
  const [saving, setSaving] = useState(false);
  const [feed, setFeed] = useState<AttentionResponse | null>(null);

  const load = async () => {
    setState({ loading: true, error: null, data: null });
    try {
      const [settings, attention] = await Promise.all([
        dashboardApi.attentionSettings(),
        dashboardApi.attention().catch(() => null),
      ]);
      setState({ loading: false, error: null, data: settings });
      setDraft(settings.config);
      setFeed(attention);
    } catch (err) {
      setState({ loading: false, error: apiErrorMessage(err), data: null });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const dirty = useMemo(() => {
    if (!state.data || !draft) return false;
    return JSON.stringify(draft) !== JSON.stringify(state.data.config);
  }, [draft, state.data]);

  const save = async () => {
    if (!draft || !dirty) return;
    setSaving(true);
    try {
      const res = await dashboardApi.saveAttentionSettings(draft);
      setState((s) =>
        s.data
          ? {
              ...s,
              data: {
                ...s.data,
                config: res.config,
                custom: JSON.stringify(res.config) !== JSON.stringify(s.data.defaults),
              },
            }
          : s,
      );
      setDraft(res.config);
      toast({
        title: "Coaching signals updated",
        description: "The Needs attention feed now uses these thresholds.",
      });
    } catch (err) {
      toast({ title: "Could not save", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    if (!state.data) return;
    setDraft(state.data.defaults);
  };

  if (state.loading) return <LoadingBlock label="Loading coaching settings…" />;
  if (state.error || !state.data || !draft) {
    return <ErrorBlock message={state.error ?? "Settings unavailable"} onRetry={load} />;
  }

  const { limits } = state.data;
  const flagged = previewFlagged(feed, draft);
  const flaggedSummary =
    flagged.length === 0
      ? "With these thresholds nobody is flagged right now."
      : `With these thresholds ${flagged.length === 1 ? "1 student is" : `${flagged.length} students are`} flagged: ${flagged
          .map((f) => f.name)
          .slice(0, 3)
          .join(", ")}${flagged.length > 3 ? ` +${flagged.length - 3} more` : ""}.`;

  const rows: {
    key: keyof AttentionThresholds;
    label: string;
    hint: string;
    suffix?: string;
    limits: Limits[keyof Limits];
  }[] = [
    {
      key: "struggleAccuracy",
      label: "Struggling accuracy floor",
      hint: "Flag students whose window accuracy falls below this — raise it to catch weaker dips earlier, lower it to only surface serious trouble.",
      suffix: "%",
      limits: limits.struggleAccuracy,
    },
    {
      key: "struggleMinAnswers",
      label: "Minimum answers before struggling applies",
      hint: "Skip the struggling check until a student has answered at least this many questions, so a single bad pair can't trip the alarm.",
      limits: limits.struggleMinAnswers,
    },
    {
      key: "dueBacklogMin",
      label: "Due-review backlog",
      hint: "Flag students with at least this many FSRS reviews waiting — the classic \"reviews piled up\" nudge.",
      suffix: " words",
      limits: limits.dueBacklogMin,
    },
  ];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            <SlidersHorizontal className="size-5" aria-hidden />
          </span>
          Coaching signals
          {state.data.custom && !dirty && (
            <span
              className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
              title="These thresholds differ from the platform defaults"
            >
              custom
            </span>
          )}
        </CardTitle>
        <CardDescription>
          Tune when the dashboard&apos;s &quot;Needs attention&quot; feed raises each signal. Changes apply to the feed
          immediately after saving.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="space-y-5">
          {rows.map((row) => {
            const value = draft[row.key];
            const isDirty = value !== state.data!.config[row.key];
            return (
              <div
                key={row.key}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 transition-colors focus-within:border-emerald-300 focus-within:bg-white dark:border-white/10 dark:bg-white/5 dark:focus-within:border-emerald-500/40"
              >
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor={`thr-${row.key}`} className="text-sm font-semibold">
                    {row.label}
                  </Label>
                  <ValuePill value={value} suffix={row.suffix?.trim()} dirty={isDirty} />
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{row.hint}</p>
                <Slider
                  id={`thr-${row.key}`}
                  className="mt-3 [&_[role=slider]]:size-4 [&_[role=slider]]:border-emerald-600 [&_[role=slider]]:bg-emerald-600"
                  value={[value]}
                  min={row.limits.min}
                  max={row.limits.max}
                  step={row.limits.step}
                  onValueChange={([v]) => setDraft((d) => (d ? { ...d, [row.key]: v } : d))}
                  aria-label={row.label}
                />
                <div className="mt-1 flex justify-between text-[10px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  <span>{row.limits.min}{row.suffix ?? ""}</span>
                  <span>{row.limits.max}{row.suffix ?? ""}</span>
                </div>
              </div>
            );
          })}

          {/* live preview against the current feed */}
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200/70 bg-gradient-to-r from-emerald-50 via-white to-white px-3.5 py-3 dark:border-emerald-500/25 dark:from-emerald-950/40 dark:via-white/5 dark:to-white/5">
            <Gauge className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <p className="text-xs leading-relaxed text-emerald-900 dark:text-emerald-200" role="status">
              {flaggedSummary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="h-10 gap-2 bg-emerald-600 text-white hover:bg-emerald-700"
              disabled={!dirty || saving}
              onClick={() => void save()}
            >
              {saving && (
                <span className="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />
              )}
              {dirty ? "Save thresholds" : "Saved"}
            </Button>
            <Button
              variant="outline"
              className="h-10 gap-2"
              disabled={!dirty || saving}
              onClick={reset}
              aria-label="Reset coaching thresholds to platform defaults"
            >
              <RotateCcw className="size-3.5" aria-hidden /> Reset to defaults
            </Button>
            {dirty && (
              <span className="text-xs text-amber-600 dark:text-amber-400" role="status">
                Unsaved changes
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
