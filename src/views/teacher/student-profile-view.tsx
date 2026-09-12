"use client";
// ============================================================================
// StudentProfileView — full teacher view of one student:
//   header + edit + activate/deactivate, state StatCards, and tabs:
//   Overview · Vocabulary (state controls + bulk actions) · Due reviews ·
//   Difficult words · Sessions · Activity timeline · Assignments & events.
// ============================================================================

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Asterisk,
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  Medal,
  MoreHorizontal,
  Pencil,
  Trophy,
  UserRoundCheck,
  UserRoundX,
  Zap,
} from "lucide-react";
import { studentsApi } from "@/lib/api-client";
import ActivityTimelineTab from "./activity-timeline-tab";
import type { AchievementView, LearningStateRow, StudentProfileResponse } from "@/lib/client-types";
import { ACTIVITY_LABELS, type ActivityTypeValue } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";
import { BADGE_ICONS } from "@/components/shared/badge-icons";
import SimpleBarChart from "@/components/shared/simple-bar-chart";
import {
  BarList,
  CefrBadge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  StatCard,
  StatusBadge,
  formatDateTime,
  formatRelative,
  scoreToneClass,
} from "@/components/shared/ui-bits";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { StatusChip, apiErrorMessage, formatPct, useAsyncData, useDebounced } from "./teacher-shell";
import { ForecastChart } from "@/components/shared/ui-bits";
import { ProfileCoachingSignals } from "./profile-coaching-signals";

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const STATUSES = ["ASSIGNED", "ENCOUNTERED", "LEARNING", "REVIEWING", "MASTERED", "RETIRED"] as const;
type BulkAction =
  | "MARK_KNOWN"
  | "MARK_UNKNOWN"
  | "FORCE_LEARNING"
  | "FORCE_REVIEW"
  | "RESET_PROGRESS"
  | "REMOVE"
  | "OVERRIDE_STATUS";

const BULK_LABELS: Record<BulkAction, string> = {
  MARK_KNOWN: "Mark known",
  MARK_UNKNOWN: "Mark unknown",
  FORCE_LEARNING: "Force learning",
  FORCE_REVIEW: "Force review",
  RESET_PROGRESS: "Reset progress",
  REMOVE: "Remove from learning",
  OVERRIDE_STATUS: "Assign status…",
};

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

interface SummaryShape {
  student: { id: string; name: string; notes: string | null; level: string | null; active: boolean; lastAccessAt: string | null; createdAt: string; tokenHint: string; xp: number; streakDays: number; streakLastDay: string | null };
  /** keyed by lowercase learning state ("assigned"…"mastered") */
  counts: Record<string, number>;
  dueCount: number;
  assignmentCount: number;
}

