"use client";
// ============================================================================
// VocabularyView — master vocabulary browser: search, CEFR/POS filters,
// category tree, optional per-student context, paginated sense list, sense
// detail dialog and "Add to set".
//
// Also exports reusable building blocks used by other teacher views:
//   • CategoryTreeBrowser — Domain→Sub→Category tree with counts
//   • SenseMiniPicker     — compact search-and-pick list (checkbox rows)
//   • AddToSetDialog      — "add this sense to a set / new set" dialog
// ============================================================================

import { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Info,
  LibraryBig,
  Plus,
  RotateCcw,
  Search,
} from "lucide-react";
import { setsApi, studentsApi, taxonomyApi, vocabularyApi } from "@/lib/api-client";
import type { SenseRow, TaxonomyNode } from "@/lib/client-types";
import { cn } from "@/lib/utils";
import {
  CefrBadge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  StatusBadge,
  formatDateTime,
} from "@/components/shared/ui-bits";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { apiErrorMessage, useAsyncData, useDebounced } from "./teacher-shell";

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
const POS_OPTIONS = ["noun", "verb", "adjective", "adverb", "preposition", "pronoun", "conjunction", "numeral", "phrase", "other"];
const STUDENT_FILTERS = [
  { value: "assigned", label: "Assigned" },
  { value: "due", label: "Due" },
  { value: "difficult", label: "Difficult" },
  { value: "learning", label: "Learning" },
  { value: "mastered", label: "Mastered" },
];

// ---------------------------------------------------------------------------
// CategoryTreeBrowser (exported, reused by the activity wizard)
// ---------------------------------------------------------------------------

