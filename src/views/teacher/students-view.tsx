"use client";
// ============================================================================
// StudentsView — searchable student roster with status tabs, per-state count
// chips, due badges, token lifecycle actions and "Add student" flow with the
// show-once private URL dialog.
// ============================================================================

import { useMemo, useState } from "react";
import {
  CircleSlash,
  Flame,
  KeyRound,
  Link2,
  Medal,
  Plus,
  RefreshCw,
  Search,
  UserRoundCheck,
  UserRoundX,
  Zap,
} from "lucide-react";
import { studentsApi, type StudentCreateResult } from "@/lib/api-client";
import type { StudentRow } from "@/lib/client-types";
import { STATUS_COLORS } from "@/lib/client-types";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
  DropdownMenuSeparator,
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import {
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  formatRelative,
} from "@/components/shared/ui-bits";
import { CopyButton, PageHeader, StateCountChip, apiErrorMessage, useAsyncData, useDebounced } from "./teacher-shell";

const STATE_KEYS = ["ASSIGNED", "ENCOUNTERED", "LEARNING", "REVIEWING", "MASTERED"] as const;
const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

// ---------------------------------------------------------------------------
// Show-once private URL dialog
// ---------------------------------------------------------------------------

function buildPrivateUrl(token: string): string {
  // frozen URL shape: origin + "/#/" + "s/" + privateToken
  return `${window.location.origin}/#/s/${token}`;
}

