// ============================================================================
// Gamification Service — CORE PLATFORM OWNED motivation layer
// ----------------------------------------------------------------------------
// XP + study streaks, computed ONLY from COMPLETED sessions (server-side —
// the client can never award itself points). Pure functions + one DB updater.
//
// XP rules (documented contract, kept simple & predictable):
//   base 10 XP per completed session
//   + 2 XP per correct answer, capped at 40 bonus → max 50 XP / session
//   (MEMORY practice-only misses count as neither correct nor incorrect)
//
// Streak rules:
//   completing ≥1 session on a UTC calendar day qualifies that day
//   yesterday qualified → streak +1 ; today already counted → unchanged
//   otherwise (gap or first ever) → streak = 1
//
// Levels (cosmetic titles, no gating):
//   level n starts at (n-1)*150 XP ; titles cycle every level
// ============================================================================

export const XP_BASE = 10;
export const XP_PER_CORRECT = 2;
export const XP_BONUS_CAP = 40;
export const XP_PER_LEVEL = 150;

const LEVEL_TITLES = [
  "Beginner",
  "Explorer",
  "Achiever",
  "Word Hunter",
  "Grammar Scout",
  "Polyglot in Training",
  "Vocabulary Master",
] as const;

export function xpForSession(correctCount: number): number {
  const bonus = Math.min(XP_BONUS_CAP, Math.max(0, correctCount) * XP_PER_CORRECT);
  return XP_BASE + bonus;
}

/** UTC calendar day ("YYYY-MM-DD") for a timestamp. */
export function utcDay(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function yesterdayDay(d: Date = new Date()): string {
  return utcDay(new Date(d.getTime() - 24 * 3600_000));
}

/**
 * New streak value given the previous streak state and a completion "today".
 * Pure — no DB access (trivially unit-testable).
 */
export function nextStreak(
  prevStreakDays: number,
  prevLastDay: string | null,
  today: string = utcDay(),
): { streakDays: number; lastDay: string; streakIncreased: boolean } {
  if (prevLastDay === today) {
    return { streakDays: Math.max(1, prevStreakDays), lastDay: today, streakIncreased: false };
  }
  if (prevLastDay === yesterdayDay()) {
    return { streakDays: prevStreakDays + 1, lastDay: today, streakIncreased: true };
  }
  return { streakDays: 1, lastDay: today, streakIncreased: prevStreakDays > 0 };
}

export function levelFromXp(xp: number): number {
  return Math.floor(Math.max(0, xp) / XP_PER_LEVEL) + 1;
}

export function levelTitle(level: number): string {
  return LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.max(0, level - 1))];
}

export interface GamificationView {
  xp: number;
  level: number;
  levelTitle: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
  streakDays: number;
  studiedToday: boolean;
}

export function gamificationView(xp: number, streakDays: number, streakLastDay: string | null, now: Date = new Date()): GamificationView {
  const level = levelFromXp(xp);
  return {
    xp,
    level,
    levelTitle: levelTitle(level),
    xpIntoLevel: xp % XP_PER_LEVEL,
    xpForNextLevel: XP_PER_LEVEL,
    streakDays,
    studiedToday: streakLastDay === utcDay(now),
  };
}

/** Result of a session completion award (what the complete endpoint returns). */
export interface SessionAward {
  xpEarned: number;
  xpTotal: number;
  level: number;
  levelTitle: string;
  levelUp: boolean;
  streakDays: number;
  streakIncreased: boolean;
}

// ============================================================================
// Achievements — milestone badges computed from already-aggregated student
// stats (no new event scans on the client; the server owns the truth).
// Pure & deterministic: same stats → same badge states.
// ============================================================================

export interface AchievementStats {
  xp: number;
  streakDays: number;
  /** sessions with status COMPLETED */
  sessionsCompleted: number;
  /** ANSWER_CORRECT events all-time */
  correctAnswers: number;
  /** ANSWER_CORRECT + ANSWER_INCORRECT events all-time (graded answers) */
  gradedAnswers: number;
  /** senses whose state is ENCOUNTERED or beyond (met at least once) */
  wordsMet: number;
  /** senses currently MASTERED */
  masteredWords: number;
  /** best session score (%) among COMPLETED sessions with ≥ perfectRoundMin graded answers */
  bestScorePct: number | null;
  gradedAnswersOfBestSession: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  /** current/target for the progress bar; null target = boolean milestone */
  current: (s: AchievementStats) => number;
  target: (s: AchievementStats) => number;
}

export const PERFECT_ROUND_MIN_ANSWERS = 6;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first-session", title: "First Steps", description: "Complete your first practice session", current: (s) => s.sessionsCompleted, target: () => 1 },
  { id: "perfect-round", title: "Perfect Round", description: `Score 100% in a session of ${PERFECT_ROUND_MIN_ANSWERS}+ answers`, current: (s) => (s.bestScorePct != null && s.gradedAnswersOfBestSession >= PERFECT_ROUND_MIN_ANSWERS ? s.bestScorePct : 0), target: () => 100 },
  { id: "streak-3", title: "On a Roll", description: "Study 3 days in a row", current: (s) => s.streakDays, target: () => 3 },
  { id: "streak-7", title: "Week Warrior", description: "Study 7 days in a row", current: (s) => s.streakDays, target: () => 7 },
  { id: "correct-100", title: "Century Club", description: "Answer 100 questions correctly", current: (s) => s.correctAnswers, target: () => 100 },
  { id: "sharpshooter", title: "Sharpshooter", description: "Keep 85%+ accuracy over 50+ answers", current: (s) => (s.gradedAnswers >= 50 ? Math.round((s.correctAnswers / s.gradedAnswers) * 100) : 0), target: () => 85 },
  { id: "collector-50", title: "Word Collector", description: "Meet 50 different word meanings", current: (s) => s.wordsMet, target: () => 50 },
  { id: "mastered-1", title: "Word Master", description: "Master your first word with FSRS", current: (s) => s.masteredWords, target: () => 1 },
];

export interface AchievementView {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  /** 0–100; 100 ⇔ unlocked */
  progress: number;
  current: number;
  target: number;
}

export function computeAchievements(s: AchievementStats): AchievementView[] {
  return ACHIEVEMENTS.map((a) => {
    const cur = Math.max(0, Math.floor(a.current(s)));
    const tgt = Math.max(1, Math.floor(a.target(s)));
    const progress = Math.max(0, Math.min(100, Math.round((cur / tgt) * 100)));
    return {
      id: a.id,
      title: a.title,
      description: a.description,
      unlocked: progress >= 100,
      progress,
      current: cur,
      target: tgt,
    };
  });
}