function ProfileHeader({
  summary,
  badges,
  onEdit,
  onToggleActive,
}: {
  summary: SummaryShape;
  badges?: AchievementView[];
  onEdit: () => void;
  onToggleActive: () => void;
}) {
  const s = summary.student;
  const badgeCount = badges?.filter((b) => b.unlocked).length ?? 0;
  const badgeTotal = badges?.length ?? 0;
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <button
          type="button"
          onClick={() => navigate("/teacher/students")}
          className="mb-1 inline-flex h-8 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          aria-label="Back to students list"
        >
          <ArrowLeft className="size-4" aria-hidden /> Students
        </button>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {s.name}
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
              s.active
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-slate-100 text-slate-500",
            )}
          >
            <span className={cn("size-2 rounded-full", s.active ? "bg-emerald-500" : "bg-slate-400")} />
            {s.active ? "Active" : "Inactive"}
          </span>
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {s.level && <span>Level <span className="font-medium text-foreground">{s.level}</span></span>}
          <span className="inline-flex items-center gap-1">
            <Zap className="size-3.5 text-amber-500" fill="currentColor" aria-hidden />
            <span className="font-medium text-foreground tabular-nums">{s.xp} XP</span>
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1",
              s.streakLastDay === new Date().toISOString().slice(0, 10) ? "font-medium text-orange-600" : "",
            )}
            title={s.streakLastDay ? `Last study day ${s.streakLastDay}` : "No study streak yet"}
          >
            <Flame className={cn("size-3.5", s.streakDays > 0 ? "text-orange-500" : "text-slate-400")} aria-hidden />
            <span className="tabular-nums">{s.streakDays}-day streak</span>
          </span>
          {badgeCount > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-emerald-800"
              title={`${badgeCount} of ${badgeTotal} achievement badges unlocked`}
            >
              <Medal className="size-3.5 text-emerald-600" aria-hidden /> {badgeCount}/{badgeTotal} badges
            </span>
          )}
          <span>Last access <span className="font-medium text-foreground">{formatRelative(s.lastAccessAt)}</span></span>
          <span>Joined {formatDateTime(s.createdAt)}</span>
          <span className="font-mono text-xs">token ···{s.tokenHint ? s.tokenHint.slice(-4) : ""}</span>
        </div>
        {s.notes && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{s.notes}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <a
          href={`/api/teacher/students/${s.id}/report`}
          download
          className="inline-flex h-10 items-center gap-2 rounded-md border border-input bg-background px-4 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 focus-visible:outline-none"
          aria-label={`Download CSV progress report for ${s.name}`}
          title="Download this student's full progress report (CSV)"
        >
          <Download className="size-4" aria-hidden /> Report
        </a>
        <Button variant="outline" className="h-10 gap-2" onClick={onEdit} aria-label="Edit student details">
          <Pencil className="size-4" aria-hidden /> Edit
        </Button>
        <Button
          variant={s.active ? "outline" : "default"}
          className={cn("h-10 gap-2", !s.active && "bg-emerald-600 text-white hover:bg-emerald-700")}
          onClick={onToggleActive}
          aria-label={s.active ? "Deactivate student" : "Activate student"}
        >
          {s.active ? <UserRoundX className="size-4" aria-hidden /> : <UserRoundCheck className="size-4" aria-hidden />}
          {s.active ? "Deactivate" : "Activate"}
        </Button>
      </div>
    </div>
  );
}