export function TokenOnceDialog({
  result,
  onClose,
}: {
  result: StudentCreateResult | null;
  onClose: () => void;
}) {
  const url = result ? buildPrivateUrl(result.privateToken) : "";
  return (
    <Dialog open={result !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Private student URL — shown once</DialogTitle>
          <DialogDescription>
            {result
              ? `Share this link with ${result.student.name}. It is their personal access to the platform.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Input readOnly value={url} className="h-10 flex-1 font-mono text-xs" aria-label="Private student URL" onFocus={(e) => e.currentTarget.select()} />
            <a
              href={`#${url.split("#")[1] ?? ""}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-accent"
              aria-label="Open the private student URL in a new tab"
            >
              <Link2 className="size-4" aria-hidden />
              Open
            </a>
          </div>
          <Alert variant="destructive">
            <KeyRound className="size-4" aria-hidden />
            <AlertTitle>Copy it now — you will not see this token again</AlertTitle>
            <AlertDescription>
              The token is stored hashed on the server. If you lose it, you must regenerate it
              (which invalidates the previous link).
            </AlertDescription>
          </Alert>
        </div>
        <DialogFooter>
          <CopyButton text={url} label="Copy URL" className="mr-auto" />
          <Button variant="outline" className="h-10" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Add student dialog
// ---------------------------------------------------------------------------

function AddStudentDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (result: StudentCreateResult) => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [level, setLevel] = useState<string>("none");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const res = await studentsApi.create(
        name.trim(),
        notes.trim() || undefined,
        level === "none" ? undefined : level,
      );
      toast({ title: "Student created", description: `${res.student.name} can now use their private URL.` });
      setName("");
      setNotes("");
      setLevel("none");
      onOpenChange(false);
      onCreated(res);
    } catch (err) {
      toast({
        title: "Could not create student",
        description: apiErrorMessage(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add student</DialogTitle>
          <DialogDescription>
            Creates a student account with a private access URL — no email or password needed.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="student-name">Name</Label>
            <Input
              id="student-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Anna Kowalska"
              className="h-10"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="student-level">Level (optional)</Label>
            <Select value={level} onValueChange={setLevel}>
              <SelectTrigger className="h-10 w-full" aria-label="Student level">
                <SelectValue placeholder="Select level" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not set</SelectItem>
                {CEFR_LEVELS.map((l) => (
                  <SelectItem key={l} value={l}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="student-notes">Notes (optional)</Label>
            <Textarea
              id="student-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Goals, strengths, focus areas…"
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !name.trim()} className="h-10">
            {busy ? "Creating…" : "Create student"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Row actions
// ---------------------------------------------------------------------------

function RowActions({
  student,
  onActionDone,
  onTokenResult,
}: {
  student: StudentRow;
  onActionDone: () => void;
  onTokenResult: (result: StudentCreateResult) => void;
}) {
  const { toast } = useToast();
  const [confirm, setConfirm] = useState<"DEACTIVATE" | "REGENERATE" | "REVOKE" | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!confirm) return;
    const action = confirm;
    setConfirm(null);
    setBusy(true);
    try {
      if (action === "DEACTIVATE") {
        await studentsApi.action(student.id, "DEACTIVATE");
        toast({ title: "Student deactivated", description: "Their private URL no longer works until reactivated." });
      } else if (action === "REGENERATE") {
        const res = await studentsApi.token(student.id, "REGENERATE");
        if (res.privateToken) {
          onTokenResult({
            student: { id: student.id, name: student.name, tokenHint: res.student?.tokenHint ?? student.tokenHint },
            privateToken: res.privateToken,
          });
        }
        toast({ title: "Token regenerated", description: "The previous private URL is now invalid." });
      } else {
        await studentsApi.token(student.id, "REVOKE");
        toast({ title: "Token revoked", description: "Student access is disabled until a new token is generated." });
      }
      onActionDone();
    } catch (err) {
      toast({ title: "Action failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const confirmCopy: Record<string, { title: string; body: string }> = {
    DEACTIVATE: {
      title: `Deactivate ${student.name}?`,
      body: "The student will be unable to sign in via their private URL. Their learning history is kept and can be reactivated at any time.",
    },
    REGENERATE: {
      title: `Regenerate access token for ${student.name}?`,
      body: "A new private URL will be generated and shown once. The old URL stops working immediately.",
    },
    REVOKE: {
      title: `Revoke access token for ${student.name}?`,
      body: "The student will lose access until you generate a new token. This cannot be undone.",
    },
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-10 w-10 p-0"
            aria-label={`Actions for ${student.name}`}
            onClick={(e) => e.stopPropagation()}
          >
            <span aria-hidden className="text-lg leading-none">⋯</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56" onClick={(e) => e.stopPropagation()}>
          {student.active ? (
            <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => setConfirm("DEACTIVATE")}>
              <UserRoundX className="size-4" aria-hidden /> Deactivate
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              className="h-10 cursor-pointer"
              onSelect={() => {
                studentsApi
                  .action(student.id, "ACTIVATE")
                  .then(() => {
                    toast({ title: "Student activated" });
                    onActionDone();
                  })
                  .catch((err: unknown) =>
                    toast({ title: "Action failed", description: apiErrorMessage(err), variant: "destructive" }),
                  );
              }}
            >
              <UserRoundCheck className="size-4" aria-hidden /> Activate
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className="h-10 cursor-pointer" onSelect={() => setConfirm("REGENERATE")}>
            <RefreshCw className="size-4" aria-hidden /> Regenerate token
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="h-10 cursor-pointer text-destructive focus:text-destructive"
            onSelect={() => setConfirm("REVOKE")}
          >
            <CircleSlash className="size-4" aria-hidden /> Revoke token
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm ? confirmCopy[confirm].title : ""}</AlertDialogTitle>
            <AlertDialogDescription>{confirm ? confirmCopy[confirm].body : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-10"
              onClick={(e) => {
                e.preventDefault();
                void run();
              }}
            >
              {busy ? "Working…" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

const PAGE_SIZE = 25;

export default function StudentsView() {
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [page, setPage] = useState(1);
  const q = useDebounced(query);
  const [addOpen, setAddOpen] = useState(false);
  const [tokenResult, setTokenResult] = useState<StudentCreateResult | null>(null);

  const students = useAsyncData(
    () => studentsApi.list({ q: q || undefined, status: status === "all" ? undefined : status, page }),
    [q, status, page],
  );

  const rows = students.data?.students ?? [];
  const total = students.data?.total ?? 0;
  const pageSize = students.data?.pageSize ?? PAGE_SIZE;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const stateTotals = useMemo(() => {
    const acc: Record<string, number> = {};
    for (const r of rows) {
      for (const k of STATE_KEYS) acc[k] = (acc[k] ?? 0) + r.counts[k.toLowerCase() as "assigned" | "encountered" | "learning" | "reviewing" | "mastered"];
    }
    return acc;
  }, [rows]);

  return (
    <div>
      <PageHeader
        title="Students"
        description="Manage learners, their private access URLs and learning progress."
        action={
          <Button onClick={() => setAddOpen(true)} className="h-10 gap-2">
            <Plus className="size-4" aria-hidden /> Add student
          </Button>
        }
      />

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search students by name…"
            className="h-10 pl-9"
            aria-label="Search students"
          />
        </div>
        <Tabs
          value={status}
          onValueChange={(v) => {
            setStatus(v as typeof status);
            setPage(1);
          }}
        >
          <TabsList className="h-10">
            <TabsTrigger value="all" className="px-4">All</TabsTrigger>
            <TabsTrigger value="active" className="px-4">Active</TabsTrigger>
            <TabsTrigger value="inactive" className="px-4">Inactive</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        {students.loading && rows.length === 0 ? (
          <LoadingBlock label="Loading students…" />
        ) : students.error ? (
          <ErrorBlock message={students.error} onRetry={students.reload} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No students found"
            hint={q ? "Try a different search." : "Add your first student — they get a private URL, no login required."}
            action={
              !q && (
                <Button onClick={() => setAddOpen(true)} className="mt-2 h-10 gap-2">
                  <Plus className="size-4" aria-hidden /> Add student
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead>
                <tr className="border-b bg-slate-50/80 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Student</th>
                  <th className="px-3 py-3 font-medium">Level</th>
                  <th className="px-3 py-3 font-medium">Motivation</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">States</th>
                  <th className="px-3 py-3 font-medium">Due</th>
                  <th className="px-3 py-3 font-medium">Last access</th>
                  <th className="px-3 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => navigate(`/teacher/students/${s.id}`)}
                    className="cursor-pointer border-b last:border-0 transition-colors hover:bg-accent/60"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          title={s.activeSession ? "Active session right now" : undefined}
                          className={cn(
                            "relative flex size-2 shrink-0",
                            s.activeSession && "text-emerald-500",
                          )}
                        >
                          {s.activeSession && (
                            <>
                              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                            </>
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium">{s.name}</p>
                          {s.notes && <p className="max-w-64 truncate text-xs text-muted-foreground">{s.notes}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">{s.level ?? "—"}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-800"
                          title={`${s.xp} XP total`}
                        >
                          <Zap className="size-3" fill="currentColor" aria-hidden /> {s.xp} XP
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                            s.streakLastDay && new Date(s.streakLastDay + "T23:59:59Z").getTime() > Date.now() - 36 * 3600_000
                              ? "border-orange-200 bg-orange-50 text-orange-700"
                              : "border-slate-200 bg-slate-50 text-slate-500",
                          )}
                          title={s.streakLastDay ? `Last study day ${s.streakLastDay}` : "No streak yet"}
                        >
                          <Flame className={cn("size-3", s.streakDays > 0 ? "text-orange-500" : "text-slate-400")} aria-hidden /> {s.streakDays}d
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                            s.badges.unlocked > 0
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : "border-slate-200 bg-slate-50 text-slate-500",
                          )}
                          title={`${s.badges.unlocked} of ${s.badges.total} achievement badges unlocked`}
                        >
                          <Medal className={cn("size-3", s.badges.unlocked > 0 ? "text-emerald-600" : "text-slate-400")} aria-hidden /> {s.badges.unlocked}/{s.badges.total}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 text-xs font-medium",
                          s.active ? "text-emerald-700" : "text-slate-500",
                        )}
                      >
                        <span className={cn("size-2 rounded-full", s.active ? "bg-emerald-500" : "bg-slate-300")} />
                        {s.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex gap-1">
                        {STATE_KEYS.map((k) => (
                          <StateCountChip key={k} status={k} count={s.counts[k.toLowerCase() as "assigned" | "encountered" | "learning" | "reviewing" | "mastered"]} />
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {s.dueCount > 0 ? (
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold",
                            STATUS_COLORS.ENCOUNTERED,
                          )}
                        >
                          {s.dueCount} due
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">{formatRelative(s.lastAccessAt)}</td>
                    <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActions
                        student={s}
                        onActionDone={() => students.reload()}
                        onTokenResult={setTokenResult}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
              {stateTotals.ASSIGNED !== undefined && rows.length > 1 && (
                <tfoot>
                  <tr className="border-t bg-slate-50/60 text-xs text-muted-foreground">
                    <td className="px-4 py-2 font-medium" colSpan={3}>
                      {total} student{total === 1 ? "" : "s"}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        {STATE_KEYS.map((k) => (
                          <StateCountChip key={k} status={k} count={stateTotals[k] ?? 0} />
                        ))}
                      </div>
                    </td>
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {rows.length > 0 && (
        <div className="mt-4 flex items-center justify-end gap-3 text-sm">
          <span className="text-muted-foreground">
            Page {page} of {pageCount}
          </span>
          <Button variant="outline" className="h-10" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button
            variant="outline"
            className="h-10"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}

      <AddStudentDialog open={addOpen} onOpenChange={setAddOpen} onCreated={setTokenResult} />
      <TokenOnceDialog result={tokenResult} onClose={() => setTokenResult(null)} />
    </div>
  );
}
