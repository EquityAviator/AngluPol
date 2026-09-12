# API Reference

All endpoints live under `/api/**` as Next.js App Router route handlers
(`src/app/api/**/route.ts`). JSON in / JSON out.

## Conventions

**Success** — 200 with `Cache-Control: no-store`, body shape per endpoint below.

**Error envelope** (from `src/lib/api-utils.ts`):

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid input", "…": "optional extras" } }
```

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `BAD_JSON` | Body is not valid JSON |
| 401 | `UNAUTHENTICATED` | Missing/invalid teacher cookie or student bearer token |
| 403 | `CSRF` | Mutating request missing `X-Requested-With: XMLHttpRequest` |
| 403 | `FORBIDDEN` | Object-level authorization failed (other student's data) |
| 404 | `*_NOT_FOUND` | Resource does not exist or is not visible to the caller |
| 409 | `SESSION_CLOSED`, `CONFLICT` | Finished session, duplicate, deleting an in-use activity |
| 422 | `VALIDATION_ERROR` | zod issues (extra `issues` array) |
| 422 | `FORBIDDEN_EVENT` | `ANSWER_CORRECT`/`ANSWER_INCORRECT` submitted to the events endpoint |
| 429 | `RATE_LIMITED` | Sliding-window limit hit (extra `retryAfterSec`) |
| 500 | `INTERNAL` | Unhandled server error (logged) |

**Auth modes**

- `teacher` — httpOnly opaque session cookie (set by `/api/auth/login`) **plus**
  `X-Requested-With: XMLHttpRequest` on every mutating request (CSRF defense).
- `student` — `Authorization: Bearer <token>` (master private-URL token **or**
  minted session token from an activity link).
- `internal` — `x-internal-secret: <INTERNAL_API_SECRET>` header (service-to-service).
- `public` — no auth; rate-limited (brute-force protection).

**Rate limits** (per class, per IP — see `docs/SECURITY.md`):
login 10/min · token links 30/min · student API 240/min · teacher API 600/min ·
export 12/min · import 6/min.

---

## Auth

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| POST `/api/auth/login` | public (10/min) | `{email, password}` | `{teacher:{id,email,name}}`; sets httpOnly session cookie |
| POST `/api/auth/logout` | teacher | — | `{ok:true}`; revokes the session row + clears cookie |
| GET `/api/auth/me` | teacher | — | `{teacher:{id,email,name}}` or 401 |
| POST `/api/auth/change-password` | teacher | `{currentPassword, newPassword}` (≥8 chars) | `{ok:true}`; revokes all other sessions |

Errors: login `401 BAD_CREDENTIALS`, `429 RATE_LIMITED`; change-password
`400 WRONG_PASSWORD` / `422 VALIDATION_ERROR`.

## Internal (service-to-service)

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| POST `/api/internal/realtime-auth` | `x-internal-secret` | `{kind:"teacher"\|"student"\|"mirror", token, sessionId?}` | `{ok:true, studentId?, teacherId?}` or `{ok:false}` (never 200-with-secret details; fail-closed) |

Errors: `401 UNAUTHORIZED` (bad secret), `400 BAD_JSON`.

## Teacher — students & learning states

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| GET `/api/teacher/students` | teacher | `?search=&status=&page=` | `{students:[…], total, page}` with state counts + due counts + `badges:{unlocked,total}` per student |
| POST `/api/teacher/students` | teacher | `{name, level?, notes?}` | `{student, token}` — **raw private-URL token, shown once** |
| GET `/api/teacher/students/:id` | teacher | — | `{student, counts, sessions, assignments}` |
| PATCH `/api/teacher/students/:id` | teacher | `{name?, level?, notes?, active?}` | `{student}` |
| POST `/api/teacher/students/:id` | teacher | action dispatch: `{action:"regenerate-token"\|"revoke-token"\|"deactivate"\|"activate", …}` | `{student, token?}` (token only on regenerate) |
| GET `/api/teacher/students/:id/profile` | teacher | — | `{profile, counts, recentSessions, performance, forecast, achievements}` — badge view list (same rules as the student sees) |
| POST `/api/teacher/students/:id/token` | teacher | `{action:"regenerate"\|"revoke"}` | `{token?}` — one-time display on regenerate |
| GET `/api/teacher/students/:id/states` | teacher | `?status=&due=&page=` | `{states:[LearningStateDTO], total}` |
| POST `/api/teacher/students/:id/states` | teacher | bulk: `{action:"assign"\|"retire"\|"set-status", senseIds[], status?}` | `{updated}` |
| GET `/api/teacher/students/:id/states/:senseId` | teacher | — | `LearningStateDTO` + review history head |
| PATCH `/api/teacher/students/:id/states/:senseId` | teacher | `{status?, overrideNote?, resetScheduling?}` | updated `LearningStateDTO` — sets `manualOverride=true, lastModifiedBy=TEACHER` |

Errors: `404 STUDENT_NOT_FOUND`, `403 FORBIDDEN` (never possible teacher-side but
enforced), `422 VALIDATION_ERROR`.

## Teacher — dashboard, vocabulary, taxonomy, analytics

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| GET `/api/teacher/dashboard` | teacher | — | KPIs: students, due-now, active sessions (with `updatedAt` for live/idle split), state pipeline, recent events |
| GET `/api/teacher/heatmap` | teacher | `?days=7` (3–30) | `{days:[iso…], students:[{id,name,total,days:[{date,count,correct}]}], byActivity:[{activityType,answers,accuracy}]}` — answers per student per UTC day (correct=`null` when count=0) + per-activity accuracy over the same window |
| GET `/api/teacher/vocabulary/search` | teacher | `?q=&cefr=&pos=&category=&page=` | `{senses:[…], total}` |
| GET `/api/teacher/vocabulary/senses/:id` | teacher | — | full sense: translations, examples, categories, relations |
| GET `/api/teacher/taxonomy` | teacher | — | `{tree:[Category…]}` 3-level |
| GET `/api/teacher/stats/distributions` | teacher | `?studentId?` | CEFR / status / activity distributions |
| GET `/api/teacher/leaderboard` | teacher | `?days=7` (3–30) | `{days, generatedAt, rows:[{studentId,name,level,xp,streakDays,studiedToday,answers,accuracy,sessionsCompleted}]}` — **teacher-only** ranking by graded answers in the window (students never see it) |
| GET `/api/teacher/attention` | teacher | `?days=7` (3–30), `?studentId=` (optional single-student filter for the profile banner) | `{generatedAt, days, thresholds:{struggleAccuracy,struggleMinAnswers,dueBacklogMin}, rows:[{studentId,name,level,lastAccessAt,signals:[{kind,severity,label,detail}],dueComposition?:[{cefr,count}]}]}` — coaching signals per active student, only students with ≥1 signal; kinds: `STRUGGLING` (<`struggleAccuracy`% accuracy over ≥`struggleMinAnswers` answers, high), `GONE_QUIET` (no graded answers in window, high), `STREAK_AT_RISK` (has streak, not studied today, medium — **suppressed on Sat/Sun UTC, weekend grace**), `DUE_BACKLOG` (≥`dueBacklogMin` due now, medium — rows carrying it also include `dueComposition`, the top-3 CEFR buckets of the due words, since round 14); thresholds come from the teacher's saved settings (defaults 60/5/15); sorted by severity then name |
| GET `/api/teacher/settings/attention` | teacher | — | `{config, defaults, limits:{…{min,max,step}}, custom}` — effective coaching thresholds (saved row or defaults) + slider ranges for the Settings UI |
| PUT `/api/teacher/settings/attention` | teacher | `{struggleAccuracy 30–90, struggleMinAnswers 3–20, dueBacklogMin 5–100}` (ints) | `{ok:true, config}` — upserts `TeacherSettings.attentionConfig`; the attention feed applies the saved values immediately |
| POST `/api/teacher/sessions/:id/close` | teacher | — | `{ok:true, session:{id,status:"ABANDONED",endedAt}}` — teacher closes a student's ACTIVE/PAUSED session (events preserved, session no longer resumable); `404` unknown id, `409 ALREADY_CLOSED` when already finished |
| GET `/api/teacher/digest` | teacher | `?days=7` (3–30), `&format=json` (optional, round 14) | default: `text/csv` attachment (`anglopol-digest-<days>d-<date>.csv`, UTF-8 BOM) — one row per student (answers, accuracy, sessions, XP, streak, studied-today, learning-state pipeline counts, due-now/due-7d, badges unlocked/total, strongest activity with ≥3-answer sample) + `ALL STUDENTS` totals row; with `format=json`: `{generatedAt, days, students:[…same aggregates as objects], totals:{…}}` for the Data view digest preview + text summary |
| GET `/api/teacher/events` | teacher | `?studentId=&sessionId=&type=&activityType=&before=<ISO cursor>&limit=10–200` | `{nextCursor, events:[{id,sequence,type,activityType,student,lemma,polish,direction,response,correct,responseTimeMs,sessionId,eventVersion,payload,createdAt}]}` — newest-first feed; `before` + `nextCursor` give keyset pagination for the profile Activity timeline (round 14); `polish` = primary translation of the practised sense; invalid `before` is ignored (restarts) instead of erroring |
| GET `/api/teacher/reviews` | teacher | `?studentId=&page=` | `ReviewLog` audit trail |
| GET `/api/teacher/public-stats` | public (30/min) | — | aggregate vocabulary counts only (`{senses, words, activityTypes}`) — no student data |
| GET `/api/teacher/students/:id/report` | teacher | — | per-student CSV progress report (summary block + FSRS columns) — download |

## Teacher — sets

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| GET `/api/teacher/sets` | teacher | — | `{sets:[…+itemCount]}` |
| POST `/api/teacher/sets` | teacher | `{name, description?}` | `{set}` |
| GET `/api/teacher/sets/:id` | teacher | — | `{set, items:[sense…]}` |
| PATCH `/api/teacher/sets/:id` | teacher | `{name?, description?}` | `{set}` |
| DELETE `/api/teacher/sets/:id` | teacher | — | `{ok:true}` |
| POST `/api/teacher/sets/:id/items` | teacher | `{senseIds:[…]}` | `{added, skipped}` (upsert) |
| DELETE `/api/teacher/sets/:id/items` | teacher | `{senseIds:[…]}` (or `?senseId=`) | `{removed}` |

Errors: `404 SET_NOT_FOUND`; deletes cascade to items only.

## Teacher — activities, assignments, monitor

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| GET `/api/teacher/activities` | teacher | `?type=` | `{activities:[…+assignmentCounts]}` |
| POST `/api/teacher/activities` | teacher | `{type, title, config, selection}` — selection = `MANUAL`\|`SET`\|`FILTERS`\|`STUDENT_DUE`\|`STUDENT_DIFFICULT`\|`STUDENT_ASSIGNED` | `{activity, preview:{warnings, sampleItems}}` (sanitized — no answer key) |
| GET `/api/teacher/activities/:id` | teacher | — | `{activity, assignments, preview}` |
| PATCH `/api/teacher/activities/:id` | teacher | `{title?, config?}` | `{activity}` |
| DELETE `/api/teacher/activities/:id` | teacher | — | `409 CONFLICT` if assignments exist, else `{ok:true}` |
| GET `/api/teacher/assignments` | teacher | `?status=&studentId=` | `{assignments:[…+activity+student]}` |
| POST `/api/teacher/assignments` | teacher | `{activityId, studentIds:[…], dueAt?, instructions?, linkType?}` | `{assignments:[…], links:[{studentId, url}]}` — private URLs shown once |
| PATCH `/api/teacher/assignments/:id` | teacher | `{status?:"CANCELLED"\|"ASSIGNED", dueAt?}` | `{assignment}` |
| GET `/api/teacher/monitor/sessions` | teacher | — | `{sessions:[active/paused sessions + live progress]}` |
| GET `/api/teacher/monitor/sessions/:id` | teacher | — | REST mirror snapshot (fallback for the socket) |
| POST `/api/teacher/monitor/token` | teacher | — | `{token}` — short-lived monitor token for the realtime service |

## Teacher — data portability (req 37)

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| GET `/api/teacher/export` | teacher (12/min) | `?format=json\|csv\|xlsx` | master vocabulary file; `elp-vocabulary@1` meta for JSON; deterministic order; **never** exports students/tokens |
| POST `/api/teacher/import` | teacher (6/min) | multipart file + `mode=VALIDATE\|COMMIT` | VALIDATE: `{report:{rows, valid, errors:[{row,message}]}}`; COMMIT: `{imported, updated}` (only after a clean VALIDATE) |

Import accepts CSV / XLSX / JSON with columns `senseKey, lemma, pos, definition,
cefr, polish, example, categories`; senses are upserted by `senseKey`.

## Student (bearer token)

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| GET `/api/student/me` | student | — | `{student:{id,name,level}}` |
| GET `/api/student/dashboard` | student | — | `{due:{count,nextReviewAt}, forecast:[7-day due buckets], scopeCounts:{due,assigned,learning,all}, achievements:[{id,title,description,unlocked,progress,current,target}], byActivity:[{activityType,answers,accuracy}] (last 30 days, powers the learner-facing "Your training mix" strip), assignments:[…], progress:{statuses, streaks, recentSessions}}` |
| GET `/api/student/words` | student | `?filter=due` or `?status=LEARNING…` | `{words:[{senseId,lemma,polish,status,due,nextReviewAt,streak,lapses}]}` |
| POST `/api/student/sessions` | student | `{source:"ASSIGNMENT"\|"SELF_PRACTICE", assignmentId?, activityId?, type, config, scope}` | `{session}` with sanitized `items` (no answer key); `409 NOTHING_TO_PRACTICE` when selection is empty |
| GET `/api/student/sessions/:id` | student | — | `{session}` (items, currentIndex, counters) |
| DELETE `/api/student/sessions/:id` | student | — | marks `ABANDONED`, `{ok:true}` |
| POST `/api/student/sessions/:id/events` | student | `{events:[EventSubmission]}` (1–100) | `{stored, duplicates}` — idempotent by `eventId`; **422 `FORBIDDEN_EVENT`** for `ANSWER_CORRECT`/`ANSWER_INCORRECT` |
| POST `/api/student/sessions/:id/answer` | student | `{senseId, itemId?, payload, direction?, responseTimeMs?}` | grading outcome `{correct, rating, feedback}` — the ONLY path that applies FSRS |
| POST `/api/student/sessions/:id/mirror` | student | `{state, version, activityType}` | `{ok:true, version}` — REST mirror persistence (authoritative fallback for the socket) |
| POST `/api/student/sessions/:id/complete` | student | `{score?, finalMirror?}` | `{summary}` — session → `COMPLETED`, assignment scored; includes `award` (XP/streak, see docs/GAMIFICATION.md) |
| POST `/api/student/sessions/:id/pause` | student | `{paused:boolean}` | `{session}` — appends `ACTIVITY_PAUSED`/`ACTIVITY_RESUMED` server-side (clients must not double-send) |

All student endpoints enforce object-level ownership (`assertStudentOwnership`);
touching another student's session returns `403 FORBIDDEN`.

## Activity links (public, from teacher-issued URLs)

| Method & path | Auth | Request | Response |
| --- | --- | --- | --- |
| POST `/api/activity-link/validate` | public (30/min) | `{token, consume?}` | `{ok:true, studentName, linkType, assignment?}` or `{ok:false, reason}` (user-safe reasons) |
| POST `/api/activity-link/session` | public (30/min) | `{token}` | `{studentToken}` — mints a secondary `StudentSessionToken` (master token never leaves the DB) |

Link lifecycle enforced server-side: `PERMANENT` reusable · `EXPIRING` checks
`expiresAt` · `SINGLE_USE` consumed on first session start.

## Health

| Method & path | Auth | Response |
| --- | --- | --- |
| GET `/api` | public | `{ok:true, service:"english-polish-learning-platform"}` — liveness probe |