function buildChildrenMap(nodes: TaxonomyNode[]): Map<string | null, TaxonomyNode[]> {
  const map = new Map<string | null, TaxonomyNode[]>();
  for (const n of nodes) {
    const key = n.parentId ?? null;
    const list = map.get(key) ?? [];
    list.push(n);
    map.set(key, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.nameEn.localeCompare(b.nameEn));
  return map;
}

function TreeNode({
  node,
  childrenMap,
  depth,
  selectedId,
  onSelect,
}: {
  node: TaxonomyNode;
  childrenMap: Map<string | null, TaxonomyNode[]>;
  depth: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 1);
  const children = childrenMap.get(node.id) ?? [];
  const hasChildren = children.length > 0;
  const active = selectedId === node.id;

  return (
    <li>
      <div
        className={cn(
          "flex min-h-10 items-center gap-1 rounded-md pr-2",
          active ? "bg-emerald-50 text-emerald-900" : "hover:bg-accent",
        )}
        style={{ paddingLeft: depth * 12 }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="flex size-8 shrink-0 items-center justify-center rounded hover:bg-accent"
            aria-label={expanded ? `Collapse ${node.nameEn}` : `Expand ${node.nameEn}`}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>
        ) : (
          <span className="size-8 shrink-0" />
        )}
        <button
          type="button"
          onClick={() => onSelect(node.id)}
          className={cn(
            "flex min-w-0 flex-1 items-center justify-between gap-2 rounded px-1 py-1.5 text-left text-sm",
            active && "font-semibold",
          )}
          title={`${node.nameEn} / ${node.namePl}`}
        >
          <span className="truncate">{node.nameEn}</span>
          {node.senseCount != null && node.senseCount > 0 && (
            <span
              className={cn(
                "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums",
                active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500",
              )}
            >
              {node.senseCount}
            </span>
          )}
        </button>
      </div>
      {expanded && hasChildren && (
        <ul className="ml-1 border-l pl-1">
          {children.map((c) => (
            <TreeNode
              key={c.id}
              node={c}
              childrenMap={childrenMap}
              depth={depth + 1}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function CategoryTreeBrowser({
  selectedId,
  onSelect,
  withCounts = true,
  className,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  withCounts?: boolean;
  className?: string;
}) {
  const tree = useAsyncData(() => taxonomyApi.tree(withCounts), [withCounts]);
  const childrenMap = tree.data ? buildChildrenMap(tree.data.categories) : null;
  const roots = childrenMap?.get(null) ?? [];

  return (
    <div className={className}>
      {tree.loading && !tree.data ? (
        <LoadingBlock label="Loading categories…" />
      ) : tree.error ? (
        <ErrorBlock message={tree.error} onRetry={tree.reload} />
      ) : (
        <>
          <button
            type="button"
            onClick={() => onSelect(null)}
            className={cn(
              "mb-1 flex h-10 w-full items-center gap-2 rounded-md px-2 text-sm",
              selectedId === null ? "bg-emerald-50 font-semibold text-emerald-900" : "hover:bg-accent",
            )}
          >
            All categories
          </button>
          <ul className="max-h-[420px] overflow-y-auto">
            {roots.map((n) => (
              <TreeNode
                key={n.id}
                node={n}
                childrenMap={childrenMap ?? new Map()}
                depth={0}
                selectedId={selectedId}
                onSelect={(id) => onSelect(id)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SenseMiniPicker (exported, reused by sets + activity wizard)
// ---------------------------------------------------------------------------

export function SenseMiniPicker({
  selectedIds,
  onToggle,
  pageSize = 8,
  listClassName = "max-h-72",
}: {
  selectedIds: Set<string>;
  onToggle: (sense: SenseRow) => void;
  pageSize?: number;
  listClassName?: string;
}) {
  const [query, setQuery] = useState("");
  const q = useDebounced(query);
  const search = useAsyncData(
    () => vocabularyApi.search({ q: q || undefined, pageSize }),
    [q, pageSize],
  );
  const senses = search.data?.senses ?? [];

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search English or Polish…"
          className="h-10 pl-9"
          aria-label="Search vocabulary for picker"
        />
      </div>
      <div className={cn("space-y-1 overflow-y-auto rounded-lg border p-1", listClassName)}>
        {search.loading && senses.length === 0 ? (
          <LoadingBlock label="Searching…" />
        ) : search.error ? (
          <ErrorBlock message={search.error} onRetry={search.reload} />
        ) : senses.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No words match.</p>
        ) : (
          senses.map((s) => {
            const checked = selectedIds.has(s.id);
            return (
              <label
                key={s.id}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                  checked ? "bg-emerald-50" : "hover:bg-accent",
                )}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() => onToggle(s)}
                  aria-label={`Select ${s.lemma}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{s.display}</span>
                  <span className="text-muted-foreground"> — {s.polish}</span>
                </span>
                <CefrBadge cefr={s.cefr} />
                <span className="w-12 shrink-0 text-right text-[10px] uppercase text-muted-foreground">{s.pos}</span>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sense detail dialog
// ---------------------------------------------------------------------------

function asRecords(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null);
}
function asStr(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function asNum(v: unknown): number | null {
  return typeof v === "number" ? v : null;
}

export function SenseDetailDialog({
  senseId,
  open,
  onOpenChange,
}: {
  senseId: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const detail = useAsyncData(
    async () => (open && senseId ? vocabularyApi.sense(senseId) : null),
    [open, senseId],
  );
  const sense = (detail.data?.sense ?? null) as Record<string, unknown> | null;
  const learners = detail.data?.learners ?? null;

  const translations = sense ? asRecords(sense.translations) : [];
  const examples = sense ? asRecords(sense.examples) : [];
  const relations = sense ? asRecords(sense.relations) : [];
  const categories = sense ? asRecords(sense.categories) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 text-xl">
            {sense ? asStr(sense.display) || asStr(sense.lemma) : "Sense detail"}
            {sense && <CefrBadge cefr={asStr(sense.cefr) || "UNKNOWN"} />}
            {sense && <span className="text-xs font-normal uppercase text-muted-foreground">{asStr(sense.pos)}</span>}
          </DialogTitle>
          <DialogDescription>
            {learners !== null ? `Learned by ${learners} student${learners === 1 ? "" : "s"}` : "Full dictionary entry"}
          </DialogDescription>
        </DialogHeader>

        {detail.loading && !sense ? (
          <LoadingBlock />
        ) : detail.error ? (
          <ErrorBlock message={detail.error} onRetry={detail.reload} />
        ) : sense ? (
          <div className="space-y-4 text-sm">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Definition</p>
              <p>{asStr(sense.definition) || "—"}</p>
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Polish</p>
              <p className="font-medium">
                {Array.isArray(sense.translations)
                  ? translations.map((t) => asStr(t.polish)).filter(Boolean).join("; ") || "—"
                  : asStr(sense.polish) || "—"}
              </p>
            </div>

            {examples.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Examples</p>
                <ul className="list-inside list-disc space-y-1 text-muted-foreground">
                  {examples.slice(0, 6).map((ex, i) => (
                    <li key={i}>
                      {asStr(ex.en) || asStr(ex.text) || asStr(ex.sentence) || "—"}
                      {(asStr(ex.pl) || asStr(ex.translation)) && (
                        <span className="italic"> — {asStr(ex.pl) || asStr(ex.translation)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {relations.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Related words</p>
                <div className="flex flex-wrap gap-1.5">
                  {relations.map((r, i) => (
                    <span key={i} className="rounded-md border bg-slate-50 px-2 py-1 text-xs">
                      <span className="text-muted-foreground">{asStr(r.type)}:</span>{" "}
                      {asStr(r.target) || asStr(r.lemma) || asStr(r.targetLemma) || "—"}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {categories.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Categories</p>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((c, i) => (
                    <span key={i} className="rounded-md border bg-slate-50 px-2 py-1 text-xs">
                      {asStr(c.name) || asStr(c.nameEn) || "—"}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-xs text-muted-foreground sm:grid-cols-3">
              <div>
                <p className="font-semibold text-foreground">Frequency</p>
                <p>
                  {asNum(sense.freqRank) != null ? `#${asNum(sense.freqRank)}` : "—"}
                  {asStr(sense.freqBand) ? ` · ${asStr(sense.freqBand)}` : ""}
                </p>
              </div>
              <div>
                <p className="font-semibold text-foreground">CEFR confidence</p>
                <p>{asStr(sense.cefrConfidence) || "—"}</p>
              </div>
              <div>
                <p className="font-semibold text-foreground">Source</p>
                <p>{asStr(sense.source) || asStr(sense.provenance) || "FreeDict / frequency heuristics"}</p>
              </div>
              <div>
                <p className="font-semibold text-foreground">Sense key</p>
                <p className="font-mono">{asStr(sense.senseKey) || "—"}</p>
              </div>
              <div>
                <p className="font-semibold text-foreground">QC status</p>
                <p>{asStr(sense.qcStatus) || "—"}</p>
              </div>
              <div>
                <p className="font-semibold text-foreground">Flags</p>
                <p>
                  {[
                    sense.isProperNoun === true ? "proper noun" : null,
                    sense.isTechnical === true ? "technical" : null,
                  ]
                    .filter(Boolean)
                    .join(", ") || "—"}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// AddToSetDialog (exported)
// ---------------------------------------------------------------------------

export function AddToSetDialog({
  sense,
  open,
  onOpenChange,
  onAdded,
}: {
  sense: SenseRow | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onAdded?: () => void;
}) {
  const { toast } = useToast();
  const sets = useAsyncData(async () => (open ? setsApi.list() : null), [open]);
  const [choice, setChoice] = useState("new");
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setChoice("new");
      setNewName("");
    }
  }, [open, sense?.id]);

  const submit = async () => {
    if (!sense) return;
    setBusy(true);
    try {
      if (choice === "new") {
        const name = newName.trim() || `Words: ${sense.lemma}`;
        const res = await setsApi.create(name, undefined, [sense.id]);
        toast({ title: "Set created", description: `“${res.set.name}” with 1 word.` });
      } else {
        const res = await setsApi.addItems(choice, [sense.id]);
        if (res.added > 0) toast({ title: "Added to set" });
        else toast({ title: "Already in that set", description: "Nothing to add." });
      }
      onOpenChange(false);
      onAdded?.();
    } catch (err) {
      toast({ title: "Could not add to set", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add to set</DialogTitle>
          <DialogDescription>
            Add “{sense?.lemma ?? ""} — {sense?.polish ?? ""}” to an existing set or create a new one.
          </DialogDescription>
        </DialogHeader>
        {sets.loading && !sets.data ? (
          <LoadingBlock label="Loading sets…" />
        ) : (
          <div className="space-y-3">
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger className="h-10 w-full" aria-label="Choose set">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="new">➕ Create new set…</SelectItem>
                {(sets.data?.sets ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} ({s.itemCount})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {choice === "new" && (
              <div className="space-y-1.5">
                <Label htmlFor="new-set-name">New set name</Label>
                <Input
                  id="new-set-name"
                  className="h-10"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Travel basics"
                />
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button className="h-10" onClick={() => void submit()} disabled={busy}>
            {busy ? "Adding…" : "Add"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Sense list row
// ---------------------------------------------------------------------------

function SenseRowCard({
  sense,
  onDetails,
  onAddToSet,
}: {
  sense: SenseRow;
  onDetails: () => void;
  onAddToSet: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const longDef = sense.definition.length > 140;
  return (
    <li className="rounded-xl border bg-card p-4 transition-colors hover:border-emerald-200">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold">{sense.display}</span>
            <span className="text-xs uppercase text-muted-foreground">{sense.pos}</span>
            <CefrBadge cefr={sense.cefr} />
            {sense.freqRank != null && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600" title="Frequency rank">
                #{sense.freqRank}
              </span>
            )}
            {sense.studentState && (
              <span className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px]">
                <StatusBadge status={sense.studentState.status} />
                {sense.studentState.due && <span className="font-medium text-rose-600">due</span>}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm font-medium text-emerald-800">{sense.polishAll.join("; ") || sense.polish}</p>
          <p
            className={cn(
              "mt-1 text-sm text-muted-foreground",
              !expanded && longDef && "line-clamp-2",
            )}
          >
            {sense.definition || "No definition"}
          </p>
          {longDef && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="mt-0.5 text-xs text-emerald-700 underline underline-offset-2"
            >
              {expanded ? "Show less" : "Show more"}
            </button>
          )}
          {sense.categories.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {sense.categories.slice(0, 4).map((c) => (
                <span key={c.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600" title={c.namePl}>
                  {c.name}
                </span>
              ))}
              {sense.categories.length > 4 && (
                <span className="text-[10px] text-muted-foreground">+{sense.categories.length - 4}</span>
              )}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" className="h-10 gap-1.5" onClick={onAddToSet} aria-label={`Add ${sense.lemma} to set`}>
            <LibraryBig className="size-4" aria-hidden /> Add to set
          </Button>
          <Button variant="ghost" className="size-10 p-0" onClick={onDetails} aria-label={`Details for ${sense.lemma}`}>
            <Info className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Main view
// ---------------------------------------------------------------------------

const PAGE_SIZE = 20;

export default function VocabularyView() {
  const [query, setQuery] = useState("");
  const q = useDebounced(query);
  const [cefr, setCefr] = useState<string[]>([]);
  const [pos, setPos] = useState("all");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  // student context
  const [studentId, setStudentId] = useState("none");
  const [studentFilter, setStudentFilter] = useState("assigned");
  const students = useAsyncData(() => studentsApi.list({ status: "active", page: 1 }), []);

  const search = useAsyncData(
    () =>
      vocabularyApi.search({
        q: q || undefined,
        cefr: cefr.length ? cefr : undefined,
        pos: pos === "all" ? undefined : [pos],
        categoryId: categoryId ?? undefined,
        studentId: studentId === "none" ? undefined : studentId,
        studentFilter: studentId === "none" ? undefined : studentFilter,
        page,
        pageSize: PAGE_SIZE,
      }),
    [q, cefr, pos, categoryId, studentId, studentFilter, page],
  );

  const senses = search.data?.senses ?? [];
  const total = search.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / (search.data?.pageSize ?? PAGE_SIZE)));

  const [detailId, setDetailId] = useState<string | null>(null);
  const [addToSetSense, setAddToSetSense] = useState<SenseRow | null>(null);

  const toggleCefr = (level: string) => {
    setPage(1);
    setCefr((prev) => (prev.includes(level) ? prev.filter((c) => c !== level) : [...prev, level]));
  };

  const hasFilters = q !== "" || cefr.length > 0 || pos !== "all" || categoryId !== null || studentId !== "none";

  return (
    <div>
      {/* header handled inline (title + filters share the card) */}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Vocabulary</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Browse the master vocabulary — {total ? `${total} matching senses` : "search, filter and build sets"}.
          Student data is never modified from here.
        </p>
      </div>

      {/* toolbar */}
      <Card className="mb-6">
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search English, Polish or definition…"
                className="h-10 pl-9"
                aria-label="Search vocabulary"
              />
            </div>
            <Select
              value={pos}
              onValueChange={(v) => {
                setPos(v);
                setPage(1);
              }}
            >
              <SelectTrigger className="h-10 w-44" aria-label="Part of speech">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any part of speech</SelectItem>
                {POS_OPTIONS.map((p) => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={studentId}
              onValueChange={(v) => {
                setStudentId(v);
                setPage(1);
              }}
            >
              <SelectTrigger className="h-10 w-52" aria-label="Student context">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No student context</SelectItem>
                {(students.data?.students ?? []).map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {studentId !== "none" && (
              <Select value={studentFilter} onValueChange={(v) => { setStudentFilter(v); setPage(1); }}>
                <SelectTrigger className="h-10 w-40" aria-label="Student filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STUDENT_FILTERS.map((f) => (
                    <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {hasFilters && (
              <Button
                variant="ghost"
                className="h-10 gap-1.5"
                onClick={() => {
                  setQuery("");
                  setCefr([]);
                  setPos("all");
                  setCategoryId(null);
                  setStudentId("none");
                  setPage(1);
                }}
                aria-label="Clear all filters"
              >
                <RotateCcw className="size-4" aria-hidden /> Clear
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">CEFR:</span>
            {CEFR_LEVELS.map((level) => {
              const active = cefr.includes(level);
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => toggleCefr(level)}
                  aria-pressed={active}
                  className={cn(
                    "min-h-8 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:bg-emerald-50",
                  )}
                >
                  {level}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* category tree */}
        <Card className="w-full shrink-0 lg:w-72">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Categories</CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <CategoryTreeBrowser
              selectedId={categoryId}
              onSelect={(id) => {
                setCategoryId(id);
                setPage(1);
              }}
            />
          </CardContent>
        </Card>

        {/* results */}
        <div className="min-w-0 flex-1">
          {search.loading && senses.length === 0 ? (
            <LoadingBlock label="Searching vocabulary…" />
          ) : search.error ? (
            <ErrorBlock message={search.error} onRetry={search.reload} />
          ) : senses.length === 0 ? (
            <EmptyState
              title="No words match"
              hint="Try fewer filters or a different search term."
            />
          ) : (
            <>
              <p className="mb-3 text-sm text-muted-foreground">
                {total} sense{total === 1 ? "" : "s"} · page {search.data?.page ?? page} of {pageCount}
              </p>
              <ul className="space-y-3">
                {senses.map((s) => (
                  <SenseRowCard
                    key={s.id}
                    sense={s}
                    onDetails={() => setDetailId(s.id)}
                    onAddToSet={() => setAddToSetSense(s)}
                  />
                ))}
              </ul>
              <div className="mt-4 flex items-center justify-end gap-3 text-sm">
                <Button
                  variant="outline"
                  className="h-10"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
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
            </>
          )}
        </div>
      </div>

      <SenseDetailDialog senseId={detailId} open={detailId !== null} onOpenChange={(o) => !o && setDetailId(null)} />
      <AddToSetDialog
        sense={addToSetSense}
        open={addToSetSense !== null}
        onOpenChange={(o) => !o && setAddToSetSense(null)}
        onAdded={search.reload}
      />
    </div>
  );
}
