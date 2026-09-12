// ============================================================================
// Shared client-side DTOs (mirror API responses)
// ============================================================================

export type ActivityTypeValue = "FLASHCARDS" | "MEMORY" | "QUIZ" | "FILL_BLANK";
export type DirectionValue = "EN_PL" | "PL_EN";
export type LearningStatusValue = "ASSIGNED" | "ENCOUNTERED" | "LEARNING" | "REVIEWING" | "MASTERED" | "RETIRED";

export const ACTIVITY_LABELS: Record<ActivityTypeValue, string> = {
  FLASHCARDS: "Flashcards",
  MEMORY: "Memory",
  QUIZ: "Quiz",
  FILL_BLANK: "Fill-in-the-Blank",
};

export const STATUS_LABELS: Record<string, string> = {
  ASSIGNED: "Assigned",
  ENCOUNTERED: "Encountered",
  LEARNING: "Learning",
  REVIEWING: "Reviewing",
  MASTERED: "Mastered",
  RETIRED: "Retired",
};

export const STATUS_COLORS: Record<string, string> = {
  ASSIGNED: "bg-slate-100 text-slate-700 border-slate-200",
  ENCOUNTERED: "bg-amber-50 text-amber-700 border-amber-200",
  LEARNING: "bg-sky-50 text-sky-700 border-sky-200",
  REVIEWING: "bg-violet-50 text-violet-700 border-violet-200",
  MASTERED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  RETIRED: "bg-gray-100 text-gray-500 border-gray-200",
};

export const CEFR_COLORS: Record<string, string> = {
  A1: "bg-emerald-100 text-emerald-800",
  A2: "bg-teal-100 text-teal-800",
  B1: "bg-amber-100 text-amber-800",
  B2: "bg-orange-100 text-orange-800",
  C1: "bg-rose-100 text-rose-800",
  C2: "bg-red-100 text-red-800",
  UNKNOWN: "bg-slate-100 text-slate-600",
};

// ---- Auth ----
export interface TeacherInfo { id: string; email: string; name: string; role: string }

// ---- Students ----
export interface StudentRow {
  id: string; name: string; notes: string | null; level: string | null;
  active: boolean; tokenHint: string; tokenCreatedAt: string; tokenRevokedAt: string | null;
  deactivatedAt: string | null; lastAccessAt: string | null; createdAt: string;
  xp: number; streakDays: number; streakLastDay: string | null;
  counts: { assigned: number; encountered: number; learning: number; reviewing: number; mastered: number };
  dueCount: number;
  activeSession: { type: ActivityTypeValue; startedAt: string } | null;
  badges: { unlocked: number; total: number };
}

export interface AchievementView {
  id: string; title: string; description: string;
  unlocked: boolean; progress: number; current: number; target: number;
}

// ---- Vocabulary ----
export interface SenseRow {
  id: string; senseKey: string; lemma: string; display: string; pos: string;
  definition: string; cefr: string; cefrConfidence?: string;
  freqRank: number | null; freqBand: string | null;
  isProperNoun?: boolean; isTechnical?: boolean; qcStatus?: string;
  polish: string; polishAll: string[];
  categories: { id: string; name: string; namePl: string; level: number; isPrimary?: boolean }[];
  studentState?: { status: string; due: boolean; nextReviewAt: string | null; stability: number | null } | null;
}

export interface TaxonomyNode {
  id: string; slug: string; nameEn: string; namePl: string;
  level: number; parentId: string | null; senseCount: number | null;
}

// ---- Learning states ----
export interface LearningStateRow {
  senseId: string; status: string; fsrsState: string;
  difficulty: number | null; stability: number | null; retrievability: number | null;
  lastReviewAt: string | null; nextReviewAt: string | null;
  lapses: number; reps: number; reviewCount: number; correctCount: number; incorrectCount: number;
  streak: number; firstLearnedAt: string | null; assignedAt: string | null;
  manualOverride: boolean; lastModifiedBy: string; overrideNote: string | null; due: boolean;
  sense?: { id: string; lemma: string; display: string; pos: string; cefr: string; definition: string; polish: string };
}

// ---- Activities ----
export interface ActivityModuleInfo {
  type: ActivityTypeValue; displayName: string; description: string;
  usesDirection: boolean; minSenses: number;
}
export interface ActivityRow {
  id: string; type: ActivityTypeValue; title: string;
  config: Record<string, unknown>; senseCount: number; teacherName: string;
  createdAt: string; assignmentCount: number; sessionCount: number;
}

