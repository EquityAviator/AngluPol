"use client";
// Root single-page shell — hash routing (sandbox exposes only "/").
// Route map:
//   /                      → landing
//   /teacher/login         → teacher login
//   /teacher/*             → teacher studio (auth-guarded)
//   /s/<token>             → student app entry (private URL)
//   /s/activity/<sessionId>→ student activity player (token from storage)
//   /a/<token>             → activity link entry
//   /student-help          → student access help

import { useEffect } from "react";
import { useHashRoute, navigate } from "@/lib/hash-router";
import { useDocumentTitle, DEFAULT_DOCUMENT_TITLE } from "@/lib/use-document-title";
import { TeacherAuthProvider, useTeacherAuth } from "@/contexts/teacher-auth";
import { StudentAuthProvider } from "@/contexts/student-auth";
import { getStudentToken } from "@/lib/api-client";
import HomeView from "@/views/home-view";
import StudentHelpView from "@/views/student-help-view";
import LoginView from "@/views/teacher/login-view";
import ActivityLinkEntryView from "@/views/activity-link-entry-view";
import TeacherApp from "@/views/teacher/teacher-app";
import StudentApp from "@/views/student/student-app";
import { LoadingBlock } from "@/components/shared/ui-bits";

function TeacherGate({ route }: { route: string }) {
  const { teacher, loading } = useTeacherAuth();
  useEffect(() => {
    if (!loading && !teacher) navigate("/teacher/login");
  }, [loading, teacher]);
  if (loading) return <div className="flex min-h-screen items-center justify-center"><LoadingBlock /></div>;
  if (!teacher) return <LoginView />;
  return <TeacherApp route={route} />;
}

function StudentGate({ token }: { token: string }) {
  return (
    <StudentAuthProvider>
      <StudentApp entryToken={token} />
    </StudentAuthProvider>
  );
}

function Router() {
  const route = useHashRoute();
  const seg = route.segments;

  // Browser-tab titles for routes that don't manage their own (teacher/student
  // apps set theirs internally; null = no-op so children always win).
  const title =
    seg.length === 0
      ? DEFAULT_DOCUMENT_TITLE
      : seg[0] === "student-help"
        ? "Student access help"
        : seg[0] === "teacher"
          ? seg[1] === "login"
            ? "Teacher sign in"
            : null // TeacherApp owns it
          : seg[0] === "a"
            ? "Open activity"
            : seg[0] === "s"
              ? null // StudentApp owns it
              : "Page not found";
  useDocumentTitle(title);

  // Pre-mount: render a neutral shell so SSR HTML matches the client exactly
  // (deep links like #/teacher/... resolve right after hydration).
  if (!route.ready) {
    return <div className="min-h-screen" aria-busy="true" />;
  }

  if (seg.length === 0) return <HomeView />;

  if (seg[0] === "student-help") return <StudentHelpView />;
  if (seg[0] === "teacher") {
    if (seg[1] === "login") return <LoginView />;
    return <TeacherGate route={route.path} />;
  }
  if (seg[0] === "a" && seg[1]) return <ActivityLinkEntryView token={seg[1]} />;
  if (seg[0] === "s") {
    if (seg[1] === "activity" && seg[2]) {
      // direct activity session entry (token already in storage)
      if (!getStudentToken()) return <StudentApp entryToken={null} route={route.path} />;
      return (
        <StudentAuthProvider>
          <StudentApp entryToken={null} route={route.path} />
        </StudentAuthProvider>
      );
    }
    if (seg[1]) return <StudentGate token={seg[1]} />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="text-4xl font-bold">404</p>
      <p className="text-muted-foreground">This page does not exist.</p>
      <a href="#/" className="text-sm underline underline-offset-4">Back to home</a>
    </div>
  );
}

export default function AppShell() {
  return (
    <TeacherAuthProvider>
      <Router />
    </TeacherAuthProvider>
  );
}
