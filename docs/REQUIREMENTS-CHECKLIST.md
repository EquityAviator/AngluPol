# Requirements-to-Implementation Checklist (Final Acceptance)

Source of truth: *English–Polish Personalized English Learning Platform — Detailed Requirements* (50 requirements).
Status legend: ✅ implemented & verified · 🟡 implemented with documented limitation · ℹ️ explicit non-goal.

| # | Requirement | Implemented in | Verification | Status | Notes / limitation |
|---|---|---|---|---|---|
| 1 | Product Goal (complete platform, not MVP) | Whole repo; `docs/ARCHITECTURE.md` | Browser E2E: teacher manages students/vocab/activities/monitoring from one system; student enters via private link | ✅ | All 50 reqs addressed; phases were sequencing only |
| 2 | Users (teacher auth, accountless students) | `src/lib/auth/*`, `src/app/api/auth/*`, `Student` model | UI login; student token validation (`/api/student/me`) | ✅ | Roles modeled server-side (`TEACHER`/`ADMIN` reserved) |
| 3 | Platform architecture (core vs modules) | `src/lib/core/*`, `src/lib/activities/registry.ts` | tsc + registry contract; 5th-activity path documented in `docs/ACTIVITY-ARCHITECTURE.md` | ✅ | Activities never touch FSRS/vocabulary internals |
| 4 | Vocabulary database (scalable, indexed, provenance) | `prisma/schema.prisma` (Word/Sense/…), indexes on cefr/pos/polish/lemma | 15,641 senses / 15,457 words loaded; search paginated <100ms | ✅ | SQLite dev, Postgres prod path documented |
| 5 | Sense-based vocabulary | `Sense` model; learning state keyed by `senseId` | bank → 3 independent senses (fin. institution / river bank / tilt) each with own translation/CEFR/example; independent learning states | ✅ | 86 multi-sense words in seed data |
| 6 | Vocabulary data fields | `Sense`, `SenseTranslation`, `ExampleSentence`, flags, QC fields | Sense detail dialog shows translations/examples/relations/provenance/QC | ✅ | |
| 7 | Vocabulary sources & provenance | `pipeline/sources.py`, `source`/`cefrSource` columns, `sources` table | Every fact carries source name+version; exports include provenance | ✅ | FreeDict GPL/GFDL, FrequencyWords CC-BY-SA, Oxford3000 anchor |
| 8 | Vocabulary processing pipeline (13 steps, Python) | `pipeline/` (sources, taxonomy, curated, process, run_all) | `python3 pipeline/run_all.py` → 15,636 active senses, 100% examples/categories/translations, report.json + manifest.json | ✅ | Deterministic, resumable, QC-flagging |
| 9 | CEFR (A1–C2, sense level, confidence) | `Sense.cefr/cefrSource/cefrConfidence`; filters in search UI | CEFR chips filter; per-sense badge with confidence provenance | ✅ | 85% classified; rest = UNKNOWN (no invented precision) |
| 10 | Taxonomy (~1000 categories, 3 levels, M2M) | `Category` model (1160 nodes, 1005 leaves), `SenseCategory` | Taxonomy tree browser; category filtering incl. descendants | ✅ | |
| 11 | Example sentences (sense-linked, learner-safe) | `ExampleSentence` (+blanked), curated+generated origins | Fill-in-the-Blank uses sense-specific sentences; 241 curated; 71 top words upgraded | ✅ | Template-generated for long tail (documented) |
| 12 | Search (indexed, paginated, filters) | `/api/teacher/vocabulary/search` | Verified: q=bank → paginated results; CEFR/category/POS/student-derived filters | ✅ | SQLite LIKE; Postgres FTS upgrade path in docs |
| 13 | Student management (lifecycle) | students API + UI (create/edit/activate/deactivate/token mgmt) | UI verified; soft deactivation preserves history | ✅ | |
| 14 | Student private URLs (crypto tokens) | `generateSecureToken` (32B CSPRNG), SHA-256 stored, revoke/regenerate, `/#/s/<token>` | Token shown once; revocation blocks access; rate-limited | ✅ | Fragment-based (never sent to server) |
| 15 | Activity URLs (permanent/expiring/single-use) | `ActivityToken` + `/api/activity-link/*` | Server-side enforcement incl. single-use consumption | ✅ | |
| 16 | Student learning states (ASSIGNED→…→MASTERED) | `learning-state.ts`, `StudentSenseState` | Live data: 22 assigned / 14 encountered / 2 learning / 3 reviewing after mixed play; teacher overrides tested | ✅ | Deterministic MASTERED rule documented |
| 17 | FSRS (central, full state + history) | `src/lib/core/fsrs.ts` (FSRS-4.5), `ReviewLog` | API answer → stability 3.7145, due +4d, immutable review log; reviews endpoint | ✅ | |
| 18 | Cross-activity learning | `result-processor.ts` single pipeline | Flashcards(UI)+Quiz+Memory+FillBlank(API) all updated Alice's same state (LEARNING/REVIEWING counts) | ✅ | |
| 19 | Learning event system | `events.ts`, `LearningEvent`, batch endpoint, idempotency | Event stream verified: ACTIVITY_STARTED→CARD_SHOWN→ANSWER_SUBMITTED→ANSWER_CORRECT→QUESTION_COMPLETED; duplicate eventId = no-op; forbidden answer events rejected | ✅ | |
| 20 | Flashcards | `flashcards-player.tsx` + module | UI play verified: flip, reveal, 4-button grading, direction chip, progress, FSRS updated | ✅ | |
| 21 | Memory / Matching | `memory-player.tsx` + module | UI board: flips, practice-miss rule, server-validated pairs, score, events | ✅ | |
| 22 | Multiple-choice quiz | `quiz-player.tsx` + module | Server-side grading (no answer-key leak verified), distractor generation, score/progress | ✅ | |
| 23 | Fill-in-the-Blank | `fillblank-player.tsx` + module | Normalized evaluation ("  test!  " → incorrect vs "and"), correct answer reveal, hint | ✅ | |
| 24 | Activity creation (selection abstraction) | `selection.ts` + creation wizard | Set/Filters/Manual/Student-derived sources; preview + count validation | ✅ | Student context required for due/difficult |
| 25 | Custom vocabulary sets | `VocabularySet` + sets UI | 3 demo sets; add/remove members; reusable across activities | ✅ | Snapshot semantics for activities (documented) |
| 26 | Assignments | `Assignment` + assignments API/UI | 4 demo assignments; status lifecycle; due dates; cancel/reopen/extend; activity-link generation | ✅ | |
| 27 | Teacher dashboard | `dashboard-view.tsx` | KPIs, state pipeline, live sessions, events, CEFR distribution — same core data | ✅ | |
| 28 | Student profile | `student-profile-view.tsx` + profile API | States, due, difficult, sessions, assignments, distributions, performance, events | ✅ | Reviews audit tab documented as future polish |
| 29 | Teacher learning controls | states bulk API + profile UI | MARK_KNOWN/MARK_UNKNOWN/FORCE_*/RESET/REMOVE/OVERRIDE; override precedence (until next review) | ✅ | |
| 30 | Student dashboard | `dashboard-view.tsx` (student) | Assignments, due card, quick practice launchers, progress; simple learner hierarchy | ✅ | |
| 31 | Live teacher mirror (state sync, no media) | `mini-services/realtime-service`, monitor UI | "Live · realtime" pill; board state synchronized; **no camera/mic/screen code anywhere** (Permissions-Policy denies capture) | ✅ | |
| 32 | Live Memory | mirror projection `{cards, states, score}` | Teacher saw flipped/matched/failed cards + mistakes during play | ✅ | Version monotonicity enforced |
| 33 | Live Flashcards | mirror projection `{front, back, revealed, index}` | Projection renders when student plays | ✅ | |
| 34 | Live Quiz | mirror projection `{prompt, options, selected, correct, answered}` | Correct index revealed only after `answered` | ✅ | |
| 35 | Real-time infrastructure | socket.io :3003 behind Caddy (`/?XTransformPort=3003`), internal shared-secret auth | engine.io handshake via gateway; publish validated (`mirror.published` log w/ studentId); reconnect resync (`monitor:sync`) | ✅ | Authoritative state persisted in DB (`progress`+`mirrorVersion`) |
| 36 | Responsive design | student UI mobile-first; teacher usable ≥1024px | 375px student screenshot: bottom tabs, stacked cards, 44px targets | ✅ | |
| 37 | Import / Export (CSV/Excel/JSON) | `/api/teacher/export`, `/api/teacher/import` | Round-trip verified: JSON 12MB / CSV 3.8MB / XLSX 12MB exports; import validation (row-level errors) + commit | ✅ | Master vocab only; never exports student data |
| 38 | Database (relational, migrations, PG) | `prisma/schema.prisma`, `prisma/migrations/0001_init/migration.sql` | All domain concepts persisted w/ FKs + indexes | 🟡 | Prod = Postgres via one-time provider switch + baseline migration (docs/MIGRATIONS.md §3) |
| 39 | Backups (automated, restorable) | `scripts/backup.sh`, `restore.sh`, `verify-restore.sh`, `docs/BACKUPS.md` | Backup ran (SQLite snapshot + files archive); **restore drill PASSED** (integrity + row counts) | ✅ | Postgres pg_dump path in script; schedule via cron documented |
| 40 | Security baseline | middleware headers, rate limits, zod validation, scrypt, isolation | CSP/X-Frame/Permissions-Policy verified; CSRF header enforced (tested negative); rate limits on auth/token/import/export | ✅ | |
| 41 | Teacher authentication | scrypt passwords, opaque session cookies, logout, change password | Login/logout/401 verified; constant-shape errors | ✅ | 2FA explicitly out of scope |
| 42 | Privacy & data isolation | `assertStudentOwnership`, bearer-scoped queries | Assignment/session access cross-checked; 403 on foreign resources | ✅ | |
| 43 | Recommended technology (documented deviation) | `docs/ARCHITECTURE.md` ADR | Next.js route handlers instead of FastAPI (sandbox mandate) — domain core isolated for portability | 🟡 | Deviation documented with trade-offs |
| 44 | Modular activity architecture | `ActivityModule` contract | 4 modules implement identical interface; add-5th-activity guide | ✅ | |
| 45 | Future extensibility | activity registry, generic sense model, `direction` field, EVENT payload extension | New activities need no core rewrites; multi-language hooks in schema design | ✅ | |
| 46 | Implementation phases | worklog sequencing | All 10 phase-equivalents delivered (vocab→core→backend→dashboards→activities→mirror→hardening) | ✅ | |
| 47 | Testing | browser E2E (golden paths verified), `docs/TESTING.md` plan | assign→play→event→FSRS→dashboard verified live; restore drill passed | 🟡 | Automated suites specified in docs/TESTING.md (sandbox forbids test code) — documented limitation |
| 48 | Documentation | `docs/` (16 docs) + README | Architecture/DB/API/Install/Deploy/Env/Migrations/Backups/Activities/Events/FSRS/Realtime/Maintenance/Pipeline/Security/Testing | ✅ | |
| 49 | Source code ownership | complete repo | schema+migrations+pipeline+scripts+configs+docs+data artifacts all in repo; no private deps | ✅ | |
| 50 | Definition of Done & exclusions | this checklist | every subsystem above verified | ✅ | ℹ️ Audio/pronunciation intentionally absent (no audio DB/files/playback/management) per §50 |

