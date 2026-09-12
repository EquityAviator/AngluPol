"use client";
// Activity-link entry (#/a/<token>) — validates permanent/expiring/single-use
// activity links at the SERVER boundary, then hands off to the student app.

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { activityLinkApi, studentApi } from "@/lib/api-client";
import { setStudentToken } from "@/lib/api-client";
import { navigate } from "@/lib/hash-router";
import { LoadingBlock } from "@/components/shared/ui-bits";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle } from "lucide-react";
import type { ActivityTypeValue } from "@/lib/client-types";

export default function ActivityLinkEntryView({ token }: { token: string }) {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [message, setMessage] = useState("");
  const [assignment, setAssignment] = useState<{ id: string; title: string; type: ActivityTypeValue; status: string } | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await activityLinkApi.validate(token);
        if (cancelled) return;
        if (!res.ok) {
          setState("error");
          setMessage(
            res.reason === "token expired"
              ? "This activity link has expired."
              : res.reason === "token revoked"
                ? "This activity link has been revoked by the teacher."
                : res.reason === "token already used"
                  ? "This single-use link has already been used."
                  : "This activity link is not valid.",
          );
          return;
        }
        // remember the student context via a one-time exchange: the link is tied
        // to one student, so we can mint access by consuming the link token.
        setAssignment(res.assignment ?? null);
        setState("ok");
      } catch {
        if (!cancelled) {
          setState("error");
          setMessage("Could not validate this link. Please try again.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function start() {
    if (!assignment) return;
    setStarting(true);
    try {
      // consume marks single-use links as used (server-side)
      const res = await activityLinkApi.validate(token, true);
      if (!res.ok) {
        setMessage("This link can no longer be used.");
        setState("error");
        return;
      }
      // The link authenticates the assignment: start a session for it via the
      // activity-link session bootstrap.
      const boot = await fetch(`/api/activity-link/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({ token }),
      });
      if (!boot.ok) throw new Error("bootstrap failed");
      const data = (await boot.json()) as { sessionId: string; token: string };
      setStudentToken(data.token);
      navigate(`/s/activity/${data.sessionId}`);
    } catch {
      setMessage("Could not start this activity. Ask your teacher for a new link.");
      setState("error");
    } finally {
      setStarting(false);
    }
  }

  if (state === "loading") return <div className="flex min-h-screen items-center justify-center"><LoadingBlock label="Validating link…" /></div>;

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 to-emerald-50/50 p-4">
      <Card className="w-full max-w-md shadow-xl">
        <CardHeader className="text-center">
          <div className={`mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl ${state === "ok" ? "bg-emerald-600" : "bg-red-500"} text-white`}>
            {state === "ok" ? <CheckCircle2 className="h-6 w-6" /> : <XCircle className="h-6 w-6" />}
          </div>
          <CardTitle>{state === "ok" ? "Activity ready" : "Link problem"}</CardTitle>
          <CardDescription>{state === "ok" ? assignment?.title ?? "Your teacher prepared an activity for you." : message}</CardDescription>
          {state === "ok" && assignment && (
            <div className="mt-1 flex justify-center gap-2">
              <Badge variant="secondary">{assignment.type}</Badge>
              {assignment.status !== "ASSIGNED" && <Badge variant="outline">{assignment.status}</Badge>}
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {state === "ok" ? (
            <Button className="w-full" onClick={start} disabled={starting}>
              {starting ? "Starting…" : "Start activity"}
            </Button>
          ) : (
            <Button variant="outline" className="w-full" onClick={() => navigate("/")}>
              Back to home
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
