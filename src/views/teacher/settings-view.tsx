"use client";
// ============================================================================
// SettingsView — teacher account: change password + sign out.
// ============================================================================

import { useState } from "react";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useTeacherAuth } from "@/contexts/teacher-auth";
import { PageHeader, apiErrorMessage } from "./teacher-shell";
import { AttentionSettingsCard } from "./attention-settings";
import { authApi } from "@/lib/api-client";

const MIN_PASSWORD_LENGTH = 8;

export default function SettingsView() {
  const { toast } = useToast();
  const { teacher, logout } = useTeacherAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);

  const mismatch = confirm.length > 0 && next !== confirm;
  const tooShort = next.length > 0 && next.length < MIN_PASSWORD_LENGTH;
  const canSubmit = current.length > 0 && next.length >= MIN_PASSWORD_LENGTH && next === confirm && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      await authApi.changePassword(current, next);
      toast({
        title: "Password changed",
        description: "Use your new password the next time you sign in.",
      });
      setCurrent("");
      setNext("");
      setConfirm("");
    } catch (err) {
      toast({ title: "Could not change password", description: apiErrorMessage(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setSignOutOpen(false);
    try {
      await logout();
    } finally {
      navigate("/");
    }
  };

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Manage your teacher account and tune the dashboard's coaching signals."
      />

      <div className="max-w-4xl">
        <AttentionSettingsCard />
      </div>

      <div className="mt-6 grid max-w-4xl gap-6 lg:grid-cols-2">
        {/* Change password */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <KeyRound className="size-5" aria-hidden />
              </span>
              Change password
            </CardTitle>
            <CardDescription>
              {teacher ? `Signed in as ${teacher.email}` : "Update the password for your teacher account."}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="pw-current">Current password</Label>
                <Input
                  id="pw-current"
                  type="password"
                  autoComplete="current-password"
                  className="h-10"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw-new">New password</Label>
                <Input
                  id="pw-new"
                  type="password"
                  autoComplete="new-password"
                  className="h-10"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  aria-invalid={tooShort}
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                />
                {tooShort && (
                  <p className="text-xs text-rose-600" role="alert">
                    Must be at least {MIN_PASSWORD_LENGTH} characters.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pw-confirm">Confirm new password</Label>
                <Input
                  id="pw-confirm"
                  type="password"
                  autoComplete="new-password"
                  className="h-10"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  aria-invalid={mismatch}
                  required
                />
                {mismatch && (
                  <p className="text-xs text-rose-600" role="alert">
                    Passwords do not match.
                  </p>
                )}
              </div>
              <Button type="submit" className="h-10 w-full bg-emerald-600 text-white hover:bg-emerald-700" disabled={!canSubmit}>
                {busy ? "Saving…" : "Change password"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Session */}
        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <ShieldCheck className="size-5" aria-hidden />
                </span>
                Security
              </CardTitle>
              <CardDescription>Your session is a secure httpOnly cookie; signing out revokes it.</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              <ul className="space-y-1.5 text-sm text-muted-foreground">
                <li className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                  Student access works via private URLs — no passwords to leak.
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                  Students never see answer keys; grading happens on the server.
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                  Live monitor shows structured learning state only — never camera or audio.
                </li>
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Sign out</CardTitle>
              <CardDescription>End this session on the current device.</CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              <Button
                variant="outline"
                className={cn("h-10 gap-2")}
                onClick={() => setSignOutOpen(true)}
                aria-label="Sign out of teacher studio"
              >
                <LogOut className="size-4" aria-hidden /> Sign out
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <AlertDialog open={signOutOpen} onOpenChange={setSignOutOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out?</AlertDialogTitle>
            <AlertDialogDescription>
              You will return to the home page and need to sign in again to open Teacher Studio.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-10">Stay signed in</AlertDialogCancel>
            <AlertDialogAction
              className="h-10"
              onClick={(e) => {
                e.preventDefault();
                void signOut();
              }}
            >
              Sign out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