## Known limitations (all documented)
1. **Automated test suites** — spec §47 asks for unit/integration/e2e code; the delivery environment prohibits test code. Full test plan + case tables: `docs/TESTING.md`. Core golden paths were verified live in-browser (this document, column "Verification").
2. **Backend runtime** — Next.js route handlers instead of FastAPI (environment constraint). Domain logic isolated in `src/lib/core` + `src/lib/activities`; a FastAPI port is mechanical. ADR: `docs/ARCHITECTURE.md`.
3. **Production DB** — dev runs SQLite; Postgres requires the documented one-time provider switch (`docs/MIGRATIONS.md`).
4. **CEFR coverage** — 85% of senses carry a level (heuristic LOW-confidence for non-curated words); the rest are honestly `UNKNOWN` per the "no invented precision" rule.
5. **Template-generated examples** — long-tail senses use grammatical but simple generated sentences; curated set covers the highest-frequency words.

---

## Post-delivery enhancements & fixes (maintenance log)

### Round 2 — QA + gamification + styling (this round)

**Bugs found by browser QA and fixed:**
1. **Answer pipeline stall + silent event loss (critical)** — `appendEvents`
   wrote inside `db.$transaction` via the global `db` client → SQLite write-lock
   contention made every answer take ~15s AND the swallowed errors dropped all
   `ANSWER_*` events (event log/analytics hole). Fix: transaction-scoped client
   (`tx`) passed through; non-P2002 errors now surface. Verified: answer
   latency 15.1s → 0.29s; events persist for all four activities.
