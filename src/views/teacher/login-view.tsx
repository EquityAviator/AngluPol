"use client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTeacherAuth } from "@/contexts/teacher-auth";
import { navigate } from "@/lib/hash-router";
import { BookOpenText, GraduationCap, Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";

export default function LoginView() {
  const { login } = useTeacherAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate("/teacher/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hero-mesh flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 to-emerald-50/50 p-4">
      <div className="elp-rise w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-600/25 transition-transform duration-300 hover:scale-105">
            <GraduationCap className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">AngluPol — Teacher Studio</h1>
          <p className="text-sm text-muted-foreground">English–Polish personalized learning platform</p>
        </div>
        <Card className="border-slate-200/80 shadow-xl shadow-emerald-900/5 backdrop-blur">
          <CardHeader>
            <CardTitle>Sign in</CardTitle>
            <CardDescription>Teacher accounts are required to manage students, vocabulary and assignments.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teacher@example.com"
                  className="h-11 transition-shadow focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••"
                  className="h-11 transition-shadow focus:ring-2 focus:ring-emerald-500/30"
                />
              </div>
              {error && (
                <p className="elp-pop rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" className="h-11 w-full shadow-md shadow-emerald-600/20 transition-transform active:scale-[0.99]" disabled={busy}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                Sign in
              </Button>
            </form>
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900/80">
              <BookOpenText className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              Students don&apos;t sign in — they use their private learning link.
            </div>
            <Button variant="ghost" className="mt-2 w-full text-muted-foreground" onClick={() => navigate("/")}>
              Back to home
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
