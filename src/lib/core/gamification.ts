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