2. **Dashboard accuracy double-percentage** (3330%) — client re-multiplied the
   already-percent API value; fixed.
3. **Flashcards header counters froze** — `reportProgress` was only called at
   completion; now per answer (quiz/fillblank had the same variant — fixed).
4. **Function-word data quality** — pipeline curated translations now always
   win primacy (`of → z, ze (dopełniacz)`, `to → do (kierunek), dla (cel)`,
   `see → widzieć, zobaczyć`); loader repairs existing rows idempotently
   (36 senses repaired); quiz distractor guard prevents ambiguous option sets
   ("z, ze" vs "z, ze (dopełniacz)").

**New features (spec-extending, core-owned):**
- **XP / levels / study streaks** (`src/lib/core/gamification.ts`,
  `docs/GAMIFICATION.md`): server-side awards on session completion; student
  dashboard strip; completion-screen award + level-up; teacher students table
  "Motivation" column + profile chips; per-student CSV report includes XP.
- **Per-student CSV progress report** — `GET /api/teacher/students/:id/report`.
- **Quiz keyboard shortcuts** (1–4 answer, H hint) with visible kbd badges;
  **Fill-in-the-Blank Enter-to-advance** after feedback.
- **Resume ACTIVE/PAUSED sessions** from the student dashboard history.
- **Public landing stats** — `GET /api/teacher/public-stats` (aggregate counts
  only, rate-limited 30/min).

