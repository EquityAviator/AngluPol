"use client";
// ============================================================================
// DataView — export (CSV / Excel / JSON) and validation-first import.
// Master vocabulary only: student personal data is never exported.
// ============================================================================

import { useRef, useState } from "react";
import {
  Braces,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { dataApi } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { LoadingBlock, formatDateTime } from "@/components/shared/ui-bits";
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
import { useToast } from "@/hooks/use-toast";
import { PageHeader, apiErrorMessage } from "./teacher-shell";
import WeeklyDigestCard from "./digest-card";

type ValidateResult = Awaited<ReturnType<typeof dataApi.importValidate>>;
type CommitResult = Awaited<ReturnType<typeof dataApi.importCommit>>;

const EXPORT_FORMATS: {
  format: "csv" | "xlsx" | "json";
  title: string;
  description: string;
  icon: typeof FileText;
}[] = [
  {
    format: "csv",
    title: "CSV",
    description: "Universal comma-separated format — opens in any spreadsheet or pipeline tool.",
    icon: FileText,
  },
  {
    format: "xlsx",
    title: "Excel (.xlsx)",
    description: "Formatted workbook with headers, ready for review and offline editing.",
    icon: FileSpreadsheet,
  },
  {
    format: "json",
    title: "JSON",
    description: "Structured export including translations, categories and provenance metadata.",
    icon: Braces,
  },
];

function ExportCard({
  format,
  title,
  description,
  icon: Icon,
}: {
  format: "csv" | "xlsx" | "json";
  title: string;
  description: string;
  icon: typeof FileText;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
            <Icon className="size-5" aria-hidden />
          </span>
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <Button
          className="h-10 w-full gap-2 bg-emerald-600 text-white hover:bg-emerald-700"
          onClick={() => window.open(dataApi.exportUrl(format), "_blank")}
          aria-label={`Download master vocabulary as ${title}`}
        >
          <Download className="size-4" aria-hidden /> Download
        </Button>
      </CardContent>
    </Card>
  );
}

export default function DataView() {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [validating, setValidating] = useState(false);
  const [report, setReport] = useState<ValidateResult | null>(null);
  const [committing, setCommitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const accept = ".csv,.xlsx,.json";

  const handleFile = async (f: File) => {
    const okType = /\.(csv|xlsx|json)$/i.test(f.name);
    if (!okType) {
      toast({ title: "Unsupported file", description: "Please choose a .csv, .xlsx or .json file.", variant: "destructive" });
      return;
    }
    setFile(f);
    setReport(null);
    setValidating(true);
    try {
      const res = await dataApi.importValidate(f);
      setReport(res);
    } catch (err) {
      toast({ title: "Validation failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setValidating(false);
    }
  };

  const commit = async () => {
    if (!file) return;
    setCommitting(true);
    setConfirmOpen(false);
    try {
      const res: CommitResult = await dataApi.importCommit(file);
      toast({
        title: "Import committed",
        description: `${res.created} created · ${res.updated} updated of ${res.totalRows} rows.`,
      });
      setFile(null);
      setReport(null);
      if (inputRef.current) inputRef.current.value = "";
    } catch (err) {
      toast({ title: "Import failed", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Data"
        description="Export the master vocabulary or import new words — every import is validated before anything is written."
      />

      {/* Export */}
      <section aria-labelledby="export-heading">
        <h2 id="export-heading" className="mb-3 text-lg font-semibold">Export</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {EXPORT_FORMATS.map((f) => (
            <ExportCard key={f.format} {...f} />
          ))}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden />
          Exports contain master vocabulary only — student data is never exported.
        </p>
      </section>

      {/* Weekly digest (round 14) — per-student aggregates for check-ins;
          lives here because it is the one export that *does* carry student
          names, so it must not sit under the "master vocabulary only" note. */}
      <section aria-labelledby="digest-heading" className="mt-8">
        <h2 id="digest-heading" className="sr-only">Weekly digest</h2>
        <WeeklyDigestCard />
      </section>

      {/* Import */}
      <section aria-labelledby="import-heading" className="mt-10">
        <h2 id="import-heading" className="mb-3 text-lg font-semibold">Import</h2>

        <div className="mb-4 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
          <div>
            <p className="font-medium text-emerald-900">Validation-first, always</p>
            <p className="mt-0.5 text-emerald-800/80">
              Your file is checked row by row <em>before</em> anything is written to the vocabulary. You will see a
              full report — only when it is clean (or acceptable) do you press “Commit import”. Nothing is modified
              by uploading alone.
            </p>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
          {/* dropzone */}
          <Card className="h-fit">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">1 · Choose a file</CardTitle>
              <CardDescription>.csv, .xlsx or .json — up to a few thousand rows</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFile(f);
                }}
                className={cn(
                  "flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors",
                  dragOver ? "border-emerald-500 bg-emerald-50" : "border-slate-300 hover:border-emerald-400 hover:bg-slate-50",
                )}
                onClick={() => inputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    inputRef.current?.click();
                  }
                }}
                aria-label="Upload a vocabulary file"
              >
                <Upload className="size-7 text-slate-400" aria-hidden />
                <p className="text-sm font-medium">
                  {file ? file.name : "Drop a file here or click to browse"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {file ? `${(file.size / 1024).toFixed(1)} KB · uploaded ${formatDateTime(new Date().toISOString())}` : accept.replaceAll(".", "")}
                </p>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept={accept}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                }}
                aria-label="Vocabulary import file input"
              />
              {validating && <LoadingBlock label="Validating file…" />}
            </CardContent>
          </Card>

          {/* report */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">2 · Validation report</CardTitle>
              <CardDescription>Nothing is written until you commit below.</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {!report ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Upload a file to see the row-by-row validation report.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-xl font-semibold tabular-nums">{report.totalRows}</p>
                      <p className="text-xs text-muted-foreground">total rows</p>
                    </div>
                    <div className="rounded-lg bg-emerald-50 p-3">
                      <p className="text-xl font-semibold tabular-nums text-emerald-700">{report.validRows}</p>
                      <p className="text-xs text-muted-foreground">valid</p>
                    </div>
                    <div className="rounded-lg bg-rose-50 p-3">
                      <p className="text-xl font-semibold tabular-nums text-rose-600">{report.totalRows - report.validRows}</p>
                      <p className="text-xs text-muted-foreground">errors</p>
                    </div>
                  </div>

                  {report.errors.length > 0 && (
                    <div className="max-h-96 overflow-y-auto rounded-lg border">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b bg-slate-50/80 text-left text-xs uppercase text-muted-foreground">
                            <th className="px-3 py-2 font-medium">Row</th>
                            <th className="px-3 py-2 font-medium">Problem</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.errors.slice(0, 100).map((e, i) => (
                            <tr key={i} className="border-b last:border-0">
                              <td className="px-3 py-1.5 tabular-nums text-muted-foreground">{e.row}</td>
                              <td className="px-3 py-1.5 text-rose-700">{e.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {report.errors.length > 100 && (
                        <p className="border-t bg-slate-50 px-3 py-1.5 text-xs text-muted-foreground">
                          Showing first 100 of {report.errors.length} errors.
                        </p>
                      )}
                    </div>
                  )}

                  {report.sample.length > 0 && (
                    <div className="rounded-lg border p-3">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Sample of parsed rows
                      </p>
                      <ul className="space-y-1 font-mono text-xs text-muted-foreground">
                        {report.sample.slice(0, 3).map((row, i) => (
                          <li key={i} className="truncate">
                            {Object.entries(row)
                              .slice(0, 6)
                              .map(([k, v]) => `${k}=${String(v)}`)
                              .join("  ·  ")}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    {report.validRows > 0 && report.errors.length === 0 ? (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                        <CheckCircle2 className="size-4" aria-hidden /> File is clean — ready to commit.
                      </p>
                    ) : report.validRows > 0 ? (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-amber-700">
                        <TriangleAlert className="size-4" aria-hidden />
                        {report.errors.length} row(s) will be skipped; valid rows can still be imported.
                      </p>
                    ) : (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-rose-600">
                        <TriangleAlert className="size-4" aria-hidden /> No valid rows — fix the file and re-upload.
                      </p>
                    )}
                    <Button
                      className="h-10 gap-2 bg-emerald-600 text-white hover:bg-emerald-700"
                      disabled={report.validRows === 0 || committing}
                      onClick={() => setConfirmOpen(true)}
                    >
                      {committing ? "Committing…" : "Commit import"}
                    </Button>
                    <Button
                      variant="ghost"
                      className="h-10"
                      onClick={() => {
                        setFile(null);
                        setReport(null);
                        if (inputRef.current) inputRef.current.value = "";
                      }}
                    >
                      Start over
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Commit import?</AlertDialogTitle>
            <AlertDialogDescription>
              {report?.validRows} valid row(s) from “{file?.name}” will be written to the master vocabulary
              ({report?.errors.length ?? 0} invalid rows skipped). This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Review again</AlertDialogCancel>
            <AlertDialogAction
              className="h-10"
              onClick={(e) => {
                e.preventDefault();
                void commit();
              }}
            >
              Commit
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
