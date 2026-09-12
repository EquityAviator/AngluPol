"use client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { navigate } from "@/lib/hash-router";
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
  Layers,
} from "lucide-react";

const FEATURES = [
  { icon: BookOpenText, title: "Sense-based vocabulary", text: "Every meaning is its own learning item — bank as a financial institution, river bank and fish shoal are learned and tracked independently, each with its own Polish translation, CEFR level and example." },
  { icon: Layers, title: "FSRS spaced repetition", text: "One central scheduler (FSRS-4.5) shared by every activity. A miss in Memory reschedules the word for Flashcards and Quiz too." },
  { icon: Gamepad2, title: "Four learning activities", text: "Flashcards, Memory/Matching, multiple-choice Quiz and Fill-in-the-Blank — all server-graded, all feeding the same learning state." },
  { icon: ClipboardList, title: "Assignments & sets", text: "Build reusable vocabulary sets, create activities from sets, CEFR/category filters or due words, then assign with permanent, expiring or single-use links." },
  { icon: MonitorSmartphone, title: "Live teacher mirror", text: "Watch a student's structured activity state in real time — boards, cards, scores and progress. No screen capture, ever." },
  { icon: BarChart3, title: "Dashboards & analytics", text: "Per-student profiles with FSRS schedules, difficult words, CEFR/category distributions and complete event history." },
];

export default function HomeView() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-emerald-50/40">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <GraduationCap className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold tracking-tight">AngluPol</span>
          <Badge variant="outline" className="hidden sm:inline-flex">English → Polski</Badge>
        </div>
        <nav className="flex items-center gap-2" aria-label="Main">
          <Button variant="ghost" onClick={() => navigate("/student-help")} className="hidden sm:inline-flex">
            <Link2 className="mr-2 h-4 w-4" /> I have a student link
          </Button>
          <Button onClick={() => navigate("/teacher/login")}>
            <LayoutDashboard className="mr-2 h-4 w-4" /> Teacher sign in
          </Button>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <section className="py-10 text-center sm:py-16">
          <h1 className="mx-auto max-w-3xl text-balance text-4xl font-extrabold tracking-tight sm:text-5xl">
            Personalized English learning for Polish speakers
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-pretty text-base text-muted-foreground sm:text-lg">
            A production platform connecting a large sense-based English–Polish vocabulary database with
            FSRS spaced repetition, four learning activities, teacher tooling and live monitoring — one connected system.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Button size="lg" onClick={() => navigate("/teacher/login")}>
              Teacher sign in
            </Button>
            <Button size="lg" variant="outline" onClick={() => navigate("/student-help")}>
              Open a student link
            </Button>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Platform features">
          {FEATURES.map((f) => (
            <Card key={f.title} className="border-slate-200/80 shadow-sm transition-shadow hover:shadow-md">
              <CardHeader className="pb-2">
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <f.icon className="h-5 w-5" />
                </div>
                <CardTitle className="text-base">{f.title}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">{f.text}</CardContent>
            </Card>
          ))}
        </section>

        <section className="mt-10 rounded-2xl border bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-700">
              <ListChecks className="h-6 w-6" />
            </div>
            <div className="flex-1">
              <h2 className="text-lg font-semibold">How students start</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Students don&apos;t create accounts or passwords. The teacher creates a student and shares a
                <span className="font-medium text-foreground"> private random link</span>. Opening it unlocks a personal,
                isolated learning environment with assigned activities, due reviews and progress.
              </p>
            </div>
            <Button variant="outline" onClick={() => navigate("/student-help")}>
              <Puzzle className="mr-2 h-4 w-4" /> Student entry
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t bg-white/60 py-6 mt-auto">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span>AngluPol — English–Polish Personalized Learning Platform</span>
          <span>FSRS-4.5 scheduling · sense-based vocabulary · live state mirroring (no media capture)</span>
        </div>
      </footer>
    </div>
  );
}
