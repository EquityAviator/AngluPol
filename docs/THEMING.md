# Theming — light & dark mode

Added post-delivery (round 3). Light remains the default; nothing changes for
existing users until they opt in.

## How it works

- **next-themes** (`ThemeProvider` in `src/app/layout.tsx`), class strategy:
  `<html class="dark">`, `defaultTheme="light"`, system preference off
  (`enableSystem={false}`) for deterministic screenshots/support.
- Persisted per browser in localStorage (`theme`).
- Toggle component: `src/components/shared/theme-toggle.tsx` (sun/moon),
  mounted in three chrome surfaces:
  - public home header (`home-view.tsx`)
  - teacher shell topbar (`teacher-shell.tsx`)
  - student shell topbar (`student-shell.tsx`)

## Dark palette

- shadcn tokens (`.dark` block in `src/app/globals.css`): emerald-tinted dark
  neutral surface scale (background `oklch(0.178 0.012 165)`, card
  `oklch(0.213 0.014 165)`), 12–16% white borders, emerald ring.
- The views use light-mode utility classes directly (`bg-white`,
  `text-slate-900`, emerald/amber/rose tints). Instead of rewriting every
  view, a **utility remap layer** in `globals.css` translates the common
  primitives under `.dark` (surfaces, slate text scale, borders, gradient
  stops, tint families for emerald/amber/rose/violet/teal/sky/orange, hero
  mesh). The layer is plain (unlayered) CSS, so it wins over Tailwind's
  layered utilities at equal specificity.
- Page-wash gradients use explicit `dark:from-[#111815] dark:to-[#13261e]/40`
  utilities on their wrappers (Tailwind gradient variables proved
  processor-sensitive for a bare `--tw-gradient-from` override in one case).

## Rules for new views

1. Prefer token classes (`bg-card`, `text-muted-foreground`, `border-border`).
2. Hardcoded light utilities are fine — check the remap layer covers the
   pattern; if you introduce a NEW tint family or surface class, add its
   `.dark` remap in the same PR.
3. Respect `prefers-reduced-motion` for any animation (existing keyframes do).

## Remap inventory (round 11 additions)

- Attention signal chips / severity edges / "All clear" gradient state all use
  explicit `dark:` utilities on the element (rose/amber pairs for high/medium
  severity, emerald for the healthy state) — no new global remaps needed.
- KPI stagger uses nth-child `animation-delay` arbitrary variants on the grid
  (`[&>*:nth-child(2)]:[animation-delay:55ms]` …); both `elp-rise` and
  `elp-pop` already collapse under `prefers-reduced-motion`.
- Digest window dropdown is stock shadcn `DropdownMenu` theming (no custom
  classes); the trigger reuses the leaderboard's emerald outline style with
  explicit `dark:` borders.
- Root `metadata` in `layout.tsx` now carries a title template
  (`%s · AngluPol`) + description/keywords; per-view tab titles are set
  client-side via `useDocumentTitle` (the SPA mounts at `/` only, so the App
  Router metadata API can't see hash-route views).
- New `src/app/icon.svg` favicon (emerald gradient tile + "A" mark) — picked
  up by Next.js automatically.

## Remap inventory (round 12 additions)

- Settings "Coaching signals" sliders: emerald thumb/border via arbitrary
  variant `[&_[role=slider]]:…`; threshold rows are `bg-slate-50/60` cards with
  `focus-within:` accent — both have generic dark remaps already, plus
  explicit `dark:` variants on the preview strip (emerald gradient) and the
  `custom` amber chip.
- Live-sessions close button + attention nudge button are hover-revealed icon
  buttons (`opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100`)
  with explicit `dark:hover:` tints (rose/emerald) — no new remaps needed.
- Value pills: dirty state uses solid `bg-emerald-600 text-white`; clean state
  uses remapped `bg-slate-100`/`dark:bg-white/10`.
- Database note: `TeacherSettings.attentionConfig` stores thresholds as
  JSON-in-String (schema design rule); defaults live in
  `src/lib/attention-config.ts`.

## Remap inventory (round 10 additions)

- Theme toggle is now a three-state cycle (light → dark → system). In the
  system state a small emerald dot marks that the OS preference is being
  followed; `enableSystem` is on in `layout.tsx`.
- Leaderboard rank medals use explicit `dark:` gradient/border utilities on
  the element (no new remaps needed).
- Grid-trap note: any new `grid` whose items contain truncate-rows needs
  `[&>*]:min-w-0` on the grid (or `min-w-0` on items) — otherwise intrinsic
  min-content widens the track on mobile (fixed on the teacher dashboard
  live-sessions/recent-events grid, 375px QA).

## Remap inventory (round 9 additions)

- `bg-slate-200`, `bg-slate-50/70`, `text-emerald-200` — achievement tiles.
- `--xp-ring-track` CSS var — conic-gradient track of the student level ring
  (`:root` light, `.dark` override; consumed inline in `dashboard-view.tsx`).
- `elp-pop` keyframes — pop-in used by flashcard answers + badge tiles
  (referenced by views before it was defined; now defined and
  reduced-motion aware).
- Unlocked badge gradients use explicit `dark:from-/via-/to-` utilities on
  the element (small surfaces; the generic gradient-stop remaps stay
  untouched).

## Remap inventory (round 13 additions)

- Hover activity preview (HoverCard): light uses `bg-white/95`, dark an
  explicit `dark:bg-[#182420]/95` + `backdrop-blur` (frosted glass); skeleton
  rows use remapped `bg-slate-100`/`dark:bg-white/10`.
- Profile coaching banner reuses the shared severity system
  (`attention-signal.tsx`): rose/amber border-l edges + amber tile all carry
  explicit dark: variants there — no new generic remaps needed.
- Event mini-icons: same emerald/rose/muted semantics as the dashboard event
  feed (shared `eventGlyph` helper).

## Remap inventory (round 14 additions)

- Activity timeline (profile tab): vertical rail uses `border-slate-100`
  /`dark:border-white/10`; rail dots are `bg-background` with a
  `ring-slate-100 dark:ring-white/10` halo; day chips reuse the remapped
  `bg-slate-100 dark:bg-white/10` pill pattern; day separators end in a
  gradient rule `from-slate-200 dark:from-white/10` (generic remap covers
  both). Scope pills + activity filter reuse the digest-card pill style
  (emerald-600 active segment, remapped hover states).
- Event glyph tints extend the shared emerald/rose/muted semantics with
  sky (started/resumed), amber (paused) and violet (finished) — all carried
  as explicit `dark:` pairs on the element (small surfaces, no new generic
  remaps), per the "new tint family → explicit dark:" rule.
- Due-backlog composition chips (hover preview): CEFR-tinted pairs
  (emerald A1/A2, amber B1/B2, violet C1/C2) each with explicit dark:
  variants; slate fallback for senses without a CEFR level. Section divider
  uses `border-slate-200 dark:border-white/10`.
- Weekly digest card: window pills as above; preview table header row is
  `bg-slate-50/80 dark:bg-white/5`; totals footer row is
  `bg-emerald-50/60 dark:bg-emerald-950/30` with a `border-t-2` accent.
  Accuracy cells now share `scoreToneClass` (ui-bits) — emerald/amber/rose
  with explicit dark: pairs, the same scale as the heatmap legend and
  training-mix strips; the Sessions tab and Assignments table adopted it too.
