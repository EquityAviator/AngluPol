"use client";
// ============================================================================
// StudentApp — entry + routing for the student experience.
//   • entryToken present  → validate via useStudentAuth().enter()
//   • no token at all     → friendly "invalid link" card
//   • authenticated       → /s/activity/<id> → ActivityPlayer
//                           anything else   → StudentShell + Dashboard/My words
// ============================================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import { useStudentAuth } from "@/contexts/student-auth";
import { ApiClientError, getStudentToken, studentApi } from "@/lib/api-client";
import { navigate } from "@/lib/hash-router";
import { useDocumentTitle } from "@/lib/use-document-title";
import { ACTIVITY_LABELS } from "@/lib/client-types";
import { Spinner } from "@/components/shared/ui-bits";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Link2Off, Home } from "lucide-react";
import type { StudentDashboard } from "@/lib/client-types";
import StudentShell, { type StudentTab } from "./student-shell";
import DashboardView from "./dashboard-view";
import MyWordsView from "./my-words-view";
import ActivityPlayer from "@/views/activities/activity-player";

function InvalidLinkCard() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 to-emerald-50/50 dark:from-[#111815] dark:to-[#13261e]/60 p-4">
      <Card className="w-full max-w-md shadow-xl">
        <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
            <Link2Off className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <p className="text-lg font-semibold">Can&apos;t open your learning space</p>
            <p className="text-sm text-muted-foreground">
              This link is invalid or no longer active. Ask your teacher for a new one.
            </p>
          </div>
          <Button variant="outline" className="min-h-11" onClick={() => navigate("/")}>
            <Home className="h-4 w-4" />
            Back to home
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function CheckingLink() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-gradient-to-br from-slate-50 to-emerald-50/50 dark:from-[#111815] dark:to-[#13261e]/60">
      <Spinner className="h-7 w-7 text-emerald-600" />
      <p className="text-sm font-medium text-muted-foreground">Checking your link…</p>
    </div>
  );
}

const ACTIVITY_ROUTE_RE = /^\/s\/activity\/([^/?#]+)/;

export default function StudentApp({ entryToken, route }: { entryToken: string | null; route?: string }) {
  const { me, loading, error, enter, leave } = useStudentAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState<StudentTab>("dashboard");
  const [starting, setStarting] = useState(false);
  const [dashboard, setDashboard] = useState<StudentDashboard | null>(null);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  // client-only: sessionStorage is unavailable during prerender
  const [hasStoredToken] = useState<boolean>(() =>
    typeof window !== "undefined" ? getStudentToken() !== null : false,
  );

  useEffect(() => {
    if (entryToken) void enter(entryToken);
  }, [entryToken, enter]);

  const activityId = useMemo(() => route?.match(ACTIVITY_ROUTE_RE)?.[1] ?? null, [route]);

  const loadDashboard = useCallback(async () => {
    setDashboardError(null);
    try {
      const res = await studentApi.dashboard();
      setDashboard(res);
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : "Could not load your dashboard.");
    }
  }, []);

  // (Re)load the dashboard whenever we're authenticated and NOT inside an
  // activity — this also refreshes counts after finishing an activity.
  useEffect(() => {
    if (me && !activityId) void loadDashboard();
  }, [me, activityId, loadDashboard]);

  const backToDashboard = useCallback(() => {
    const token = getStudentToken();
    if (token) navigate(`/s/${token}`);
    else navigate("/");
  }, []);

  const handleLogout = useCallback(() => {
    leave();
    navigate("/");
  }, [leave]);

  const startSession = useCallback(
    async (source: Record<string, unknown>, label?: string) => {
      if (starting) return;
      setStarting(true);
      try {
        const res = await studentApi.createSession(source);
        navigate(`/s/activity/${res.sessionId}`);
      } catch (err) {
        const message =
          err instanceof ApiClientError && err.code === "NOTHING_TO_PRACTICE"
            ? "No words match this choice yet — try a different scope."
            : err instanceof Error
              ? err.message
              : "Could not start this activity. Please try again.";
        toast({
          variant: "destructive",
          title: label ? `Couldn't start ${label.toLowerCase()}` : "Couldn't start activity",
          description: message,
        });
      } finally {
        setStarting(false);
      }
    },
    [starting, toast],
  );

  // browser-tab title follows the student's context (activity > tab > default).
  // Hook MUST run before the gate returns below (rules of hooks).
  const activeSessionType = dashboard?.recentSessions.find((s) => s.id === activityId)?.type;
  const firstName = me?.student.name.split(" ")[0] || me?.student.name || "";
  useDocumentTitle(
    activityId
      ? `${activeSessionType ? ACTIVITY_LABELS[activeSessionType] : "Activity"} · Practice`
      : me
        ? tab === "words"
          ? "My words"
          : `${firstName}'s learning space`
        : null,
  );

  // ---- gate: entry token validation --------------------------------------
  if (entryToken) {
    if (loading) return <CheckingLink />;
    if (error || !me) return <InvalidLinkCard />;
  } else if (!hasStoredToken) {
    // No private link at all (also covers bare /s/activity mounts without a token)
    return <InvalidLinkCard />;
  } else if (!me) {
    if (loading) return <CheckingLink />;
    return <InvalidLinkCard />;
  }

  const studentName = me?.student.name ?? "";

  // ---- authenticated: activity route --------------------------------------
  if (activityId) {
    return <ActivityPlayer sessionId={activityId} onExit={backToDashboard} />;
  }

  // ---- authenticated: shell + views ---------------------------------------
  return (
    <StudentShell
      name={studentName}
      tab={tab}
      dueCount={dashboard?.dueCount ?? me?.dueCount ?? 0}
      onTabChange={setTab}
      onLogout={handleLogout}
    >
      {starting && (
        <div className="fixed inset-x-0 top-20 z-50 flex justify-center px-4" role="status" aria-live="polite">
          <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-4 py-2 text-sm font-medium text-emerald-800 shadow-lg">
            <Spinner className="h-4 w-4 text-emerald-600" />
            Preparing your activity…
          </div>
        </div>
      )}

      {tab === "words" ? (
        <MyWordsView onBackToDashboard={() => setTab("dashboard")} />
      ) : dashboardError ? (
        <Card className="mt-6">
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <p className="text-sm text-destructive">{dashboardError}</p>
            <Button variant="outline" className="min-h-11" onClick={() => void loadDashboard()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : dashboard ? (
        <DashboardView
          data={dashboard}
          starting={starting}
          onStartAssignment={(assignmentId) => void startSession({ kind: "ASSIGNMENT", assignmentId })}
          onStartReview={() =>
            void startSession({ kind: "SELF_PRACTICE", activityType: "FLASHCARDS", scope: "DUE" }, "review session")
          }
          onStartPractice={(cfg) =>
            void startSession(
              {
                kind: "SELF_PRACTICE",
                activityType: cfg.activityType,
                scope: cfg.scope,
                ...(cfg.cefr && cfg.cefr.length > 0 ? { cefr: cfg.cefr } : {}),
                ...(cfg.itemCount ? { itemCount: cfg.itemCount } : {}),
                ...(cfg.pairCount ? { pairCount: cfg.pairCount } : {}),
              },
              cfg.activityType,
            )
          }
          onOpenWords={() => setTab("words")}
          onResumeSession={(sessionId) => navigate(`/s/activity/${sessionId}`)}
        />
      ) : (
        <div className="flex justify-center py-16">
          <Spinner className="h-6 w-6 text-emerald-600" />
        </div>
      )}
    </StudentShell>
  );
}
