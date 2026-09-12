"use client";
// ============================================================================
// TeacherApp — route switch for the teacher studio.
// Route contract:
//   /teacher/dashboard | /teacher/students | /teacher/students/<id>
//   /teacher/vocabulary | /teacher/sets | /teacher/activities
//   /teacher/assignments | /teacher/monitor[/<sessionId>] | /teacher/data
//   /teacher/settings      — anything else redirects to /teacher/dashboard
// ============================================================================

import { useEffect, type ReactNode } from "react";
import { navigate } from "@/lib/hash-router";
import { useDocumentTitle } from "@/lib/use-document-title";
import { LoadingBlock } from "@/components/shared/ui-bits";
import TeacherShell from "./teacher-shell";
import DashboardView from "./dashboard-view";
import StudentsView from "./students-view";
import StudentProfileView from "./student-profile-view";
import VocabularyView from "./vocabulary-view";
import SetsView from "./sets-view";
import ActivitiesView from "./activities-view";
import AssignmentsView from "./assignments-view";
import MonitorView from "./monitor-view";
import DataView from "./data-view";
import SettingsView from "./settings-view";

const KNOWN_PAGES = new Set([
  "dashboard",
  "students",
  "vocabulary",
  "sets",
  "activities",
  "assignments",
  "monitor",
  "data",
  "settings",
]);

// browser-tab titles per studio page (central map — single source of truth)
const PAGE_TITLES: Record<string, string> = {
  dashboard: "Teacher dashboard",
  students: "Students",
  vocabulary: "Vocabulary browser",
  sets: "Word sets",
  activities: "Activities",
  assignments: "Assignments",
  monitor: "Live monitor",
  data: "Data import & export",
  settings: "Settings",
};

export default function TeacherApp({ route }: { route: string }) {
  const segments = route.split("/").filter(Boolean); // ["teacher", page, sub?]
  const page = segments[1] ?? "";
  const sub = segments[2] ?? null;
  const known = KNOWN_PAGES.has(page);

  useDocumentTitle(
    known
      ? `${sub && page === "students" ? "Student profile" : sub && page === "monitor" ? "Live session" : PAGE_TITLES[page] ?? "Teacher Studio"} · Teacher Studio`
      : null,
  );

  useEffect(() => {
    if (!known) navigate("/teacher/dashboard");
  }, [known]);

  if (!known) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingBlock label="Opening teacher studio…" />
      </div>
    );
  }

  let view: ReactNode;
  switch (page) {
    case "students":
      view = sub ? <StudentProfileView studentId={sub} /> : <StudentsView />;
      break;
    case "vocabulary":
      view = <VocabularyView />;
      break;
    case "sets":
      view = <SetsView />;
      break;
    case "activities":
      view = <ActivitiesView />;
      break;
    case "assignments":
      view = <AssignmentsView />;
      break;
    case "monitor":
      view = <MonitorView focusSessionId={sub} />;
      break;
    case "data":
      view = <DataView />;
      break;
    case "settings":
      view = <SettingsView />;
      break;
    case "dashboard":
    default:
      view = <DashboardView />;
      break;
  }

  return <TeacherShell route={route}>{view}</TeacherShell>;
}
