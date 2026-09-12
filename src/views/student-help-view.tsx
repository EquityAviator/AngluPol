"use client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { navigate } from "@/lib/hash-router";
import { GraduationCap, Info, Link2 } from "lucide-react";

export default function StudentHelpView() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 to-sky-50/50 p-4">
      <Card className="w-full max-w-lg shadow-xl shadow-slate-200/60">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-600 text-white">
            <GraduationCap className="h-6 w-6" />
          </div>
          <CardTitle>Student access</CardTitle>
          <CardDescription>
            Students don&apos;t sign in with a password. Your teacher gives you a private learning link that looks like
            <code className="mx-1 rounded bg-muted px-1.5 py-0.5 text-xs">…/#/s/AbC123…</code>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
            <p className="text-muted-foreground">
              Open the link your teacher shared with you. It is personal — don&apos;t share it with classmates,
              anyone with the link can see your learning progress.
            </p>
          </div>
          <Button variant="outline" className="w-full" onClick={() => navigate("/")}>
            <Link2 className="mr-2 h-4 w-4" /> Back to home
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
