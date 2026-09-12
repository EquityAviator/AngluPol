"use client";
// ============================================================================
// SetsView — vocabulary sets: grid, create, detail dialog with item management
// (add via mini picker, remove single items) and delete.
// ============================================================================

import { useEffect, useState } from "react";
import { LibraryBig, Plus, Trash2, X } from "lucide-react";
import { setsApi } from "@/lib/api-client";
import type { SenseRow } from "@/lib/client-types";
import { cn } from "@/lib/utils";
import {
  CefrBadge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  formatDateTime,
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
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { PageHeader, apiErrorMessage, useAsyncData } from "./teacher-shell";
import { SenseMiniPicker } from "./vocabulary-view";

interface SetCard {
  id: string;
  name: string;
  description: string | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Create dialog
// ---------------------------------------------------------------------------

function CreateSetDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: () => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await setsApi.create(name.trim(), description.trim() || undefined);
      toast({ title: "Set created" });
      setName("");
      setDescription("");
      onOpenChange(false);
      onCreated();
    } catch (err) {
      toast({ title: "Could not create set", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create vocabulary set</DialogTitle>
          <DialogDescription>Sets are reusable word pools for activity creation.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="set-name">Name</Label>
            <Input id="set-name" className="h-10" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Travel basics" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="set-desc">Description (optional)</Label>
            <Textarea id="set-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-10" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button className="h-10" onClick={() => void submit()} disabled={busy || !name.trim()}>
            {busy ? "Creating…" : "Create set"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Detail dialog
// ---------------------------------------------------------------------------

interface SetDetail {
  set: {
    id: string;
    name: string;
    description: string | null;
    itemCount: number;
    items: { senseId: string; lemma: string; display: string; pos: string; cefr: string; definition: string; polish: string }[];
  };
}

function SetDetailDialog({
  setId,
  open,
  onOpenChange,
  onChanged,
  onDeleted,
}: {
  setId: string | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const { toast } = useToast();
  const detail = useAsyncData(async () => (open && setId ? setsApi.get(setId) : null), [open, setId]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<SenseRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (open) {
      setSelected(new Set());
      setPicked([]);
    }
  }, [open, setId]);

  const data = detail.data as SetDetail | null;
  const items = data?.set.items ?? [];

  const togglePick = (sense: SenseRow) => {
    setPicked((prev) => (prev.some((p) => p.id === sense.id) ? prev.filter((p) => p.id !== sense.id) : [...prev, sense]));
  };

  const addSelected = async () => {
    if (!setId || picked.length === 0) return;
    setBusy(true);
    try {
      const res = await setsApi.addItems(setId, picked.map((p) => p.id));
      toast({ title: `${res.added} word${res.added === 1 ? "" : "s"} added`, description: res.skipped > 0 ? `${res.skipped} already in set.` : undefined });
      setPicked([]);
      detail.reload();
      onChanged();
    } catch (err) {
      toast({ title: "Could not add words", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (senseId: string, lemma: string) => {
    if (!setId) return;
    setBusy(true);
    try {
      await setsApi.removeItems(setId, [senseId]);
      toast({ title: `Removed “${lemma}”` });
      detail.reload();
      onChanged();
    } catch (err) {
      toast({ title: "Could not remove", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const deleteSet = async () => {
    if (!setId) return;
    setBusy(true);
    setConfirmDelete(false);
    try {
      await setsApi.delete(setId);
      toast({ title: "Set deleted" });
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      toast({ title: "Could not delete set", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LibraryBig className="size-5 text-emerald-600" aria-hidden />
            {data?.set.name ?? "Set"}
          </DialogTitle>
          <DialogDescription>
            {data ? `${data.set.itemCount} word${data.set.itemCount === 1 ? "" : "s"}` : "Loading…"}
            {data?.set.description ? ` · ${data.set.description}` : ""}
          </DialogDescription>
        </DialogHeader>

        {detail.loading && !data ? (
          <LoadingBlock label="Loading set…" />
        ) : detail.error ? (
          <ErrorBlock message={detail.error} onRetry={detail.reload} />
        ) : (
          <div className="space-y-5">
            {/* items */}
            {items.length === 0 ? (
              <EmptyState title="Empty set" hint="Use the picker below to add words." />
            ) : (
              <div className="max-h-72 overflow-y-auto rounded-xl border">
                <table className="w-full min-w-[600px] text-sm">
                  <thead>
                    <tr className="border-b bg-slate-50/80 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Word</th>
                      <th className="px-3 py-2 font-medium">Polish</th>
                      <th className="px-3 py-2 font-medium">CEFR</th>
                      <th className="px-3 py-2 font-medium">POS</th>
                      <th className="px-3 py-2 text-right font-medium">Remove</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.senseId} className="border-b last:border-0">
                        <td className="px-3 py-2 font-medium">{it.display}</td>
                        <td className="px-3 py-2 text-muted-foreground">{it.polish}</td>
                        <td className="px-3 py-2"><CefrBadge cefr={it.cefr} /></td>
                        <td className="px-3 py-2 text-xs uppercase text-muted-foreground">{it.pos}</td>
                        <td className="px-3 py-2 text-right">
                          <Button
                            variant="ghost"
                            className="size-10 p-0 text-muted-foreground hover:text-destructive"
                            onClick={() => void removeItem(it.senseId, it.lemma)}
                            disabled={busy}
                            aria-label={`Remove ${it.lemma} from set`}
                          >
                            <X className="size-4" aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* add picker */}
            <div className="rounded-xl border bg-slate-50/50 p-3">
              <p className="mb-2 text-sm font-medium">Add words</p>
              <SenseMiniPicker
                selectedIds={new Set(picked.map((p) => p.id))}
                onToggle={togglePick}
              />
              <div className="mt-2 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{picked.length} selected</span>
                <Button className="h-10 gap-2" onClick={() => void addSelected()} disabled={busy || picked.length === 0}>
                  <Plus className="size-4" aria-hidden /> Add {picked.length > 0 ? picked.length : ""} to set
                </Button>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="sm:justify-between">
          <Button
            variant="outline"
            className="h-10 gap-2 border-rose-200 text-rose-700 hover:bg-rose-50"
            onClick={() => setConfirmDelete(true)}
            disabled={busy}
          >
            <Trash2 className="size-4" aria-hidden /> Delete set
          </Button>
          <Button variant="outline" className="h-10" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this set?</AlertDialogTitle>
            <AlertDialogDescription>
              “{data?.set.name}” and its {data?.set.itemCount ?? 0} item(s) will be removed. Activities already
              created from it keep their snapshot of words.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-10 bg-destructive text-white hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void deleteSet();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

export default function SetsView() {
  const sets = useAsyncData(() => setsApi.list(), []);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const rows = sets.data?.sets ?? [];

  return (
    <div>
      <PageHeader
        title="Word sets"
        description="Curated word pools you can reuse when creating activities."
        action={
          <Button className="h-10 gap-2" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden /> Create set
          </Button>
        }
      />

      {sets.loading && rows.length === 0 ? (
        <LoadingBlock label="Loading sets…" />
      ) : sets.error ? (
        <ErrorBlock message={sets.error} onRetry={sets.reload} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No sets yet"
          hint="Create your first set, then add words from the Vocabulary page or right here."
          action={
            <Button className="mt-2 h-10 gap-2" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" aria-hidden /> Create set
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => (
            <Card
              key={s.id}
              className="cursor-pointer transition-colors hover:border-emerald-300"
              onClick={() => setDetailId(s.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setDetailId(s.id);
                }
              }}
              aria-label={`Open set ${s.name}`}
            >
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <LibraryBig className="size-4 text-emerald-600" aria-hidden />
                  {s.name}
                </CardTitle>
                {s.description && (
                  <CardDescription className="line-clamp-2">{s.description}</CardDescription>
                )}
              </CardHeader>
              <CardContent className="pt-0">
                <p className="text-2xl font-semibold tabular-nums">{s.itemCount}</p>
                <p className="text-xs text-muted-foreground">word{s.itemCount === 1 ? "" : "s"}</p>
              </CardContent>
              <CardFooter className={cn("pt-0 text-xs text-muted-foreground")}>
                Created {formatDateTime(s.createdAt)}
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <CreateSetDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={sets.reload} />
      <SetDetailDialog
        setId={detailId}
        open={detailId !== null}
        onOpenChange={(o) => !o && setDetailId(null)}
        onChanged={sets.reload}
        onDeleted={sets.reload}
      />
    </div>
  );
}