function EditStudentDialog({
  open,
  onOpenChange,
  summary,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  summary: SummaryShape;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(summary.student.name);
  const [notes, setNotes] = useState(summary.student.notes ?? "");
  const [level, setLevel] = useState(summary.student.level ?? "none");
  const [busy, setBusy] = useState(false);

  // re-sync the form whenever the dialog opens for a student
  useEffect(() => {
    if (!open) return;
    setName(summary.student.name);
    setNotes(summary.student.notes ?? "");
    setLevel(summary.student.level ?? "none");
     
  }, [open, summary.student.id]);

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await studentsApi.update(summary.student.id, {
        name: name.trim(),
        notes: notes.trim() || null,
        level: level === "none" ? null : level,
      });
      toast({ title: "Student updated" });
      onOpenChange(false);
      onSaved();
    } catch (err) {
      toast({ title: "Update failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit student</DialogTitle>
          <DialogDescription>Only this student&apos;s own record is affected.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-name">Name</Label>
            <Input id="edit-name" className="h-10" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-level">Level</Label>
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger className="h-10 w-full" aria-label="Level">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not set</SelectItem>
                {CEFR_LEVELS.map((l) => (
                  <SelectItem key={l} value={l}>{l}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-notes">Notes</Label>
            <Textarea id="edit-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button className="h-10" onClick={() => void save()} disabled={busy || !name.trim()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Vocabulary (states) tab — filters, table, row menu, bulk bar
// ---------------------------------------------------------------------------

function StatesTab({ studentId }: { studentId: string }) {
  const { toast } = useToast();
  const [statusFilter, setStatusFilter] = useState("all");
  const [dueOnly, setDueOnly] = useState(false);
  const [difficultOnly, setDifficultOnly] = useState(false);
  const [cefr, setCefr] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(query);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{ action: BulkAction; ids: string[] } | null>(null);
  const [overrideOpen, setOverrideOpen] = useState<{ ids: string[] } | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<string>("MASTERED");

  const filter = dueOnly ? "due" : difficultOnly ? "difficult" : statusFilter === "all" ? undefined : statusFilter;

  const states = useAsyncData(
    () =>
      studentsApi.states(studentId, {
        filter,
        q: q || undefined,
        cefr: cefr === "all" ? undefined : cefr,
        page,
        pageSize: 25,
      }),
    [studentId, filter, q, cefr, page],
  );

  const rows = states.data?.states ?? [];
  const total = states.data?.total ?? 0;
  const pageSize = states.data?.pageSize ?? 25;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const allPageSelected = rows.length > 0 && rows.every((r) => selected.has(r.senseId));

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) rows.forEach((r) => next.delete(r.senseId));
      else rows.forEach((r) => next.add(r.senseId));
      return next;
    });
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runBulk = async (action: BulkAction, ids: string[], status?: string) => {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const res = await studentsApi.statesBulk(studentId, {
        action,
        senseIds: ids,
        ...(action === "OVERRIDE_STATUS" && status ? { status } : {}),
      });
      toast({
        title: `${BULK_LABELS[action]} applied`,
        description: `${res.affected} entr${res.affected === 1 ? "y" : "ies"} updated.`,
      });
      setSelected(new Set());
      states.reload();
    } catch (err) {
      toast({ title: "Command failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const askBulk = (action: BulkAction, ids: string[]) => {
    if (action === "RESET_PROGRESS" || action === "REMOVE") {
      setPendingConfirm({ action, ids });
      return;
    }
    if (action === "OVERRIDE_STATUS") {
      setOverrideOpen({ ids });
      return;
    }
    void runBulk(action, ids);
  };

  const accuracy = (r: LearningStateRow): string =>
    formatPct(r.correctCount, r.correctCount + r.incorrectCount);

  const menu = (ids: string[]) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-10 w-10 p-0"
          aria-label={ids.length > 1 ? `Actions for ${ids.length} selected words` : "Word actions"}
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => askBulk("MARK_KNOWN", ids)}>
          Mark known
        </DropdownMenuItem>
        <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => askBulk("MARK_UNKNOWN", ids)}>
          Mark unknown
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => askBulk("FORCE_LEARNING", ids)}>
          Force learning
        </DropdownMenuItem>
        <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => askBulk("FORCE_REVIEW", ids)}>
          Force review
        </DropdownMenuItem>
        <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => askBulk("OVERRIDE_STATUS", ids)}>
          {BULK_LABELS.OVERRIDE_STATUS}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => askBulk("RESET_PROGRESS", ids)}>
          Reset progress
        </DropdownMenuItem>
        <DropdownMenuItem
          className="h-10 cursor-pointer text-destructive focus:text-destructive"
          onSelect={() => askBulk("REMOVE", ids)}
        >
          {BULK_LABELS.REMOVE}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-4">
      {/* filters */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Label htmlFor="states-q" className="sr-only">Search vocabulary</Label>
          <Input
            id="states-q"
            className="h-10"
            placeholder="Search word or translation…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">Status</Label>
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v);
              setDueOnly(false);
              setDifficultOnly(false);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-10 w-40" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All states</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">CEFR</Label>
          <Select
            value={cefr}
            onValueChange={(v) => {
              setCefr(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-10 w-28" aria-label="Filter by CEFR">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {CEFR_LEVELS.map((l) => (
                <SelectItem key={l} value={l}>{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="flex h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
          <Checkbox
            checked={dueOnly}
            onCheckedChange={(v) => {
              setDueOnly(v === true);
              setPage(1);
            }}
            aria-label="Only due for review"
          />
          Due only
        </label>
        <label className="flex h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
          <Checkbox
            checked={difficultOnly}
            onCheckedChange={(v) => {
              setDifficultOnly(v === true);
              setPage(1);
            }}
            aria-label="Only difficult words"
          />
          Difficult
        </label>
      </div>

      {/* bulk bar */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2">
          <span className="px-2 text-sm font-medium text-emerald-900">
            {selected.size} selected
          </span>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => askBulk("MARK_KNOWN", [...selected])}>Mark known</Button>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => askBulk("MARK_UNKNOWN", [...selected])}>Mark unknown</Button>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => askBulk("FORCE_LEARNING", [...selected])}>Force learning</Button>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => askBulk("FORCE_REVIEW", [...selected])}>Force review</Button>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => askBulk("RESET_PROGRESS", [...selected])}>Reset</Button>
          <Button variant="outline" className="h-10" disabled={busy} onClick={() => askBulk("OVERRIDE_STATUS", [...selected])}>Assign status…</Button>
          <Button
            variant="outline"
            className="h-10 border-rose-200 text-rose-700 hover:bg-rose-50"
            disabled={busy}
            onClick={() => askBulk("REMOVE", [...selected])}
          >
            Remove
          </Button>
          <Button variant="ghost" className="h-10" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      {/* table */}
      <div className="overflow-hidden rounded-xl border bg-card">
        {states.loading && rows.length === 0 ? (
          <LoadingBlock label="Loading vocabulary states…" />
        ) : states.error ? (
          <ErrorBlock message={states.error} onRetry={states.reload} />
        ) : rows.length === 0 ? (
          <EmptyState title="No vocabulary here" hint="Adjust the filters, or assign words from the Vocabulary page." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-sm">
              <thead>
                <tr className="border-b bg-slate-50/80 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2.5">
                    <Checkbox
                      checked={allPageSelected}
                      onCheckedChange={toggleAll}
                      aria-label="Select all words on this page"
                    />
                  </th>
                  <th className="px-3 py-2.5 font-medium">Word</th>
                  <th className="px-3 py-2.5 font-medium">CEFR</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Due</th>
                  <th className="px-3 py-2.5 font-medium">Stability</th>
                  <th className="px-3 py-2.5 font-medium">Difficulty</th>
                  <th className="px-3 py-2.5 font-medium">Streak</th>
                  <th className="px-3 py-2.5 font-medium">Lapses</th>
                  <th className="px-3 py-2.5 font-medium">Accuracy</th>
                  <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.senseId} className={cn("border-b last:border-0", selected.has(r.senseId) && "bg-emerald-50/50")}>
                    <td className="px-3 py-2.5">
                      <Checkbox
                        checked={selected.has(r.senseId)}
                        onCheckedChange={() => toggleOne(r.senseId)}
                        aria-label={`Select ${r.sense.lemma}`}
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium">{r.sense.lemma}</p>
                      <p className="text-xs text-muted-foreground">{r.sense.polish}</p>
                    </td>
                    <td className="px-3 py-2.5"><CefrBadge cefr={r.sense.cefr} /></td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex items-center gap-1">
                        <StatusBadge status={r.status} />
                        {r.manualOverride && (
                          <span title={`Manual override by teacher${r.overrideNote ? `: ${r.overrideNote}` : ""}`}>
                            <Asterisk className="size-3.5 text-amber-600" aria-label="Manual override" />
                          </span>
                        )}
                      </span>
                    </td>
                    <td className={cn("px-3 py-2.5 text-xs", r.due ? "font-medium text-rose-600" : "text-muted-foreground")}>
                      {r.nextReviewAt ? formatDateTime(r.nextReviewAt) : "—"}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{r.stability != null ? r.stability.toFixed(1) : "—"}</td>
                    <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{r.difficulty != null ? r.difficulty.toFixed(1) : "—"}</td>
                    <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{r.streak}</td>
                    <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{r.lapses}</td>
                    <td className="px-3 py-2.5 tabular-nums">{accuracy(r)}</td>
                    <td className="px-3 py-2.5 text-right">{menu([r.senseId])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* pagination */}
      {rows.length > 0 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <span className="text-muted-foreground">{total} words · page {page} of {pageCount}</span>
          <Button variant="outline" className="h-10" size="icon" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
            <ChevronLeft className="size-4" />
          </Button>
          <Button variant="outline" className="h-10" size="icon" disabled={page >= pageCount} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
            <ChevronRight className="size-4" />
          </Button>
        </div>
      )}

      {/* destructive confirm */}
      <AlertDialog open={pendingConfirm !== null} onOpenChange={(o) => !o && setPendingConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingConfirm?.action === "REMOVE" ? "Remove from learning?" : "Reset progress?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingConfirm?.action === "REMOVE"
                ? "The selected words will be retired for this student (history is kept in the audit log)."
                : "FSRS scheduling data for the selected words will be reset to the ASSIGNED state for this student."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-10"
              onClick={(e) => {
                e.preventDefault();
                const pc = pendingConfirm;
                setPendingConfirm(null);
                if (pc) void runBulk(pc.action, pc.ids);
              }}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* override status dialog */}
      <Dialog open={overrideOpen !== null} onOpenChange={(o) => !o && setOverrideOpen(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Assign status override</DialogTitle>
            <DialogDescription>
              Applies to {overrideOpen?.ids.length ?? 0} word{(overrideOpen?.ids.length ?? 0) === 1 ? "" : "s"} for
              this student only. The override holds until the next review.
            </DialogDescription>
          </DialogHeader>
          <Select value={overrideStatus} onValueChange={setOverrideStatus}>
            <SelectTrigger className="h-10 w-full" aria-label="Override status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.filter((s) => s !== "RETIRED").map((s) => (
                <SelectItem key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" className="h-10" onClick={() => setOverrideOpen(null)}>Cancel</Button>
            <Button
              className="h-10"
              onClick={() => {
                const ids = overrideOpen?.ids ?? [];
                setOverrideOpen(null);
                void runBulk("OVERRIDE_STATUS", ids, overrideStatus);
              }}
            >
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Other tabs
// ---------------------------------------------------------------------------

function SimpleListTable({
  headers,
  children,
}: {
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b bg-slate-50/80 text-left text-xs uppercase tracking-wide text-muted-foreground">
              {headers.map((h) => (
                <th key={h} className="px-4 py-2.5 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </div>
  );
}

function DueTab({ profile }: { profile: StudentProfileResponse }) {
  if (profile.due.length === 0) {
    return <EmptyState title="Nothing due" hint="This student is fully caught up with reviews." />;
  }
  return (
    <SimpleListTable headers={["Word", "Polish", "Due at", "Status", "Stability"]}>
      {profile.due.map((d) => (
        <tr key={d.senseId} className="border-b last:border-0">
          <td className="px-4 py-2.5 font-medium">{d.lemma}</td>
          <td className="px-4 py-2.5 text-muted-foreground">{d.polish}</td>
          <td className="px-4 py-2.5 text-xs text-rose-600">{d.dueAt ? formatDateTime(d.dueAt) : "—"}</td>
          <td className="px-4 py-2.5"><StatusBadge status={d.status} /></td>
          <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{d.stability != null ? d.stability.toFixed(1) : "—"}</td>
        </tr>
      ))}
    </SimpleListTable>
  );
}

function DifficultTab({ profile }: { profile: StudentProfileResponse }) {
  if (profile.difficult.length === 0) {
    return <EmptyState title="No difficult words" hint="Words with lapses will be listed here." />;
  }
  return (
    <SimpleListTable headers={["Word", "Polish", "Lapses", "Difficulty", "Streak", "Reviews", "Accuracy", "Status"]}>
      {profile.difficult.map((d) => (
        <tr key={d.senseId} className="border-b last:border-0">
          <td className="px-4 py-2.5 font-medium">{d.lemma}</td>
          <td className="px-4 py-2.5 text-muted-foreground">{d.polish}</td>
          <td className="px-4 py-2.5">
            <span className="inline-flex items-center gap-1 font-medium text-rose-600">
              <AlertTriangle className="size-3.5" aria-hidden /> {d.lapses}
            </span>
          </td>
          <td className="px-4 py-2.5 tabular-nums">{d.difficulty != null ? d.difficulty.toFixed(1) : "—"}</td>
          <td className="px-4 py-2.5 tabular-nums">{d.streak}</td>
          <td className="px-4 py-2.5 tabular-nums">{d.reviewCount}</td>
          <td className="px-4 py-2.5 tabular-nums">{formatPct(d.correctCount, d.reviewCount)}</td>
          <td className="px-4 py-2.5"><StatusBadge status={d.status} /></td>
        </tr>
      ))}
    </SimpleListTable>
  );
}

function SessionsTab({ profile }: { profile: StudentProfileResponse }) {
  if (profile.sessions.length === 0) {
    return <EmptyState title="No sessions yet" hint="Practice sessions will appear here once the student starts." />;
  }
  return (
    <SimpleListTable headers={["Activity", "Status", "Score", "Correct", "Incorrect", "Started", "Ended"]}>
      {profile.sessions.map((s) => (
        <tr key={s.id} className="border-b last:border-0">
          <td className="px-4 py-2.5 font-medium">{s.title ?? ACTIVITY_LABELS[s.type] ?? s.type}</td>
          <td className="px-4 py-2.5"><StatusChip status={s.status} /></td>
          <td className={cn("px-4 py-2.5 font-semibold tabular-nums", scoreToneClass(s.score))}>{s.score != null ? `${Math.round(s.score)}%` : "—"}</td>
          <td className="px-4 py-2.5 tabular-nums text-emerald-600">{s.correctCount}</td>
          <td className="px-4 py-2.5 tabular-nums text-rose-500">{s.incorrectCount}</td>
          <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDateTime(s.startedAt)}</td>
          <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDateTime(s.endedAt)}</td>
        </tr>
      ))}
    </SimpleListTable>
  );
}

function AssignmentsTab({ profile }: { profile: StudentProfileResponse }) {
  return (
    <div className="space-y-6">
      {profile.assignments.length === 0 ? (
        <EmptyState title="No assignments" hint="Assign activities from the Activities page." />
      ) : (
        <SimpleListTable headers={["Activity", "Type", "Status", "Due", "Created"]}>
          {profile.assignments.map((a) => (
            <tr key={a.id} className="border-b last:border-0">
              <td className="px-4 py-2.5 font-medium">{a.activity.title}</td>
              <td className="px-4 py-2.5 text-muted-foreground">{ACTIVITY_LABELS[a.activity.type] ?? a.activity.type}</td>
              <td className="px-4 py-2.5"><StatusChip status={a.status} /></td>
              <td className="px-4 py-2.5 text-xs text-muted-foreground">{a.dueAt ? formatDateTime(a.dueAt) : "—"}</td>
              <td className="px-4 py-2.5 text-xs text-muted-foreground">{formatDateTime(a.createdAt)}</td>
            </tr>
          ))}
        </SimpleListTable>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Recent events</CardTitle>
          <CardDescription>Latest raw learning events for this student.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          {profile.recentEvents.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">No events yet.</p>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {profile.recentEvents.map((e) => (
                <li key={e.id} className="flex min-h-10 items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-accent">
                  <span className="w-40 shrink-0 truncate text-xs text-muted-foreground">{e.type.toLowerCase().replaceAll("_", " ")}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{e.lemma ?? "—"}</span>
                  {e.correct !== null && (
                    <span className={cn("shrink-0 text-xs font-medium", e.correct ? "text-emerald-600" : "text-rose-500")}>
                      {e.correct ? "correct" : "incorrect"}
                    </span>
                  )}
                  <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">{formatRelative(e.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function OverviewTab({ profile }: { profile: StudentProfileResponse }) {
  const perfEntries = Object.entries(profile.performance);
  const perfChart = perfEntries.map(([type, v]) => ({
    label: ACTIVITY_LABELS[type as ActivityTypeValue] ?? type,
    value: v.correct + v.incorrect > 0 ? Math.round((v.correct / (v.correct + v.incorrect)) * 100) : 0,
  }));

  const badgeUnlocked = profile.achievements?.filter((b) => b.unlocked).length ?? 0;

  return (
    <div className="space-y-6">
      {/* live coaching signals — same server truth as the dashboard feed */}
      <ProfileCoachingSignals studentId={profile.student.id} />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Assigned" value={profile.counts.assigned} />
        <StatCard label="Encountered" value={profile.counts.encountered} />
        <StatCard label="Learning" value={profile.counts.learning} />
        <StatCard label="Reviewing" value={profile.counts.reviewing} />
        <StatCard label="Mastered" value={profile.counts.mastered} accent="text-emerald-600" />
        <StatCard
          label="Due"
          value={profile.due.length}
          accent={profile.due.length > 0 ? "text-amber-600" : undefined}
          hint={`${profile.totalReviews} total reviews`}
        />
      </div>

      {/* achievements — same badge rules the student sees (teacher visibility) */}
      {profile.achievements && profile.achievements.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Trophy className="size-4 text-amber-500" aria-hidden />
              Achievements
            </CardTitle>
            <CardDescription>
              {badgeUnlocked} of {profile.achievements.length} milestone badges unlocked — the same rules the student sees.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Badges">
              {profile.achievements.map((b) => (
                <BadgeMiniChip key={b.id} badge={b} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Review forecast</CardTitle>
            <CardDescription>Reviews the FSRS scheduler plans for the next 7 days.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {profile.forecast?.length ? (
              <ForecastChart data={profile.forecast} />
            ) : (
              <EmptyState title="Nothing scheduled" hint="Reviews appear once the student has learned some words." />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Accuracy by activity</CardTitle>
            <CardDescription>Percentage of correct answers per activity type.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {perfEntries.length === 0 ? (
              <EmptyState title="No answers yet" />
            ) : (
              <>
                <SimpleBarChart data={perfChart} max={100} formatValue={(v) => `${v}%`} />
                <table className="mt-4 w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-muted-foreground">
                      <th className="py-1 font-medium">Activity</th>
                      <th className="py-1 font-medium">Correct</th>
                      <th className="py-1 font-medium">Incorrect</th>
                      <th className="py-1 font-medium">Avg time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {perfEntries.map(([type, v]) => (
                      <tr key={type} className="border-t">
                        <td className="py-1.5 font-medium">{ACTIVITY_LABELS[type as ActivityTypeValue] ?? type}</td>
                        <td className="py-1.5 tabular-nums text-emerald-600">{v.correct}</td>
                        <td className="py-1.5 tabular-nums text-rose-500">{v.incorrect}</td>
                        <td className="py-1.5 tabular-nums text-muted-foreground">
                          {v.avgMs != null ? `${(v.avgMs / 1000).toFixed(1)}s` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">CEFR distribution</CardTitle>
            <CardDescription>The student&apos;s vocabulary by CEFR level.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <BarList items={profile.distributions.cefr.map((c) => ({ label: c.key, value: c.count }))} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Top categories</CardTitle>
            <CardDescription>Most practiced semantic categories.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <BarList items={profile.distributions.categories.slice(0, 8).map((c) => ({ label: c.name, value: c.count }))} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Domains</CardTitle>
            <CardDescription>Words per top-level domain.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <BarList items={profile.distributions.domains.map((d) => ({ label: d.name, value: d.count }))} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export default function StudentProfileView({ studentId }: { studentId: string }) {
  const { toast } = useToast();
  const summary = useAsyncData(() => studentsApi.get(studentId), [studentId]);
  const profile = useAsyncData(() => studentsApi.profile(studentId), [studentId]);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [busy, setBusy] = useState(false);

  const reloadAll = () => {
    summary.reload();
    profile.reload();
  };

  const toggleActive = async () => {
    const s = summary.data;
    if (!s) return;
    setConfirmDeactivate(false);
    setBusy(true);
    try {
      await studentsApi.action(studentId, s.student.active ? "DEACTIVATE" : "ACTIVATE");
      toast({ title: s.student.active ? "Student deactivated" : "Student activated" });
      reloadAll();
    } catch (err) {
      toast({ title: "Action failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (summary.loading && !summary.data) return <LoadingBlock label="Loading student…" />;
  if (summary.error) return <ErrorBlock message={summary.error} onRetry={summary.reload} />;
  if (!summary.data) return null;

  return (
    <div>
      <ProfileHeader
        summary={summary.data}
        badges={profile.data?.achievements}
        onEdit={() => setEditOpen(true)}
        onToggleActive={() => {
          if (summary.data?.student.active) setConfirmDeactivate(true);
          else void toggleActive();
        }}
      />

      {profile.loading && !profile.data ? (
        <LoadingBlock label="Loading profile data…" />
      ) : profile.error && !profile.data ? (
        <ErrorBlock message={profile.error} onRetry={profile.reload} />
      ) : profile.data ? (
        <Tabs defaultValue="overview">
          <TabsList className="mb-4 h-10 flex-wrap">
            <TabsTrigger value="overview" className="px-4">Overview</TabsTrigger>
            <TabsTrigger value="vocabulary" className="px-4">Vocabulary</TabsTrigger>
            <TabsTrigger value="due" className="px-4">Due reviews</TabsTrigger>
            <TabsTrigger value="difficult" className="px-4">Difficult words</TabsTrigger>
            <TabsTrigger value="sessions" className="px-4">Sessions</TabsTrigger>
            <TabsTrigger value="timeline" className="px-4">Activity</TabsTrigger>
            <TabsTrigger value="assignments" className="px-4">Assignments</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
            <OverviewTab profile={profile.data} />
          </TabsContent>
          <TabsContent value="vocabulary">
            <StatesTab studentId={studentId} />
          </TabsContent>
          <TabsContent value="due">
            <DueTab profile={profile.data} />
          </TabsContent>
          <TabsContent value="difficult">
            <DifficultTab profile={profile.data} />
          </TabsContent>
          <TabsContent value="sessions">
            <SessionsTab profile={profile.data} />
          </TabsContent>
          <TabsContent value="timeline">
            <ActivityTimelineTab studentId={studentId} />
          </TabsContent>
          <TabsContent value="assignments">
            <AssignmentsTab profile={profile.data} />
          </TabsContent>
        </Tabs>
      ) : (
        <EmptyState title="Profile unavailable" />
      )}

      <EditStudentDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        summary={summary.data}
        onSaved={reloadAll}
      />

      <AlertDialog open={confirmDeactivate} onOpenChange={setConfirmDeactivate}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate {summary.data.student.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The private URL stops working and the student cannot practice until reactivated.
              All learning history is preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-10 bg-destructive text-white hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void toggleActive();
              }}
              disabled={busy}
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// BadgeMiniChip — compact badge tile for the teacher profile (teacher-side
// visibility into the same achievements the student earns).
// ---------------------------------------------------------------------------


function BadgeMiniChip({ badge }: { badge: AchievementView }) {
  const Icon = BADGE_ICONS[badge.id] ?? Medal;
  return (
    <li
      className={cn(
        "elp-pop flex items-center gap-2 rounded-lg border px-2.5 py-2",
        badge.unlocked
          ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/40 dark:bg-emerald-950/40"
          : "border-dashed border-slate-300 bg-slate-50/60 opacity-80 dark:border-white/15 dark:bg-white/5",
      )}
      title={`${badge.title} — ${badge.description} (${badge.unlocked ? "unlocked" : `${badge.progress}%`})`}
      aria-label={`${badge.title}: ${badge.description}. ${badge.unlocked ? "Unlocked" : `${badge.progress}% complete`}`}
    >
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-md",
          badge.unlocked
            ? "bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-sm"
            : "bg-slate-200 text-slate-400 grayscale dark:bg-white/10 dark:text-slate-500",
        )}
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-xs font-bold", badge.unlocked ? "text-emerald-900 dark:text-emerald-200" : "text-slate-600 dark:text-slate-300")}>
          {badge.title}
        </p>
        <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
          <div
            className={cn("h-full rounded-full transition-[width] duration-500", badge.unlocked ? "bg-emerald-500" : "bg-amber-400")}
            style={{ width: `${badge.progress}%` }}
          />
        </div>
      </div>
    </li>
  );
}
