"use client";
// ============================================================================
// AssignmentsView — filterable table of assignments with cancel / reopen /
// extend-due actions.
// ============================================================================

import { useEffect, useState } from "react";
import { CalendarPlus, RotateCcw, XCircle } from "lucide-react";
import { assignmentsApi } from "@/lib/api-client";
import { ACTIVITY_LABELS, type AssignmentRow } from "@/lib/client-types";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  ErrorBlock,
  LoadingBlock,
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { PageHeader, StatusChip, apiErrorMessage, useAsyncData } from "./teacher-shell";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "ASSIGNED", label: "Assigned" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "COMPLETED", label: "Completed" },
  { value: "EXPIRED", label: "Expired" },
  { value: "CANCELLED", label: "Cancelled" },
];

function isOverdue(a: AssignmentRow): boolean {
  return (
    a.dueAt !== null &&
    a.status !== "COMPLETED" &&
    a.status !== "CANCELLED" &&
    new Date(a.dueAt).getTime() < Date.now()
  );
}

function ExtendDialog({
  assignment,
  open,
  onOpenChange,
  onDone,
}: {
  assignment: AssignmentRow | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [dueAt, setDueAt] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setDueAt(assignment?.dueAt ? toLocalInput(assignment.dueAt) : "");
  }, [open, assignment]);

  const submit = async () => {
    if (!assignment) return;
    setBusy(true);
    try {
      await assignmentsApi.patch(assignment.id, {
        action: "EXTEND",
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
      });
      toast({ title: "Due date updated" });
      onOpenChange(false);
      onDone();
    } catch (err) {
      toast({ title: "Could not update due date", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Extend due date</DialogTitle>
          <DialogDescription>
            {assignment ? `${assignment.student.name} · ${assignment.activity.title}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="extend-due">New due date</Label>
          <Input
            id="extend-due"
            type="datetime-local"
            className="h-10"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button className="h-10" onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Save due date"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AssignmentsView() {
  const { toast } = useToast();
  const [status, setStatus] = useState("all");
  const [extendTarget, setExtendTarget] = useState<AssignmentRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<AssignmentRow | null>(null);
  const [busy, setBusy] = useState(false);

  const assignments = useAsyncData(
    () => assignmentsApi.list({ status: status === "all" ? undefined : status }),
    [status],
  );

  const rows = assignments.data?.assignments ?? [];

  const doCancel = async () => {
    const target = cancelTarget;
    setCancelTarget(null);
    if (!target) return;
    setBusy(true);
    try {
      await assignmentsApi.patch(target.id, { action: "CANCEL" });
      toast({ title: "Assignment cancelled" });
      assignments.reload();
    } catch (err) {
      toast({ title: "Could not cancel", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const doReopen = async (a: AssignmentRow) => {
    setBusy(true);
    try {
      await assignmentsApi.patch(a.id, { action: "REOPEN" });
      toast({ title: "Assignment reopened", description: "The student can access the activity again." });
      assignments.reload();
    } catch (err) {
      toast({ title: "Could not reopen", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const canCancel = (a: AssignmentRow) => a.status === "ASSIGNED" || a.status === "IN_PROGRESS" || a.status === "EXPIRED";
  const canReopen = (a: AssignmentRow) => a.status === "COMPLETED" || a.status === "CANCELLED" || a.status === "EXPIRED";

  return (
    <div>
      <PageHeader
        title="Assignments"
        description="Track assigned activities, scores and deadlines."
        action={
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-10 w-48" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((f) => (
                <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        {assignments.loading && rows.length === 0 ? (
          <LoadingBlock label="Loading assignments…" />
        ) : assignments.error ? (
          <ErrorBlock message={assignments.error} onRetry={assignments.reload} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No assignments"
            hint={status === "all" ? "Assign an activity from the Activities page." : "Nothing with this status."}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b bg-slate-50/80 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Student</th>
                  <th className="px-3 py-3 font-medium">Activity</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Due</th>
                  <th className="px-3 py-3 font-medium">Score</th>
                  <th className="px-3 py-3 font-medium">Created</th>
                  <th className="px-3 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className="border-b last:border-0 hover:bg-accent/40">
                    <td className="px-4 py-3 font-medium">{a.student.name}</td>
                    <td className="px-3 py-3">
                      <p className="font-medium">{a.activity.title}</p>
                      <p className="text-xs text-muted-foreground">{ACTIVITY_LABELS[a.activity.type] ?? a.activity.type}</p>
                    </td>
                    <td className="px-3 py-3"><StatusChip status={a.status} /></td>
                    <td className={cn("px-3 py-3 text-xs", isOverdue(a) ? "font-semibold text-rose-600" : "text-muted-foreground")}>
                      {a.dueAt ? formatDateTime(a.dueAt) : "—"}
                      {isOverdue(a) && " · overdue"}
                    </td>
                    <td className={cn("px-3 py-3 font-semibold tabular-nums", scoreToneClass(a.score))}>
                      {a.score != null ? `${Math.round(a.score)}%` : "—"}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted-foreground" title={formatDateTime(a.createdAt)}>
                      {formatRelative(a.createdAt)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" className="h-10 gap-1.5" aria-label={`Actions for ${a.activity.title} assigned to ${a.student.name}`}>
                            Actions
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            className="h-10 cursor-pointer"
                            disabled={!canReopen(a) || busy}
                            onSelect={() => void doReopen(a)}
                          >
                            <RotateCcw className="size-4" aria-hidden /> Reopen
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="h-10 cursor-pointer"
                            onSelect={() => setExtendTarget(a)}
                          >
                            <CalendarPlus className="size-4" aria-hidden /> Extend due date…
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="h-10 cursor-pointer text-destructive focus:text-destructive"
                            disabled={!canCancel(a) || busy}
                            onSelect={() => setCancelTarget(a)}
                          >
                            <XCircle className="size-4" aria-hidden /> Cancel
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ExtendDialog
        assignment={extendTarget}
        open={extendTarget !== null}
        onOpenChange={(o) => !o && setExtendTarget(null)}
        onDone={assignments.reload}
      />

      <AlertDialog open={cancelTarget !== null} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this assignment?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelTarget?.student.name} will lose access to “{cancelTarget?.activity.title}”. The entry stays in
              the list and can be reopened later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Keep</AlertDialogCancel>
            <AlertDialogAction
              className="h-10 bg-destructive text-white hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void doCancel();
              }}
            >
              Cancel assignment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
