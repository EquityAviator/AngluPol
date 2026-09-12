"use client";
// ============================================================================
// ActivitiesView — activity list + creation wizard (4 steps: type → settings →
// source → preview/create) + assignment dialog with show-once link results.
// ============================================================================

import { useEffect, useState } from "react";
import {
  ClipboardList,
  Layers,
  LayoutGrid,
  Link2,
  ListChecks,
  MoreHorizontal,
  PenLine,
  Plus,
  Trash2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { activitiesApi, assignmentsApi, setsApi, studentsApi } from "@/lib/api-client";
import { ACTIVITY_LABELS, type ActivityModuleInfo, type ActivityRow, type ActivityTypeValue, type SenseRow } from "@/lib/client-types";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  formatDateTime,
  formatRelative,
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
import { Card, CardContent } from "@/components/ui/card";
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
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { CopyButton, PageHeader, apiErrorMessage, useAsyncData, useDebounced } from "./teacher-shell";
import { CategoryTreeBrowser, SenseMiniPicker } from "./vocabulary-view";

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

const TYPE_ICONS: Record<ActivityTypeValue, LucideIcon> = {
  FLASHCARDS: Layers,
  MEMORY: LayoutGrid,
  QUIZ: ListChecks,
  FILL_BLANK: PenLine,
};

const TYPE_CHIP: Record<ActivityTypeValue, string> = {
  FLASHCARDS: "bg-emerald-50 text-emerald-700 border-emerald-200",
  MEMORY: "bg-violet-50 text-violet-700 border-violet-200",
  QUIZ: "bg-amber-50 text-amber-700 border-amber-200",
  FILL_BLANK: "bg-teal-50 text-teal-700 border-teal-200",
};

function TypeBadge({ type }: { type: ActivityTypeValue }) {
  const Icon = TYPE_ICONS[type] ?? Layers;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium", TYPE_CHIP[type])}>
      <Icon className="size-3" aria-hidden />
      {ACTIVITY_LABELS[type] ?? type}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Creation wizard
// ---------------------------------------------------------------------------

type SourceTab = "SET" | "FILTERS" | "MANUAL" | "STUDENT";

const STEPS = ["Type", "Settings", "Words", "Review"] as const;

function CreateWizard({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: () => void;
}) {
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [modules, setModules] = useState<ActivityModuleInfo[]>([]);
  const [type, setType] = useState<ActivityTypeValue | null>(null);
  const [title, setTitle] = useState("");
  const [direction, setDirection] = useState("MIXED");
  const [itemCount, setItemCount] = useState(10);
  const [pairCount, setPairCount] = useState(6);
  const [optionsCount, setOptionsCount] = useState(4);
  const [showHint, setShowHint] = useState(true);

  const [sourceTab, setSourceTab] = useState<SourceTab>("SET");
  const [setId, setSetId] = useState("");
  const [cefr, setCefr] = useState<string[]>([]);
  const [catId, setCatId] = useState<string | null>(null);
  const [filterSearch, setFilterSearch] = useState("");
  const [excludeProper, setExcludeProper] = useState(false);
  const [manualPicked, setManualPicked] = useState<SenseRow[]>([]);
  const [studentId, setStudentId] = useState("");
  const [studentSource, setStudentSource] = useState("assigned");

  const [preview, setPreview] = useState<{ senseCount?: number; totalAvailable?: number; warnings?: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const sets = useAsyncData(async () => (open ? setsApi.list() : null), [open]);
  const students = useAsyncData(async () => (open ? studentsApi.list({ status: "active", page: 1 }) : null), [open]);

  // load modules from the activities list response on open
  useEffect(() => {
    if (!open) return;
    setStep(0);
    setType(null);
    setTitle("");
    setPreview(null);
    setManualPicked([]);
    setSetId("");
    setCefr([]);
    setCatId(null);
    setFilterSearch("");
    setStudentId("");
    activitiesApi
      .list()
      .then((res) => setModules(res.modules))
      .catch(() => setModules([]));
  }, [open]);

  const moduleInfo = modules.find((m) => m.type === type) ?? null;
  const usesDirection = moduleInfo?.usesDirection ?? false;
  const isMemory = type === "MEMORY";
  const isQuiz = type === "QUIZ";

  const buildConfig = (): Record<string, unknown> => {
    if (isMemory) return { pairCount };
    const cfg: Record<string, unknown> = { itemCount, showHint };
    if (usesDirection) cfg.direction = direction;
    if (isQuiz) cfg.optionsCount = optionsCount;
    return cfg;
  };

  const buildSource = (): Record<string, unknown> | null => {
    switch (sourceTab) {
      case "SET":
        return setId ? { kind: "SET", setId } : null;
      case "FILTERS": {
        const src: Record<string, unknown> = { kind: "FILTERS" };
        if (cefr.length) src.cefr = cefr;
        if (catId) src.categoryId = catId;
        if (filterSearch.trim()) src.search = filterSearch.trim();
        if (excludeProper) src.excludeProperNouns = true;
        return src;
      }
      case "MANUAL":
        return manualPicked.length ? { kind: "MANUAL", senseIds: manualPicked.map((s) => s.id) } : null;
      case "STUDENT":
        return studentId
          ? { kind: `STUDENT_${studentSource.toUpperCase()}`, studentId }
          : null;
      default:
        return null;
    }
  };

  const sourceValid =
    sourceTab === "SET"
      ? setId !== ""
      : sourceTab === "MANUAL"
        ? manualPicked.length > 0
        : sourceTab === "STUDENT"
          ? studentId !== ""
          : true;

  const doPreview = async () => {
    if (!type || !title.trim()) return;
    const source = buildSource();
    if (!source) return;
    setBusy(true);
    setPreview(null);
    try {
      const res = await activitiesApi.create({
        type,
        title: title.trim(),
        config: buildConfig(),
        source,
        preview: true,
      });
      setPreview({ senseCount: res.senseCount, totalAvailable: res.totalAvailable, warnings: res.warnings });
    } catch (err) {
      toast({ title: "Preview failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const doCreate = async () => {
    if (!type || !title.trim()) return;
    const source = buildSource();
    if (!source) return;
    setBusy(true);
    try {
      const res = await activitiesApi.create({ type, title: title.trim(), config: buildConfig(), source });
      toast({
        title: "Activity created",
        description: `“${res.activity?.title ?? title}” uses ${res.senseCount ?? "?"} words.`,
      });
      onOpenChange(false);
      onCreated();
    } catch (err) {
      toast({ title: "Could not create activity", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const canNext = step === 0 ? type !== null : step === 1 ? title.trim().length > 0 : step === 2 ? sourceValid : true;

  const resetAndClose = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={resetAndClose}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create activity</DialogTitle>
          <DialogDescription>
            Step {step + 1} of 4 — {STEPS[step]}
          </DialogDescription>
        </DialogHeader>

        {/* stepper */}
        <ol className="flex items-center gap-2 text-xs">
          {STEPS.map((label, i) => (
            <li key={label} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
                  i < step && "border-emerald-600 bg-emerald-600 text-white",
                  i === step && "border-emerald-600 bg-emerald-50 text-emerald-700",
                  i > step && "border-slate-200 text-slate-400",
                )}
              >
                {i + 1}
              </span>
              <span className={cn(i === step ? "font-semibold text-foreground" : "text-muted-foreground")}>{label}</span>
              {i < STEPS.length - 1 && <span className="h-px flex-1 bg-slate-200" aria-hidden />}
            </li>
          ))}
        </ol>

        <div className="min-h-72">
          {/* STEP 1 — type */}
          {step === 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {modules.map((m) => {
                const Icon = TYPE_ICONS[m.type] ?? Layers;
                const active = type === m.type;
                return (
                  <button
                    key={m.type}
                    type="button"
                    onClick={() => setType(m.type)}
                    aria-pressed={active}
                    className={cn(
                      "flex min-h-24 flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-all",
                      active
                        ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-600/20"
                        : "bg-card hover:border-emerald-300",
                    )}
                  >
                    <span className={cn("flex size-9 items-center justify-center rounded-lg", active ? "bg-emerald-600 text-white" : "bg-slate-100")}>
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className="font-semibold">{m.displayName}</span>
                    <span className="text-xs text-muted-foreground">{m.description}</span>
                  </button>
                );
              })}
              {modules.length === 0 && <LoadingBlock label="Loading activity types…" />}
            </div>
          )}

          {/* STEP 2 — settings */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label htmlFor="act-title">Title</Label>
                <Input
                  id="act-title"
                  className="h-10"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`e.g. ${type ? ACTIVITY_LABELS[type] : "Activity"} — unit 3`}
                  autoFocus
                />
              </div>

              {usesDirection && (
                <div className="space-y-1.5">
                  <Label>Direction</Label>
                  <Select value={direction} onValueChange={setDirection}>
                    <SelectTrigger className="h-10 w-64" aria-label="Direction">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="MIXED">Mixed (random per item)</SelectItem>
                      <SelectItem value="EN_PL">EN → PL</SelectItem>
                      <SelectItem value="PL_EN">PL → EN</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              {!isMemory && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="item-count">Items ({itemCount})</Label>
                    <span className="text-xs text-muted-foreground">3–30</span>
                  </div>
                  <Slider
                    id="item-count"
                    min={3}
                    max={30}
                    step={1}
                    value={[itemCount]}
                    onValueChange={(v) => setItemCount(v[0] ?? 10)}
                    aria-label="Number of items"
                  />
                </div>
              )}

              {isMemory && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="pair-count">Word pairs ({pairCount})</Label>
                    <span className="text-xs text-muted-foreground">3–12 · board of {pairCount * 2} cards</span>
                  </div>
                  <Slider
                    id="pair-count"
                    min={3}
                    max={12}
                    step={1}
                    value={[pairCount]}
                    onValueChange={(v) => setPairCount(v[0] ?? 6)}
                    aria-label="Number of memory pairs"
                  />
                </div>
              )}

              {isQuiz && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="options-count">Answer options ({optionsCount})</Label>
                    <span className="text-xs text-muted-foreground">3–6</span>
                  </div>
                  <Slider
                    id="options-count"
                    min={3}
                    max={6}
                    step={1}
                    value={[optionsCount]}
                    onValueChange={(v) => setOptionsCount(v[0] ?? 4)}
                    aria-label="Number of quiz options"
                  />
                </div>
              )}

              <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-lg border px-3">
                <span className="text-sm">
                  Show hints
                  <span className="block text-xs text-muted-foreground">Definition / Polish hint on quiz & fill-blank prompts</span>
                </span>
                <Switch checked={showHint} onCheckedChange={setShowHint} aria-label="Show hints" />
              </label>
            </div>
          )}

          {/* STEP 3 — source */}
          {step === 2 && (
            <Tabs value={sourceTab} onValueChange={(v) => setSourceTab(v as SourceTab)}>
              <TabsList className="h-10 w-full justify-start">
                <TabsTrigger value="SET" className="px-4">Custom set</TabsTrigger>
                <TabsTrigger value="FILTERS" className="px-4">Filters</TabsTrigger>
                <TabsTrigger value="MANUAL" className="px-4">Manual pick</TabsTrigger>
                <TabsTrigger value="STUDENT" className="px-4">Student-based</TabsTrigger>
              </TabsList>

              <div className="pt-4">
                {sourceTab === "SET" && (
                  <div className="space-y-2">
                    <Label>Choose a set</Label>
                    {sets.loading && !sets.data ? (
                      <LoadingBlock label="Loading sets…" />
                    ) : (sets.data?.sets.length ?? 0) === 0 ? (
                      <EmptyState title="No sets yet" hint="Create a set first, or use the Filters or Manual tab." />
                    ) : (
                      <Select value={setId} onValueChange={setSetId}>
                        <SelectTrigger className="h-10 w-full" aria-label="Choose set">
                          <SelectValue placeholder="Select a set…" />
                        </SelectTrigger>
                        <SelectContent>
                          {sets.data?.sets.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name} ({s.itemCount} words)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}

                {sourceTab === "FILTERS" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-1.5">
                      {CEFR_LEVELS.map((level) => {
                        const active = cefr.includes(level);
                        return (
                          <button
                            key={level}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setCefr((prev) => (prev.includes(level) ? prev.filter((c) => c !== level) : [...prev, level]))
                            }
                            className={cn(
                              "min-h-8 rounded-full border px-3 py-1 text-xs font-semibold",
                              active ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-200 hover:border-emerald-300",
                            )}
                          >
                            {level}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-3">
                      <Input
                        className="h-10 flex-1"
                        placeholder="Limit to words matching… (optional)"
                        value={filterSearch}
                        onChange={(e) => setFilterSearch(e.target.value)}
                        aria-label="Filter search"
                      />
                      <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm">
                        <Checkbox checked={excludeProper} onCheckedChange={(v) => setExcludeProper(v === true)} aria-label="Exclude proper nouns" />
                        No proper nouns
                      </label>
                    </div>
                    <div className="rounded-lg border">
                      <CategoryTreeBrowser
                        selectedId={catId}
                        onSelect={(id) => setCatId(id)}
                        className="max-h-56 overflow-y-auto p-2"
                      />
                    </div>
                  </div>
                )}

                {sourceTab === "MANUAL" && (
                  <div>
                    <p className="mb-2 text-xs text-muted-foreground">{manualPicked.length} selected</p>
                    <SenseMiniPicker
                      selectedIds={new Set(manualPicked.map((s) => s.id))}
                      onToggle={(s) =>
                        setManualPicked((prev) =>
                          prev.some((p) => p.id === s.id) ? prev.filter((p) => p.id !== s.id) : [...prev, s],
                        )
                      }
                    />
                  </div>
                )}

                {sourceTab === "STUDENT" && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label>Student</Label>
                      <Select value={studentId} onValueChange={setStudentId}>
                        <SelectTrigger className="h-10 w-full" aria-label="Choose student">
                          <SelectValue placeholder="Select a student…" />
                        </SelectTrigger>
                        <SelectContent>
                          {(students.data?.students ?? []).map((s) => (
                            <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Word source</Label>
                      <Select value={studentSource} onValueChange={setStudentSource}>
                        <SelectTrigger className="h-10 w-full" aria-label="Word source">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="assigned">Assigned words</SelectItem>
                          <SelectItem value="due">Currently due</SelectItem>
                          <SelectItem value="difficult">Difficult (lapsed)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
              </div>
            </Tabs>
          )}

          {/* STEP 4 — review */}
          {step === 3 && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-xl border p-4">
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Type</p>
                  <p className="font-medium">{type ? ACTIVITY_LABELS[type] : "—"}</p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Title</p>
                  <p className="font-medium">{title || "—"}</p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Words</p>
                  <p className="font-medium">
                    {sourceTab === "SET"
                      ? `Set · ${sets.data?.sets.find((s) => s.id === setId)?.name ?? ""}`
                      : sourceTab === "MANUAL"
                        ? `Manual · ${manualPicked.length} picked`
                        : sourceTab === "STUDENT"
                          ? `Student · ${studentSource}`
                          : "Filters"}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Config</p>
                  <p className="font-medium">
                    {isMemory ? `${pairCount} pairs` : `${itemCount} items${isQuiz ? ` · ${optionsCount} options` : ""}${usesDirection ? ` · ${direction}` : ""}`}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border bg-slate-50/60 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-medium">Selection preview</p>
                  <Button variant="outline" className="h-10" onClick={() => void doPreview()} disabled={busy}>
                    {busy ? "Checking…" : "Run preview"}
                  </Button>
                </div>
                {preview && (
                  <div className="mt-3 space-y-1.5">
                    <p>
                      <span className="font-semibold text-emerald-700">{preview.senseCount ?? 0}</span> words will be
                      included
                      {preview.totalAvailable != null && (
                        <span className="text-muted-foreground"> (out of {preview.totalAvailable} available)</span>
                      )}
                      .
                    </p>
                    {(preview.warnings ?? []).map((w, i) => (
                      <p key={i} className="text-xs text-amber-700">⚠ {w}</p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" className="h-10" onClick={resetAndClose}>Cancel</Button>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="outline" className="h-10" onClick={() => setStep((s) => s - 1)} disabled={busy}>
                Back
              </Button>
            )}
            {step < 3 ? (
              <Button className="h-10" onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
                Next
              </Button>
            ) : (
              <Button
                className="h-10 bg-emerald-600 text-white hover:bg-emerald-700"
                onClick={() => void doCreate()}
                disabled={busy || !preview}
                title={preview ? undefined : "Run the preview first"}
              >
                {busy ? "Creating…" : "Create activity"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Assign dialog
// ---------------------------------------------------------------------------

interface AssignResult {
  studentName: string;
  ok: boolean;
  error?: string;
  url?: string;
}

function AssignDialog({
  activity,
  open,
  onOpenChange,
  onAssigned,
}: {
  activity: { id: string; title: string } | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onAssigned: () => void;
}) {
  const { toast } = useToast();
  const students = useAsyncData(async () => (open ? studentsApi.list({ status: "active", page: 1 }) : null), [open]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dueAt, setDueAt] = useState("");
  const [linkType, setLinkType] = useState<"PERMANENT" | "EXPIRING" | "SINGLE_USE">("PERMANENT");
  const [expiryHours, setExpiryHours] = useState(48);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<AssignResult[] | null>(null);

  useEffect(() => {
    if (open) {
      setSelected(new Set());
      setDueAt("");
      setLinkType("PERMANENT");
      setResults(null);
    }
  }, [open]);

  const toggleStudent = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const submit = async () => {
    if (!activity || selected.size === 0) return;
    setBusy(true);
    try {
      const res = await assignmentsApi.create({
        activityId: activity.id,
        studentIds: [...selected],
        dueAt: dueAt ? new Date(dueAt).toISOString() : null,
        linkType,
        ...(linkType === "EXPIRING" ? { linkExpiresInHours: expiryHours } : {}),
      });
      const mapped: AssignResult[] = res.created.map((c) => ({
        studentName: c.studentName,
        ok: !c.error,
        error: c.error,
        url: c.activityLinkToken ? `${window.location.origin}/#/a/${c.activityLinkToken}` : undefined,
      }));
      setResults(mapped);
      onAssigned();
      toast({ title: "Assignment sent", description: `${mapped.filter((m) => m.ok).length} student(s) assigned.` });
    } catch (err) {
      toast({ title: "Assignment failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const allStudents = students.data?.students ?? [];
  const allSelected = allStudents.length > 0 && allStudents.every((s) => selected.has(s.id));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign “{activity?.title ?? ""}”</DialogTitle>
          <DialogDescription>
            Each student gets a personal activity link — copy the URLs below and share them.
          </DialogDescription>
        </DialogHeader>

        {results ? (
          <div className="space-y-2">
            {results.map((r, i) => (
              <div key={i} className="rounded-lg border p-3">
                <p className="mb-1.5 text-sm font-medium">{r.studentName}</p>
                {r.ok && r.url ? (
                  <div className="flex items-center gap-2">
                    <Input readOnly value={r.url} className="h-10 flex-1 font-mono text-xs" aria-label={`Link for ${r.studentName}`} onFocus={(e) => e.currentTarget.select()} />
                    <CopyButton text={r.url} label="Copy" />
                    <a
                      href={r.url.replace(/^.*#/, "#")}
                      target="_blank"
                      rel="noreferrer"
                      className="flex size-10 items-center justify-center rounded-md border hover:bg-accent"
                      aria-label={`Open link for ${r.studentName}`}
                    >
                      <Link2 className="size-4" aria-hidden />
                    </a>
                  </div>
                ) : (
                  <p className="text-sm text-destructive">{r.error ?? "Failed to create assignment"}</p>
                )}
              </div>
            ))}
            <p className="text-xs text-amber-700">
              Links are shown once — copy them before closing. Find them any time in Assignments.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <Label>Students ({selected.size} selected)</Label>
                <button
                  type="button"
                  className="text-xs text-emerald-700 underline underline-offset-2"
                  onClick={() => setSelected(allSelected ? new Set() : new Set(allStudents.map((s) => s.id)))}
                >
                  {allSelected ? "Clear all" : "Select all"}
                </button>
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border p-1">
                {students.loading && allStudents.length === 0 ? (
                  <LoadingBlock label="Loading students…" />
                ) : allStudents.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">No active students.</p>
                ) : (
                  allStudents.map((s) => (
                    <label key={s.id} className={cn("flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-sm", selected.has(s.id) ? "bg-emerald-50" : "hover:bg-accent")}>
                      <Checkbox
                        checked={selected.has(s.id)}
                        onCheckedChange={() => toggleStudent(s.id)}
                        aria-label={`Assign to ${s.name}`}
                      />
                      {s.name}
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="assign-due">Due date (optional)</Label>
              <Input
                id="assign-due"
                type="datetime-local"
                className="h-10"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Link type</Label>
                <Select value={linkType} onValueChange={(v) => setLinkType(v as typeof linkType)}>
                  <SelectTrigger className="h-10 w-full" aria-label="Link type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PERMANENT">Permanent</SelectItem>
                    <SelectItem value="EXPIRING">Expiring</SelectItem>
                    <SelectItem value="SINGLE_USE">Single use</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {linkType === "EXPIRING" && (
                <div className="space-y-1.5">
                  <Label htmlFor="expiry-hours">Expires after (hours)</Label>
                  <Input
                    id="expiry-hours"
                    type="number"
                    min={1}
                    max={720}
                    className="h-10"
                    value={expiryHours}
                    onChange={(e) => setExpiryHours(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        <DialogFooter>
          {results ? (
            <Button className="h-10" onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" className="h-10" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
              <Button className="h-10" onClick={() => void submit()} disabled={busy || selected.size === 0}>
                {busy ? "Assigning…" : `Assign to ${selected.size} student${selected.size === 1 ? "" : "s"}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export default function ActivitiesView() {
  const { toast } = useToast();
  const activities = useAsyncData(() => activitiesApi.list(), []);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<{ id: string; title: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ActivityRow | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = activities.data?.activities ?? [];

  const doDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await activitiesApi.delete(target.id);
      toast({ title: "Activity deleted" });
      activities.reload();
    } catch (err) {
      const status = typeof err === "object" && err !== null && "status" in err ? (err as { status?: number }).status : undefined;
      if (status === 409) {
        toast({
          title: "Cannot delete activity",
          description: "It already has assignments or sessions. Cancel the assignments first.",
          variant: "destructive",
        });
      } else {
        toast({ title: "Delete failed", description: apiErrorMessage(err), variant: "destructive" });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Activities"
        description="Create practice activities from your vocabulary and assign them to students."
        action={
          <Button className="h-10 gap-2" onClick={() => setWizardOpen(true)}>
            <Plus className="size-4" aria-hidden /> Create activity
          </Button>
        }
      />

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        {activities.loading && rows.length === 0 ? (
          <LoadingBlock label="Loading activities…" />
        ) : activities.error ? (
          <ErrorBlock message={activities.error} onRetry={activities.reload} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No activities yet"
            hint="Create your first activity — pick a type, choose words and assign it."
            action={
              <Button className="mt-2 h-10 gap-2" onClick={() => setWizardOpen(true)}>
                <Plus className="size-4" aria-hidden /> Create activity
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b bg-slate-50/80 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">Words</th>
                  <th className="px-3 py-3 font-medium">Assignments</th>
                  <th className="px-3 py-3 font-medium">Created</th>
                  <th className="px-3 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className="border-b last:border-0 hover:bg-accent/40">
                    <td className="px-4 py-3 font-medium">{a.title}</td>
                    <td className="px-3 py-3"><TypeBadge type={a.type} /></td>
                    <td className="px-3 py-3 tabular-nums">{a.senseCount}</td>
                    <td className="px-3 py-3 tabular-nums">{a.assignmentCount}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground" title={formatDateTime(a.createdAt)}>
                      {formatRelative(a.createdAt)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          className="h-10 gap-1.5"
                          onClick={() => setAssignTarget({ id: a.id, title: a.title })}
                          aria-label={`Assign ${a.title}`}
                        >
                          <Users className="size-4" aria-hidden /> Assign
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" className="size-10 p-0" aria-label={`More actions for ${a.title}`}>
                              <MoreHorizontal className="size-4" aria-hidden />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              className="h-10 cursor-pointer text-destructive focus:text-destructive"
                              onSelect={() => setDeleteTarget(a)}
                            >
                              <Trash2 className="size-4" aria-hidden /> Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <ClipboardList className="size-3.5" aria-hidden />
        Assignments and their live status live in the Assignments tab.
      </p>

      <CreateWizard open={wizardOpen} onOpenChange={setWizardOpen} onCreated={activities.reload} />
      <AssignDialog
        activity={assignTarget}
        open={assignTarget !== null}
        onOpenChange={(o) => !o && setAssignTarget(null)}
        onAssigned={activities.reload}
      />

      <AlertDialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{deleteTarget?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the activity permanently. Existing sessions keep their history, but the activity can no
              longer be assigned. Activities with assignments cannot be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-10 bg-destructive text-white hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void doDelete();
              }}
              disabled={busy}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
