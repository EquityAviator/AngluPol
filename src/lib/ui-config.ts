// Shared UI constants (round 11) — single source of truth for UI-level
// heuristics that previously lived as magic numbers in views.
//
// NOTE: LIVE_WINDOW_MS is a *presentation* heuristic only ("does this session
// look active on the teacher dashboard?"). It is intentionally NOT part of the
// domain model or the database — sessions are resumable regardless. Per-activity
// values were considered and rejected for now: all four activities have similar
// natural interaction rhythms, and a single honest constant is easier to reason
// about. Revisit if activities with different rhythms are added.

/** A dashboard session counts as "live" if the student interacted within this window. */
export const LIVE_WINDOW_MS = 45 * 60 * 1000;

/** Human-readable label for tooltips/hints (kept in sync with LIVE_WINDOW_MS). */
export const LIVE_WINDOW_MINUTES = Math.round(LIVE_WINDOW_MS / 60_000);
