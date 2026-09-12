# Gamification (XP & Streaks) — motivation layer

Status: additive feature (not in the original 50-requirement spec; follows the
same core/activity separation rules). All logic is **core-owned and
server-side** — the browser can never award itself points.

## Rules

XP (per COMPLETED session, computed in `completeSession`):

| Component        | Value                                   |
| ---------------- | --------------------------------------- |
| Base             | +10 XP                                  |
| Per correct item | +2 XP (cap +40) → max 50 XP per session |
| Abandoned/paused | no XP                                   |

Streak (UTC calendar days, `src/lib/core/gamification.ts`):

- Completing ≥ 1 session on a day qualifies that day.
- `streakLastDay` stores the last qualified day (`YYYY-MM-DD`, UTC).
- yesterday qualified → `streakDays + 1`; today already counted → unchanged;
  otherwise → `streakDays = 1`. Streaks never drop mid-gap except by reset.

Levels (cosmetic only, no gating): level `n` starts at `(n-1) * 150` XP.
Titles: Beginner → Explorer → Achiever → Word Hunter → Grammar Scout →
Polyglot in Training → Vocabulary Master (capped at the last title).

## Data model

`Student` columns: `xp Int`, `streakDays Int`, `streakLastDay String?`.
Added in a non-breaking migration (defaults 0/0/null); existing students
start at Level 1 "Beginner".

## API surface

- `POST /api/student/sessions/[id]/complete` → response now includes
  `award: { xpEarned, xpTotal, level, levelTitle, levelUp, streakDays, streakIncreased } | null`
  (null when the session was already completed).
- `GET /api/student/dashboard` → includes
  `gamification: { xp, level, levelTitle, xpIntoLevel, xpForNextLevel, streakDays, studiedToday }`.
- `GET /api/teacher/students` and `.../[id]`, `.../[id]/profile` → include
  `xp`, `streakDays`, `streakLastDay` per student.
- `GET /api/teacher/students/[id]/report` (CSV) → includes `# xp` /
  `# streak_days` summary lines.

## UI

- Student dashboard: level medallion + XP progress bar + streak flame
  (`dashboard-view.tsx`).
- Session complete screen: "+XP" banner, level-up callout, streak status
  (`session-complete.tsx`).
- Teacher students table: "Motivation" column (XP + streak chips);
  profile header shows XP and streak with the last study day.
