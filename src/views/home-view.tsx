"use client";
// ============================================================================
// HomeView — marketing/entry surface. Rich animated hero (gradient mesh,
// floating vocabulary card, live DB stats band), feature grid with staggered
// reveal, student onboarding strip. Animations respect prefers-reduced-motion.
// ============================================================================
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { navigate } from "@/lib/hash-router";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import {
  BarChart3,
  BookOpenText,
  ClipboardList,
  Gamepad2,
  GraduationCap,
  LayoutDashboard,
  Link2,
  ListChecks,
  MonitorSmartphone,
  Puzzle,
  Sparkles,
  Layers,
} from "lucide-react";

const FEATURES = [
  { icon: BookOpenText, title: "Sense-based vocabulary", text: "Every meaning is its own learning item — bank as a financial institution, river bank and fish shoal are learned and tracked independently, each with its own Polish translation, CEFR level and example.", tint: "bg-emerald-50 text-emerald-700" },
  { icon: Layers, title: "FSRS spaced repetition", text: "One central scheduler (FSRS-4.5) shared by every activity. A miss in Memory reschedules the word for Flashcards and Quiz too.", tint: "bg-violet-50 text-violet-700" },
  { icon: Gamepad2, title: "Four learning activities", text: "Flashcards, Memory/Matching, multiple-choice Quiz and Fill-in-the-Blank — all server-graded, all feeding the same learning state.", tint: "bg-amber-50 text-amber-700" },
  { icon: ClipboardList, title: "Assignments & sets", text: "Build reusable vocabulary sets, create activities from sets, CEFR/category filters or due words, then assign with permanent, expiring or single-use links.", tint: "bg-rose-50 text-rose-700" },
  { icon: MonitorSmartphone, title: "Live teacher mirror", text: "Watch a student's structured activity state in real time — boards, cards, scores and progress. No screen capture, ever.", tint: "bg-teal-50 text-teal-700" },
  { icon: BarChart3, title: "Dashboards & analytics", text: "Per-student profiles with FSRS schedules, difficult words, CEFR/category distributions and complete event history.", tint: "bg-sky-50 text-sky-700" },
];

function useCountUp(target: number, durationMs = 900): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (target <= 0) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / durationMs);
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);
  return value;
}

