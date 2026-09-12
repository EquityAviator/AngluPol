"use client";
import { cn } from "@/lib/utils";
import { CEFR_COLORS, STATUS_COLORS, STATUS_LABELS } from "@/lib/client-types";
import { Loader2 } from "lucide-react";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-muted-foreground", className)} />;
}

export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground" role="status" aria-live="polite">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <p className="text-sm text-destructive max-w-md">{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="text-sm underline underline-offset-4 hover:text-foreground">
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
  icon: Icon,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300/80 bg-slate-50/50 py-12 px-6 text-center">
      {Icon ? (
        <div className="mb-1 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
      ) : (
        <div className="mb-1 select-none text-3xl" aria-hidden="true">
          🌱
        </div>
      )}
      <p className="font-medium">{title}</p>
      {hint && <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{hint}</p>}
      {action}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  accent,
  icon: Icon,
  iconTint = "bg-emerald-50 text-emerald-600",
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  accent?: string;
  icon?: React.ComponentType<{ className?: string }>;
  iconTint?: string;
}) {
  return (
    <div className="group relative overflow-hidden rounded-xl border bg-card p-4 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-emerald-400/0 via-emerald-400/70 to-emerald-400/0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        aria-hidden="true"
      />
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {Icon && (
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-transform duration-300 group-hover:scale-110", iconTint)} aria-hidden="true">
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", accent)}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function CefrBadge({ cefr, className }: { cefr: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold",
        CEFR_COLORS[cefr] ?? CEFR_COLORS.UNKNOWN,
        className,
      )}
      title={`CEFR level ${cefr}`}
    >
      {cefr}
    </span>
  );
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
        STATUS_COLORS[status] ?? "bg-slate-100 text-slate-700 border-slate-200",
        className,
      )}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function ProgressBar({ value, max = 100, className }: { value: number; max?: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-slate-100", className)} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Minimal horizontal bar chart (no chart library dependency). */
export function BarList({
  items,
  formatValue,
  colorClass = "bg-emerald-500",
}: {
  items: { label: string; value: number; sub?: string }[];
  formatValue?: (v: number) => string;
  colorClass?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="py-4 text-center text-sm text-muted-foreground">No data</p>;
  return (
    <div className="space-y-2">
      {items.map((it) => (
        <div key={it.label} className="flex items-center gap-3 text-sm">
          <span className="w-32 shrink-0 truncate text-muted-foreground" title={it.label}>{it.label}</span>
          <div className="h-4 flex-1 overflow-hidden rounded bg-slate-100">
            <div
              className={cn("h-full rounded transition-all", colorClass)}
              style={{ width: `${Math.max(2, Math.round((it.value / max) * 100))}%` }}
            />
          </div>
          <span className="w-14 shrink-0 text-right tabular-nums font-medium">
            {formatValue ? formatValue(it.value) : it.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export function formatRelative(iso: string | null | undefined): string {
  if (!iso) return "—";
  const diff = Date.now() - new Date(iso).getTime();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  let text: string;
  if (mins < 1) text = "just now";
  else if (mins < 60) text = `${mins}m`;
  else if (hours < 24) text = `${hours}h`;
  else if (days < 30) text = `${days}d`;
  else text = `${Math.round(days / 30)}mo`;
  if (text === "just now") return text;
  return diff >= 0 ? `${text} ago` : `in ${text}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GB", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

/** Shared accuracy colour scale (round 14) — emerald ≥75, amber ≥50, rose
 *  below; muted for null. One source so tables and cards agree everywhere. */
export function scoreToneClass(pct: number | null | undefined): string {
  if (pct == null) return "text-muted-foreground";
  if (pct >= 75) return "text-emerald-600 dark:text-emerald-400";
  if (pct >= 50) return "text-amber-600 dark:text-amber-400";
  return "text-rose-600 dark:text-rose-400";
}

/** Vertical 7-day review-forecast mini chart (pure CSS bars, no chart lib). */
export function ForecastChart({
  data,
  className,
}: {
  /** oldest → newest or newest → oldest both fine; rendered in given order */
  data: { date: string; count: number }[];
  className?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const today = new Date().toISOString().slice(0, 10);
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <div className={cn("flex items-end justify-between gap-1.5 sm:gap-2", className)} role="img" aria-label="Reviews due over the next days">
      {data.map((d) => {
        const pct = Math.round((d.count / max) * 100);
        const isToday = d.date === today;
        const label = isToday
          ? "Today"
          : dayNames[new Date(d.date + "T00:00:00Z").getUTCDay()];
        return (
          <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${d.date}: ${d.count} due`}>
            <span className={cn("text-[11px] font-bold tabular-nums", d.count > 0 ? "text-emerald-700" : "text-slate-300")}>
              {d.count}
            </span>
            <div className="flex h-16 w-full items-end overflow-hidden rounded-md bg-slate-100">
              <div
                className={cn(
                  "w-full rounded-md transition-all duration-500",
                  isToday
                    ? "bg-gradient-to-t from-emerald-600 to-emerald-400"
                    : "bg-gradient-to-t from-emerald-400/80 to-emerald-200",
                )}
                style={{ height: `${Math.max(d.count > 0 ? 8 : 2, pct)}%` }}
              />
            </div>
            <span className={cn("text-[10px] font-medium", isToday ? "font-bold text-emerald-700" : "text-muted-foreground")}>
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
