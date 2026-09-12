"use client";
// ============================================================================
// Shared attention-signal atoms (round 13) — extracted from needs-attention.tsx
// so the dashboard feed AND the student-profile coaching banner render
// identical chips. Also hosts the mini event-glyph mapping used by the
// hover activity preview (same icon semantics as the dashboard event feed).
// ============================================================================

import {
  CalendarClock,
  CheckCircle2,
  CircleHelp,
  Layers,
  ShieldAlert,
  TrendingDown,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { AttentionKind, AttentionSeverity, AttentionSignal } from "@/lib/client-types";
import { cn } from "@/lib/utils";

export const KIND_META: Record<AttentionKind, { icon: LucideIcon; high: string; medium: string }> = {
  STRUGGLING: {
    icon: TrendingDown,
    high: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-500/30",
    medium: "",
  },
  GONE_QUIET: {
    icon: ShieldAlert,
    high: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-500/30",
    medium: "",
  },
  STREAK_AT_RISK: {
    icon: CalendarClock,
    high: "",
    medium: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-500/30",
  },
  DUE_BACKLOG: {
    icon: Layers,
    high: "",
    medium: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-500/30",
  },
};

export const SEVERITY_EDGE: Record<AttentionSeverity, string> = {
  high: "border-l-rose-400 dark:border-l-rose-500/60",
  medium: "border-l-amber-300 dark:border-l-amber-500/50",
};

export function SignalChip({ signal }: { signal: AttentionSignal }) {
  const meta = KIND_META[signal.kind];
  const Icon = meta.icon;
  const tint = signal.severity === "high" ? meta.high : meta.medium;
  return (
    <span
      title={signal.detail}
      aria-label={signal.detail}
      className={cn(
        "elp-pop inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
        tint || "bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/10 dark:text-slate-300 dark:border-white/10",
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {signal.label}
    </span>
  );
}

/** Mini event glyph for hover previews — mirrors the dashboard event feed. */
export function eventGlyph(type: string, correct: boolean | null): { Icon: LucideIcon; className: string } {
  const t = type.toUpperCase();
  if (t.includes("ANSWER") || t.includes("REVIEW") || t.includes("GRADE")) {
    if (correct === true) return { Icon: CheckCircle2, className: "text-emerald-600" };
    if (correct === false) return { Icon: XCircle, className: "text-rose-500" };
    return { Icon: CircleHelp, className: "text-muted-foreground" };
  }
  return { Icon: CircleHelp, className: "text-muted-foreground" };
}