function StatBand() {
  const [stats, setStats] = useState<{ senses: number; words: number; activities: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/teacher/public-stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && typeof d.senses === "number") {
          setStats({ senses: d.senses ?? 0, words: d.words ?? 0, activities: d.activityTypes ?? 4 });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const senses = useCountUp(stats?.senses ?? 0);
  const words = useCountUp(stats?.words ?? 0);
  if (!stats) return null;
  return (
    <dl className="mx-auto mt-9 grid max-w-lg grid-cols-3 gap-3" aria-label="Vocabulary database size">
      {[
        { label: "word meanings", value: senses },
        { label: "English words", value: words },
        { label: "activity types", value: stats.activities },
      ].map((s) => (
        <div key={s.label} className="rounded-2xl border border-slate-200/80 bg-white/70 px-3 py-3 text-center shadow-sm backdrop-blur">
          <dd className="text-2xl font-extrabold tabular-nums text-emerald-700">{s.value.toLocaleString()}</dd>
          <dt className="mt-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{s.label}</dt>
        </div>
      ))}
    </dl>
  );
}

/** Decorative floating flashcard stack for the hero (pure CSS animation). */
function HeroCards() {
  return (
    <div className="pointer-events-none absolute inset-0 hidden overflow-hidden xl:block" aria-hidden="true">
      <div className="hero-float absolute right-[2.5%] top-[10%] w-40 rotate-6 rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-xl backdrop-blur">
        <span className="inline-flex rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-800">PL → EN</span>
        <p className="mt-2 text-2xl font-extrabold text-slate-900">książka</p>
        <p className="text-sm font-medium text-emerald-700">book</p>
      </div>
      <div className="hero-float-slow absolute right-[10%] top-[64%] w-36 -rotate-3 rounded-2xl border border-slate-200 bg-white/90 p-3.5 shadow-xl backdrop-blur">
        <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">EN → PL</span>
        <p className="mt-1.5 text-xl font-extrabold text-slate-900">river bank</p>
        <p className="text-xs font-medium text-emerald-700">brzeg rzeki</p>
      </div>
      <div className="hero-float-slower absolute right-[1%] top-[72%] w-32 rotate-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-3 shadow-lg backdrop-blur">
        <p className="flex items-center gap-1.5 text-sm font-bold text-amber-800">
          <Sparkles className="h-4 w-4" /> +12 XP
        </p>
        <p className="text-xs text-amber-700">3-day streak 🔥</p>
      </div>
    </div>
  );
}

export default function HomeView() {
  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-white to-emerald-50/40 dark:from-[#111815] dark:to-[#13261e]/40">
      <header className="sticky top-0 z-40 border-b border-slate-200/60 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-sm">
              <GraduationCap className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight">AngluPol</span>
            <Badge variant="outline" className="hidden sm:inline-flex">English → Polski</Badge>
          </div>
          <nav className="flex items-center gap-2" aria-label="Main">
            <Button variant="ghost" onClick={() => navigate("/student-help")} className="hidden sm:inline-flex">
              <Link2 className="mr-2 h-4 w-4" /> I have a student link
            </Button>
            <ThemeToggle />
            <Button onClick={() => navigate("/teacher/login")} className="shadow-sm transition-transform active:scale-[0.98]">
              <LayoutDashboard className="mr-2 h-4 w-4" /> Teacher sign in
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 sm:px-6">
        {/* hero */}
        <section className="hero-mesh relative py-12 text-center sm:py-20">
          <HeroCards />
          <p className="elp-rise mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-800">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Sense-based · FSRS-4.5 · live classroom mirror
          </p>
          <h1 className="elp-rise mx-auto max-w-3xl text-balance text-4xl font-extrabold tracking-tight sm:text-5xl" style={{ animationDelay: "60ms" }}>
            Personalized English learning{" "}
            <span className="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 bg-clip-text text-transparent">for Polish speakers</span>
          </h1>
          <p className="elp-rise mx-auto mt-4 max-w-2xl text-pretty text-base text-muted-foreground sm:text-lg" style={{ animationDelay: "120ms" }}>
            A production platform connecting a large sense-based English–Polish vocabulary database with
            FSRS spaced repetition, four learning activities, teacher tooling and live monitoring — one connected system.
          </p>
          <div className="elp-rise mt-8 flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: "180ms" }}>
            <Button size="lg" onClick={() => navigate("/teacher/login")} className="h-12 px-7 shadow-md shadow-emerald-600/20 transition-transform hover:-translate-y-0.5 active:scale-[0.98]">
              Teacher sign in
            </Button>
            <Button size="lg" variant="outline" onClick={() => navigate("/student-help")} className="h-12 bg-white/80 px-7 backdrop-blur transition-transform hover:-translate-y-0.5 active:scale-[0.98]">
              Open a student link
            </Button>
          </div>
          <StatBand />
        </section>

        {/* features */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Platform features">
          {FEATURES.map((f, i) => (
            <Card
              key={f.title}
              className="elp-rise group relative overflow-hidden border-slate-200/80 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
              style={{ animationDelay: `${140 + i * 70}ms` }}
            >
              <div className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-emerald-100/0 blur-2xl transition-colors duration-300 group-hover:bg-emerald-100/70" aria-hidden="true" />
              <CardHeader className="pb-2">
                <div className={cn("mb-2 flex h-10 w-10 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110", f.tint)}>
                  <f.icon className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">{f.title}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm leading-relaxed text-muted-foreground">{f.text}</CardContent>
            </Card>
          ))}
        </section>

        {/* students strip */}
        <section className="elp-rise mt-10 overflow-hidden rounded-2xl border bg-white shadow-sm" style={{ animationDelay: "560ms" }}>
          <div className="flex flex-col items-start gap-4 bg-gradient-to-r from-violet-50/70 via-white to-emerald-50/50 p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
              <ListChecks className="h-6 w-6" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-semibold">How students start</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                Students don&apos;t create accounts or passwords. The teacher creates a student and shares a
                <span className="font-medium text-foreground"> private random link</span>. Opening it unlocks a personal,
                isolated learning environment with assigned activities, due reviews, XP streaks and progress.
              </p>
            </div>
            <Button variant="outline" onClick={() => navigate("/student-help")} className="transition-transform active:scale-[0.98]">
              <Puzzle className="mr-2 h-4 w-4" /> Student entry
            </Button>
          </div>
        </section>
      </main>

      <footer className="mt-auto border-t bg-white/60 py-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span>AngluPol — English–Polish Personalized Learning Platform</span>
          <span>FSRS-4.5 scheduling · sense-based vocabulary · live state mirroring (no media capture)</span>
        </div>
      </footer>
    </div>
  );
}