export interface AssignmentRow {
  id: string;
  student: { id: string; name: string };
  activity: { id: string; title: string; type: ActivityTypeValue };
  status: string; dueAt: string | null; createdAt: string; startedAt: string | null;
  completedAt: string | null; score: number | null; sessionCount?: number;
}

// ---- Student-facing ----
export interface GamificationView {
  xp: number;
  level: number;
  levelTitle: string;
  xpIntoLevel: number;
  xpForNextLevel: number;
  streakDays: number;
  studiedToday: boolean;
}

export interface SessionAward {
  xpEarned: number;
  xpTotal: number;
  level: number;
  levelTitle: string;
  levelUp: boolean;
  streakDays: number;
  streakIncreased: boolean;
}

export interface StudentDashboard {
  student: { id: string; name: string };
  gamification: GamificationView;
  assignments: { id: string; title: string; type: ActivityTypeValue; status: string; dueAt: string | null; activityId: string }[];
  dueCount: number; nextDueAt: string | null;
  forecast: { date: string; count: number }[];
  scopeCounts: { due: number; assigned: number; learning: number; all: number };
  achievements: { id: string; title: string; description: string; unlocked: boolean; progress: number; current: number; target: number }[];
  byActivity: ClassHeatmapActivity[];
  progress: { assigned: number; encountered: number; learning: number; reviewing: number; mastered: number; totalActive: number; masteredPct: number };
  recentSessions: { id: string; type: ActivityTypeValue; status: string; startedAt: string; score: number | null }[];
}

export interface StudentMe {
  student: { id: string; name: string };
  dueCount: number; activeAssignments: number;
  progress: { learning: number; reviewing: number; mastered: number; totalActive: number };
}

// ---- Activity items (sanitized, server-built) ----
export interface FlashcardItem {
  itemId: string; senseId: string; direction: DirectionValue;
  front: string; frontHint: string | null; back: string; backExtra: string | null;
}
export interface MemoryCard { cardId: string; senseId: string; side: "EN" | "PL"; text: string }
export interface MemoryBoard { cards: MemoryCard[]; pairCount: number }
export interface QuizQuestion {
  itemId: string; senseId: string; direction: DirectionValue;
  prompt: string; promptHint: string | null;
  options: { optionId: string; text: string }[];
}
export interface FillBlankItem { itemId: string; senseId: string; direction: "EN_PL"; sentence: string; hint: string | null }

export interface AnswerResult {
  correct: boolean; rating: number;
  feedback: { correctAnswer: string | null; chosenText: string | null; senseId: string; correctOptionId?: string | null };
  learningState: { senseId: string; statusBefore: string; statusAfter: string; dueAt: string; stability: number | null; intervalDays: number | null };
  sessionProgress: { currentIndex: number; correctCount: number; incorrectCount: number; finished: boolean };
}

// ---- Monitor / mirror ----
export interface MonitorSessionRow {
  id: string;
  student: { id: string; name: string; active: boolean };
  type: ActivityTypeValue; status: string; title: string; startedAt: string;
  currentIndex: number; correctCount: number; incorrectCount: number;
  mirrorVersion: number; hasMirror: boolean; lastUpdate: string;
}

// ---- Teacher dashboard overview ----
export interface TeacherDashboardResponse {
  students: { total: number; activeLastWeek: number };
  learningStates: { assigned: number; encountered: number; learning: number; reviewing: number; mastered: number };
  dueToday: number;
  assignments: Record<string, number>;
  activity: { answers24h: number; accuracy24h: number | null };
  vocabulary: { activeSenses: number; words: number; totalSessions: number };
  activeSessions: {
    id: string; studentId: string; studentName: string; type: ActivityTypeValue;
    status: string; startedAt: string; updatedAt: string;
    correctCount: number; incorrectCount: number; mirrorVersion: number;
  }[];
  recentEvents: {
    id: string; type: string; activityType: string; studentName: string; studentId: string;
    lemma: string | null; correct: boolean | null; createdAt: string;
  }[];
}

// ---- Class activity heatmap (teacher dashboard) ----
export interface ClassHeatmapCell { date: string; count: number; correct: number | null }
export interface ClassHeatmapRow { id: string; name: string; total: number; days: ClassHeatmapCell[] }
export interface ClassHeatmapActivity { activityType: ActivityTypeValue; answers: number; accuracy: number }
export interface ClassHeatmapResponse { days: string[]; students: ClassHeatmapRow[]; byActivity: ClassHeatmapActivity[] }

