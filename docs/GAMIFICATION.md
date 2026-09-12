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

## Achievements (added round 9)

Eight milestone badges, pure function `computeAchievements` over
server-aggregated stats (`src/lib/core/gamification.ts`) — no client trust,
no new event scans (reuses the dashboard's groupBy + a completed-sessions
select):

| id | Title | Unlock rule |
| --- | --- | --- |
| first-session | First Steps | 1 completed session |
| perfect-round | Perfect Round | 100% score in a session with ≥ 6 graded answers (`PERFECT_ROUND_MIN_ANSWERS`) |
| streak-3 | On a Roll | 3-day streak |
| streak-7 | Week Warrior | 7-day streak |
| correct-100 | Century Club | 100 `ANSWER_CORRECT` events all-time |
| sharpshooter | Sharpshooter | ≥ 85% accuracy over ≥ 50 graded answers |
| collector-50 | Word Collector | 50 senses met (ENCOUNTERED or beyond) |
| mastered-1 | Word Master | first MASTERED sense |

Response shape on `GET /api/student/dashboard` →
`achievements: [{ id, title, description, unlocked, progress (0–100), current, target }]`.
Locked badges render with a progress bar; the "closest badge" hint picks the
highest-`progress` locked badge. Memory practice-only misses never count as
graded answers (they emit no `ANSWER_*` event), so they never distort
Sharpshooter.

## UI

- Student dashboard: level medallion (conic-gradient XP ring) + XP progress
  bar + streak flame (`dashboard-view.tsx`); achievements grid
  (`achievements-card.tsx`) with unlocked shine sweep, locked progress bars
  and a closest-badge hint.
- Session complete screen: "+XP" banner, level-up callout, streak status
  (`session-complete.tsx`).
- Teacher students table: "Motivation" column (XP + streak chips);
  profile header shows XP and streak with the last study day.

## Teacher visibility (added round 10)

Achievements are teacher-visible in three places, all powered by
`src/lib/achievement-stats.ts` (one shared loader → identical counts on both
sides of the glass):

- **Students table** — Motivation column gains a `medal unlocked/total` chip
  (emerald when > 0).
- **Student profile** — header chip `x/y badges` + an "Achievements" card on
  the Overview tab (compact tiles with progress bars and tooltips).
- **Class leaderboard** (`GET /api/teacher/leaderboard`) — **teacher-only**
  ranking by graded answers in the window (XP, streak, accuracy, completed
  sessions as context). Deliberately NOT exposed to students: no student API
  returns rankings, keeping the classroom competitive element opt-in for the
  teacher's own insight ("who is putting in the work") rather than a public
  scoreboard.