**Styling details:**
- Home: animated gradient-mesh hero, floating flashcard visual, count-up stat
  band, staggered section reveals, per-feature tinted icon chips.
- Shared `StatCard` (hover lift + top accent + icon chip) and `EmptyState`
  (icon slot, soft background) upgraded platform-wide.
- Teacher login card polish; activity players show keyboard hints.
- All animations respect `prefers-reduced-motion`.

### Round 9 — live-mirror E2E proof + achievements + accuracy strip

**QA verification (no open bugs):**
- Two-browser-context live-monitor E2E **through the Caddy gateway** (pending
  since round 7): teacher tab watched a student tab practice flashcards in
  real time — mirror version incremented, "Live · realtime" badge, full event
  chain (activity started → card shown → answer submitted → answer correct →
  question completed → card shown). Polling fallback remains by design on
  direct :3000 access.
- All 9 teacher views + student dashboard + flashcards practice re-swept at
  1280px and 375px, light + dark; zero page errors; tsc 0 / eslint 0.

**QA-driven fix:**
- **Student session recovery** — entering a mangled/stale deep link
  (e.g. `#/s/dashboard`) used to overwrite AND clear the still-valid
  sessionStorage token → dead-end error card. `enter()` now keeps a recovery
  anchor: if the URL token fails but the previously validated token in this
  tab still authenticates, the app silently restores that session and
  navigates back to the private URL. Verified live (garbage token → recovered
  to Alice's dashboard).

**New features:**
- **Student achievements** (8 milestone badges; `docs/GAMIFICATION.md`):
  pure core function over server-aggregated stats; served on the student
  dashboard API; grid UI with unlocked/locked tiles, progress bars and a
  "closest badge" hint.
- **Per-activity accuracy strip** under the teacher heatmap:
  `GET /api/teacher/heatmap` now also returns `byActivity`
  (`{activityType, answers, accuracy}` for the same window); UI shows one
  tile per activity with a color-coded accuracy bar (≥85 emerald / ≥60 amber /
  <60 rose).

**Styling details:**
- Student level medallion upgraded to a **conic-gradient XP ring** (exact
  level progress visible at a glance; dark-mode track via `--xp-ring-track`).
- Badge tiles: unlocked = emerald gradient + hover shine sweep + pop-in;
  locked = dashed + grayscale icon + amber progress bar; staggered entrance.
- Defined the previously-referenced-but-missing `elp-pop` keyframes (reduced-
  motion aware); new dark remaps (`bg-slate-200`, `bg-slate-50/70`,
  `text-emerald-200`) documented in `docs/THEMING.md`.

### Round 10 — teacher achievement visibility + leaderboard + system theme

**QA verification (no open bugs beyond the mobile fix below):**
- Full browser sweep: home → teacher login → dashboard → all 9 teacher views →
  student link → dashboard → My words; light + dark; tsc 0 / eslint 0; dev.log
  clean.

**QA-driven fix:**
- **Mobile horizontal overflow (375px) on the teacher dashboard** — the
  live-sessions/recent-events grid items (shadcn Cards) had `min-width:auto`,
  so the truncate-rows' intrinsic min-content (≈389px) widened the grid track
  → page scrollWidth 455 at 375px. Fix: `[&>*]:min-w-0` on the grid. Swept
  all 9 teacher routes + student profile + student views at 375px afterwards:
  all clean.

**New features:**
- **Teacher achievement visibility** — shared loader
  (`src/lib/achievement-stats.ts`) computes the exact same badge stats the
  student dashboard uses: students table Motivation column gains an
  `unlocked/total` medal chip; student profile gains a header chip + an
  "Achievements" card (compact tiles, progress bars) on the Overview tab;
  profile API returns the full `achievements` view list.
- **Teacher-only class leaderboard** — `GET /api/teacher/leaderboard`
  (+ dashboard card): ranks active students by graded answers over the
  window with accuracy bars, XP, streak flame chips, completed sessions;
  rank 1–3 medal styling + crown for #1; rows link to profiles. Students
  never see rankings (privacy-gated by design, documented).
- **System theme option** — `enableSystem` on the ThemeProvider; the toggle
  now cycles light → dark → system (Sun/Moon/Monitor icons) with an emerald
  dot marking "following system". Verified with media emulation
  (`set media dark` → system state renders dark).

**Styling details:**
- Leaderboard medal chips (gold/silver/bronze gradients), amber #1 activity
  bar, crown icon, studied-today flame chips, staggered row entrances.
- Profile badge mini-tiles share one icon catalog with the student card
  (`src/components/shared/badge-icons.ts`) — identical artwork both sides.
- Theme toggle hover scale + distinct icon per state.

### Round 11 — weekly digest + student training mix + needs-attention feed

**Status assessment / QA:**
- Discovered and verified an **unlogged partial round** (commit `028ad55`):
  weekly digest CSV API + teacher "Digest CSV" button, student "Your training
  mix" accuracy strip, per-view `document.title` hook
  (`src/lib/use-document-title.ts`), `LIVE_WINDOW_MS` UI constant extracted to
  `src/lib/ui-config.ts`, SVG favicon + richer root metadata. All of it
  verified working (digest curl-checked incl. BOM + class totals row; training
  mix rendered on Alice's dashboard; tab titles update per view) — this entry
  documents that work plus the round-11 additions below.
- Full QA sweep re-run: services healthy (:3000/:3003/:81), home → teacher
  login → dashboard → student dashboard → practice dialog → flashcards loop
  (flip → grade → summary with XP/streak) → exit; 375px sweep clean;
  light + dark screenshots; tsc 0 errors in src/, eslint 0.

**New features:**
- **Weekly teacher digest CSV** — `GET /api/teacher/digest?days=7|14|30`:
  one row per student (answers, accuracy, sessions completed, XP, streak,
  studied-today, full learning-state pipeline, due-now + due-next-7-days,
  badges unlocked/total, strongest activity at ≥3-answer sample) plus an
  `ALL STUDENTS` totals row; UTF-8 BOM keeps Polish names safe in Excel.
  Dashboard button opens a **window dropdown** (weekly / biweekly / monthly).
- **"Needs attention" coaching feed** — `GET /api/teacher/attention`
  (+ dashboard card directly under the KPIs): per-student signals —
  `STRUGGLING` (<60% accuracy over ≥5 graded answers, high), `GONE_QUIET`
  (active but no graded answers in the window, high), `STREAK_AT_RISK`
  (has a streak but hasn't studied today, medium), `DUE_BACKLOG` (≥15 due
  now, medium); severity-sorted rows with per-signal chips, tooltips and
  click-through to the profile; gradient "All clear" empty state. Complements
  the leaderboard (who's on top) by answering "who needs me today?".

**Styling details:**
- Attention rows: severity-coded left edge (rose=high / amber=medium),
  per-kind tinted chips with icons, hover lift + underline, staggered
  `elp-rise` entrance, count pill in the header.
- KPI stat cards now enter with a staggered `elp-rise` cascade (reduced-motion
  users get the plain row).
- Digest dropdown: labeled menu group with calendar icon, per-window
  "weekly/biweekly/monthly" hints, emerald outline trigger consistent with the
  leaderboard card.

### Round 12 — tunable coaching thresholds + session management + nudge action

**Status assessment / QA:**
- All services healthy (:3000 next-server, :3003 realtime, :81 Caddy gateway);
  tsc 0 errors in src/, eslint 0; browser sweep: home → teacher login →
  dashboard (KPIs / needs-attention / heatmap / accuracy strip / pipeline /
  live sessions) → student dashboards → practice dialog (scope counts intact)
  → flashcards loop (flip → grade → counters) — no regressions.
- QA observation turned into this round's feature work: the live-sessions list
  accumulates stale idle sessions (20 at QA time) with no teacher-side way to
  close them.

**New features:**
- **Per-teacher coaching thresholds** — new `TeacherSettings` table (JSON-in-
  String, Postgres-portable) + `GET/PUT /api/teacher/settings/attention`
  (zod-validated, clamped 30–90 % / 3–20 answers / 5–100 words); the
  attention feed reads through `getAttentionConfig()` so tuned values always
  match the computed signals; response now carries the `thresholds` used.
  Settings view gains a "Coaching signals" card: three sliders sharing ranges
  with the server, live value pills (emerald when dirty), a preview strip
  that applies the draft to the live feed ("1 student is flagged: Bartek
  Nowak"), Save / Reset-to-defaults, `custom` chip when values differ from
  defaults.
- **Teacher session close** — `POST /api/teacher/sessions/:id/close` marks an
  ACTIVE/PAUSED session ABANDONED (events preserved; 404 unknown, 409 already
  closed); live-sessions rows get a hover-revealed × button with a confirm
  dialog ("nothing is deleted, but the student can't resume this run"),
  success toast and automatic dashboard refresh.
- **Nudge quick action** — every "Needs attention" row carries a hover-visible
  send button: confirm dialog explains the old link stops working, then mints
  a fresh private URL and copies it to the clipboard ("Fresh link copied for
  Bartek — paste it into a message"), with a graceful fallback toast when the
  clipboard is blocked.

**Styling details:**
- Slider rows: emerald thumbs via `[&_[role=slider]]` arbitrary variants,
  `focus-within` card accent, min/max micro-labels, pill suffix spacing.
- Hover-revealed icon buttons (close = rose tint, nudge = emerald tint) with
  focus-visible fallbacks for keyboard users.
- `custom` amber chip, gradient preview strip with gauge icon, staggered
  `elp-rise`/`elp-pop` entrances retained; dark + light verified by
  screenshot; 375px sweep clean (settings + dashboard scrollWidth = 375).

**Verification:** PUT invalid → 422 with per-field issue; unauth → 401;
close flow 200 → 409 on repeat → 404 unknown (curl); browser-verified save →
attention feed thresholds change, reset restores 60/5/15; close removes the
row and refreshes the dashboard; nudge dialog cancel + generate paths both
exercised; Bartek's demo link regenerated and `data/processed/demo-links.json`
updated.

### Round 13 — weekend grace + hover activity preview + profile coaching banner

**Status assessment / QA:**
- All services healthy; tsc 0 in src/, eslint 0. Browser regression sweep
  (home → teacher dashboard → student dashboards → practice loop) clean.
- **QA-driven bug found & fixed:** attention-row click navigated to
  `/t/students/<id>` → outer router 404. A latent bug from round 11 that
  survived because rounds 12's QA exercised the nudge button but not the
  row click itself. Fixed to `/teacher/students/<id>` (matches every other
  card); row click now lands on the profile (verified in browser).

**New features:**
- **Weekend grace for STREAK_AT_RISK** — the signal never fires on Sat/Sun
  (UTC); the streak counter itself is untouched. Card description documents
  it ("Streak nudges pause on weekends").
- **Hover activity preview** — hovering an attention row opens a popover:
  "Last seen" line (from new `lastAccessAt` field on each row) + the last 4
  graded answers (lemma, activity chip, ✓right/✗miss, relative time), lazy
  per-student fetch via the existing events API with a client cache, loading
  skeleton, empty + error states, and a jump link to the full profile.
  **Fix during verification:** initial filter (`correct != null`) triple-
  counted each answer (SUBMITTED/…CORRECT/…COMPLETED all carry the flag) —
  now filters to `ANSWER_CORRECT`/`ANSWER_INCORRECT` (exactly one per answer).
- **Profile coaching banner** — `/api/teacher/attention?studentId=` filter +
  new `ProfileCoachingSignals` banner at the top of the profile Overview tab:
  severity-coded left edge, amber alert tile, "Live from the dashboard feed ·
  last opened their link 3m ago", the same chips as the dashboard (one shared
  `attention-signal.tsx` module now renders chips for both surfaces).

**Styling details:**
- Popover: `w-80` frosted surface (light `bg-white/95` / dark `#182420/95` +
  backdrop-blur), skeleton pulse rows, mini event icons matching the
  dashboard event feed, emerald jump-link hover underline.
- Banner: gradient-free severity system (rose/amber edge + amber tile),
  `elp-rise` entrance, `role=status` for SRs.
- Signal chips/KIND_META extracted to `src/views/teacher/attention-signal.tsx`
  (single artwork source for dashboard + profile).

**Verification:** curl — weekend dow observed (Saturday, no streak signal),
`lastAccessAt` present, `?studentId=` filter returns exactly one row,
thresholds restored to 60/5/15 after testing; browser — hover preview in
light + dark (empty state on Bartek pre-practice, populated + deduped after a
real practice run through the student UI), profile banner renders on a
flagged student and stays absent on clean ones, row-click 404 regression
fixed, 375px sweep (dashboard/settings/students/monitor = 375), tsc 0,
eslint 0.

### Round 14 — profile activity timeline + due-backlog composition + weekly digest card

**Status assessment / QA:**
- All services healthy (:3000/:3003/:81); tsc 0 in src/, eslint 0. Browser
  sweep via gateway: home → teacher login → dashboard (KPIs/heatmap/attention)
  → student dashboards → profile tabs → practice-adjacent views — clean.
- **QA-driven bug found & fixed:** session/assignment scores rendered as
  `Math.round(score * 100)` although the DB stores 0–100 percentages →
  completed rows displayed "10000%" (profile Sessions tab, Assignments view).
  A latent bug since those tables shipped; every other score renderer was
  correct. Fixed both + added regression-safe `scoreToneClass`.

**New features:**
- **Profile Activity timeline tab** — chronological event stream per student:
  vertical rail with per-event glyphs (✓/✗ answers, matches, card shown,
  session started/paused/finished), day grouping (Today/Yesterday/date) with
  day chips + per-day counts, lemma — polish pairs, response times (⏱),
  activity chips, time-of-day column. Scope filter (Answers only / Full
  activity — full mode also shows lifecycle moments, ANSWER_SUBMITTED
  excluded to avoid duplicate answer rows) + activity-type filter + live
  accuracy summary pill of the events in view. Backed by keyset pagination
  (`before` cursor + "Load earlier activity"), `max-h` scroll region.
  Events API extended: `activityType` filter, `before`/`nextCursor`, `polish`
  (primary translation); fully backward compatible (additive fields).
- **Due-backlog composition** — attention rows with DUE_BACKLOG now carry
  `dueComposition` (top-3 CEFR buckets of the student's due words); the
  dashboard hover preview renders "Backlog by level" chips (emerald A/amber
  B/violet C) under the recent answers, answering "what kind of work is
  piling up?".
- **Weekly digest card (Data view)** — the round-11 digest CSV gains a live
  workflow: window pills (7/14/30 d), JSON preview endpoint (`format=json`),
  in-card per-student table with tone-coded accuracy + emerald class-totals
  footer, **"Copy text summary"** composing a paste-ready email/LMS digest
  (clipboard-blocked fallback toast), and CSV download. Card carries its own
  privacy note (student names + aggregates, teacher-only) and sits outside
  the "master vocabulary only" export section deliberately.

**Styling details:**
- Shared `scoreToneClass` (emerald ≥75 / amber ≥50 / rose below, explicit
  dark: pairs) adopted by the Sessions tab, Assignments table and digest
  card — one accuracy palette across the app.
- Timeline rail + glyph system, day chips + gradient separators, scope
  pills, CEFR composition chips, digest pills/table/footer (see THEMING.md
  round-14 inventory for the full dark-mode map).

**Verification:** curl — digest JSON + CSV regression (BOM, columns, totals
row intact, 3/2-day clamp), events API (`activityType`, `before`/`nextCursor`
page 2 strictly older, invalid cursor ignored), attention `dueComposition`
 exercised via temporarily lowered threshold + temporarily-due states (SQL
snapshot → verify → restore; thresholds back to 60/5/15, feed all-clear
afterwards); browser — timeline tab in light + dark (answers/full scope,
response times, day grouping), sessions score cell "100%" (was 10000%),
assignments score "100%", hover popover shows "Backlog by level B1 ×5",
digest preview + summary text verified via clipboard stub (headless
clipboard-blocked fallback toast also exercised), 375px sweep (dashboard/
students/data/settings/monitor/profile + Activity tab = 375 exactly), tsc 0,
eslint 0, dev.log clean.