// ---- Teacher-only class leaderboard ----
export interface LeaderboardRow {
  studentId: string; name: string; level: string | null;
  xp: number; streakDays: number; studiedToday: boolean;
  answers: number; accuracy: number | null; sessionsCompleted: number;
}
export interface LeaderboardResponse { days: number; generatedAt: string; rows: LeaderboardRow[] }

// ---- Teacher "needs attention" feed (round 11) ----
export type AttentionSeverity = "high" | "medium";
export type AttentionKind = "STRUGGLING" | "GONE_QUIET" | "STREAK_AT_RISK" | "DUE_BACKLOG";
export interface AttentionThresholds { struggleAccuracy: number; struggleMinAnswers: number; dueBacklogMin: number }
export interface AttentionSignal { kind: AttentionKind; severity: AttentionSeverity; label: string; detail: string }
export interface AttentionDueBucket { cefr: string | null; count: number }
export interface AttentionRow { studentId: string; name: string; level: string | null; lastAccessAt: string | null; signals: AttentionSignal[]; dueComposition?: AttentionDueBucket[] }
export interface AttentionResponse { generatedAt: string; days: number; thresholds: AttentionThresholds; rows: AttentionRow[] }
export interface AttentionSettingsResponse {
  config: AttentionThresholds;
  defaults: AttentionThresholds;
  limits: { struggleAccuracy: { min: number; max: number; step: number }; struggleMinAnswers: { min: number; max: number; step: number }; dueBacklogMin: { min: number; max: number; step: number } };
  custom: boolean;
}

// ---- Student profile (teacher view) ----
export interface StudentProfileResponse {
  student: {
    id: string; name: string; notes: string | null; level: string | null;
    active: boolean; lastAccessAt: string | null; createdAt: string; tokenHint: string;
    xp: number; streakDays: number; streakLastDay: string | null;
  };
  counts: { assigned: number; encountered: number; learning: number; reviewing: number; mastered: number };
  totalReviews: number;
  forecast: { date: string; count: number }[];
  achievements: AchievementView[];
  due: { senseId: string; lemma: string; polish: string; dueAt: string | null; stability: number | null; difficulty: number | null; status: string }[];
  difficult: { senseId: string; lemma: string; polish: string; lapses: number; difficulty: number | null; streak: number; reviewCount: number; correctCount: number; status: string; stability: number | null }[];
  sessions: { id: string; type: ActivityTypeValue; status: string; startedAt: string; endedAt: string | null; score: number | null; correctCount: number; incorrectCount: number; title: string | null }[];
  assignments: { id: string; status: string; dueAt: string | null; createdAt: string; activity: { id: string; title: string; type: ActivityTypeValue } }[];
  recentEvents: { id: string; type: string; activityType: string; correct: boolean | null; lemma: string | null; createdAt: string; responseTimeMs: number | null }[];
  distributions: {
    cefr: { key: string; count: number }[];
    categories: { id: string; name: string; count: number }[];
    domains: { name: string; count: number }[];
  };
  performance: Record<string, { correct: number; incorrect: number; avgMs: number | null }>;
}

export interface MirrorState {
  activity?: ActivityTypeValue;
  [key: string]: unknown;
}

// ---- Live mirror projections ----
export interface FlashcardsMirror {
  activity: "FLASHCARDS";
  index: number; total: number;
  direction: DirectionValue;
  front: string; back: string | null; revealed: boolean;
  lastRating: number | null;
  correct: number; incorrect: number;
  finished: boolean;
}
export interface MemoryMirror {
  activity: "MEMORY";
  cards: { cardId: string; senseId: string; side: "EN" | "PL"; text: string; state: "hidden" | "flipped" | "matched" | "failed" }[];
  pairCount: number; matchedPairs: number; score: number; mistakes: number;
  finished: boolean;
}
export interface QuizMirror {
  activity: "QUIZ";
  index: number; total: number;
  prompt: string;
  options: string[];
  selectedIndex: number | null;
  correctIndex: number | null;
  answered: boolean; lastCorrect: boolean | null;
  score: number; correct: number; incorrect: number;
  finished: boolean;
}
export interface FillBlankMirror {
  activity: "FILL_BLANK";
  index: number; total: number;
  sentence: string;
  response: string | null; correctAnswer: string | null;
  answered: boolean; lastCorrect: boolean | null;
  score: number; correct: number; incorrect: number;
  finished: boolean;
}
