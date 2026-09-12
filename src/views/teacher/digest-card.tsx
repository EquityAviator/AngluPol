"use client";
// ============================================================================
// WeeklyDigestCard (round 14) — Data view card that turns the round-11 digest
// aggregate into a live teacher workflow: preview the per-student digest for
// a chosen window, copy a plain-text summary ready to paste into an email or
// LMS message, or download the full CSV. Window is 7 / 14 / 30 days, matching
// the digest API clamp (3–30).
// ============================================================================

import { useState } from "react";
import { CalendarRange, Check, ClipboardCopy, Download, Loader2 } from "lucide-react";
import { dashboardApi } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { formatDateTime, scoreToneClass } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";

type DigestJson = Awaited<ReturnType<typeof dashboardApi.digestJson>>;

const WINDOWS = [7, 14, 30] as const;

function summaryText(d: DigestJson): string {
  const date = new Date(d.generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const lines: string[] = [];
  lines.push(`AngloPol weekly digest — last ${d.days} days (generated ${date})`);
  lines.push("");
  lines.push(
    `Class: ${d.totals.answers} answers · ${d.totals.accuracyPct != null ? `${d.totals.accuracyPct}% accuracy` : "no answers yet"} · ${d.totals.sessionsCompleted} session${d.totals.sessionsCompleted === 1 ? "" : "s"} completed`,
  );
  lines.push("");
  for (const s of d.students) {
    const bits = [
      `${s.answers} answer${s.answers === 1 ? "" : "s"}`,
      s.accuracyPct != null ? `${s.accuracyPct}% accuracy` : null,
      s.studiedToday ? "studied today" : s.streakDays > 0 ? `${s.streakDays}-day streak` : null,
      `${s.dueNow} due now`,
      `${s.badgesUnlocked}/${s.badgesTotal} badges`,
    ].filter(Boolean);
    lines.push(`• ${s.name}${s.level ? ` (${s.level})` : ""}${s.active ? "" : " [inactive]"} — ${bits.join(", ")}`);
  }
  lines.push("");
  lines.push(`Due in the next 7 days: ${d.totals.dueNext7Days} word${d.totals.dueNext7Days === 1 ? "" : "s"} across the class.`);
  return lines.join("\n");
}

export default function WeeklyDigestCard() {
  const { toast } = useToast();
  const [days, setDays] = useState<(typeof WINDOWS)[number]>(7);
  const [data, setData] = useState<DigestJson | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(false);
    setData(null);
    try {
      setData(await dashboardApi.digestJson(days));
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  const copySummary = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(summaryText(data));
      setCopied(true);
      toast({ title: "Digest summary copied", description: `Ready to paste — covers the last ${data.days} days.` });
      setTimeout(() => setCopied(false), 2400);
    } catch {
      toast({
        title: "Clipboard blocked",
        description: "Your browser refused clipboard access — use the preview below and copy manually.",
        variant: "destructive",
      });
    }
  };

  return (
    <Card className="elp-rise">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <CalendarRange className="size-5" aria-hidden />
          </span>
          Weekly digest
        </CardTitle>
        <CardDescription>
          One per-student snapshot for a check-in — preview it here, copy the text into an email or LMS message, or
          download the full CSV. Contains student names and aggregates; teacher-only.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* window pills */}
          <div className="flex overflow-hidden rounded-lg border border-slate-200 dark:border-white/10" role="group" aria-label="Digest window">
            {WINDOWS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setDays(w)}
                aria-pressed={days === w}
                className={cn(
                  "px-3 py-1.5 text-xs font-medium transition-colors",
                  days === w
                    ? "bg-emerald-600 text-white"
                    : "bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {w}d
              </button>
            ))}
          </div>
          <Button
            className="h-9 gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700"
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {loading ? "Preparing…" : data && data.days === days ? "Refresh preview" : "Preview digest"}
          </Button>
          <Button
            variant="outline"
            className="h-9 gap-1.5"
            disabled={!data || data.days !== days}
            onClick={() => void copySummary()}
          >
            {copied ? <Check className="size-4 text-emerald-600" aria-hidden /> : <ClipboardCopy className="size-4" aria-hidden />}
            {copied ? "Copied" : "Copy text summary"}
          </Button>
          <Button
            variant="outline"
            className="h-9 gap-1.5"
            onClick={() => window.open(dashboardApi.digestUrl(days), "_blank")}
            aria-label={`Download digest CSV for the last ${days} days`}
          >
            <Download className="size-4" aria-hidden /> CSV
          </Button>
        </div>

        {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">Could not load the digest — try again.</p>}

        {data && data.days === days && (
          <div className="mt-4">
            <p className="mb-2 text-xs text-muted-foreground">
              {data.students.length} student{data.students.length === 1 ? "" : "s"} · window {data.days} days ·
              generated {formatDateTime(data.generatedAt)}
            </p>
            <div className="max-h-96 overflow-y-auto rounded-lg border [scrollbar-width:thin]">
              <table className="w-full text-sm">
                <caption className="sr-only">Per-student digest for the last {data.days} days</caption>
                <thead>
                  <tr className="border-b bg-slate-50/80 text-left text-[11px] uppercase tracking-wide text-muted-foreground dark:bg-white/5">
                    <th scope="col" className="px-3 py-2 font-medium">Student</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Answers</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Accuracy</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Sessions</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Streak</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Due now</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Badges</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((s) => (
                    <tr key={s.name} className="border-b last:border-0 hover:bg-accent/40">
                      <td className="px-3 py-2 font-medium">
                        {s.name}
                        {s.level && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-bold uppercase text-slate-500 dark:bg-white/10 dark:text-slate-400">
                            {s.level}
                          </span>
                        )}
                        {!s.active && <span className="ml-1.5 text-[10px] italic text-muted-foreground">inactive</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.answers}</td>
                      <td
                        className={cn(
                          "px-3 py-2 text-right font-semibold tabular-nums",
                          scoreToneClass(s.accuracyPct),
                        )}
                      >
                        {s.accuracyPct != null ? `${s.accuracyPct}%` : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{s.sessionsCompleted}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {s.studiedToday ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400" title="Studied today">
                            {s.streakDays} ✓
                          </span>
                        ) : (
                          s.streakDays
                        )}
                      </td>
                      <td className={cn("px-3 py-2 text-right tabular-nums", s.dueNow > 0 && "font-semibold text-amber-600 dark:text-amber-400")}>
                        {s.dueNow}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                        {s.badgesUnlocked}/{s.badgesTotal}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 bg-emerald-50/60 font-semibold dark:bg-emerald-950/30">
                    <td className="px-3 py-2">All students</td>
                    <td className="px-3 py-2 text-right tabular-nums">{data.totals.answers}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{data.totals.accuracyPct != null ? `${data.totals.accuracyPct}%` : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{data.totals.sessionsCompleted}</td>
                    <td className="px-3 py-2 text-right tabular-nums">—</td>
                    <td className="px-3 py-2 text-right tabular-nums">{data.totals.dueNow}</td>
                    <td className="px-3 py-2 text-right tabular-nums">—</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
