// ============================================================================
// Activity Module Registry — MODULAR ACTIVITY ARCHITECTURE (requirements 3, 44)
// ----------------------------------------------------------------------------
// Every activity implements the `ActivityModule` contract. The core never
// hard-codes activity behavior: sessions, events, FSRS, grading and mirror
// projections are all driven through this interface.
//
// Adding a 5th activity (e.g. LISTENING later):
//   1. add a module object here (metadata + item generation + grading + rating)
//   2. add a player UI component that consumes items and emits events/answers
//   3. register it in the client activity-player map
//   — vocabulary, students, FSRS, assignments, auth, events and dashboards
//     remain untouched.
//
// SECURITY MODEL: item generation and grading are SERVER-SIDE. Answer keys
// (correct quiz options, memory pairing, accepted fill-blank strings) are
// stored on the session row (`answerKey`) and NEVER serialized to students or
// to the live teacher mirror.
// ============================================================================

import { createHash, randomBytes } from "crypto";
import type { Rating } from "@/lib/core/fsrs";
import { RATING } from "@/lib/core/fsrs";
import { ActivityType, type ActivityTypeValue, type DirectionValue } from "@/lib/core/events";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

export interface ActivityConfig {
  direction: DirectionValue | "MIXED";
  itemCount: number; // flashcards/quiz/fillblank question count
  pairCount: number; // memory pairs (board = pairCount*2 cards)
  optionsCount: number; // quiz options (3..6)
  showHint: boolean; // show Polish hint / definition in fill-blank & quiz
}

export const DEFAULT_CONFIG: ActivityConfig = {
  direction: "MIXED",
  itemCount: 10,
  pairCount: 6,
  optionsCount: 4,
  showHint: true,
};

export const CONFIG_LIMITS = {
  itemCount: { min: 3, max: 50 },
  pairCount: { min: 3, max: 12 },
  optionsCount: { min: 3, max: 6 },
};

// ---------------------------------------------------------------------------
// Sense input shape (server-side, includes translations/examples)
// ---------------------------------------------------------------------------

export interface SenseInput {
  id: string;
  word: { lemma: string; display: string };
  pos: string;
  definition: string;
  cefr: string;
  translations: { polish: string; primary: boolean }[];
  examples: { text: string; blanked: string | null }[];
}

export function primaryTranslation(s: SenseInput): string {
  return s.translations.find((t) => t.primary)?.polish ?? s.translations[0]?.polish ?? s.word.lemma;
}

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

export interface BuiltActivity {
  items: unknown; // sanitized items sent to the student client
  answerKey: unknown; // server-only
  usedSenseIds: string[]; // senses actually used (after builder filtering)
  warnings: string[]; // e.g. "requested 12 pairs, only 8 eligible senses"
}

export interface GradeOutcome {
  correct: boolean;
  /** null = practice attempt (no FSRS review scheduled, e.g. first memory flip-miss) */
  rating: Rating | null;
  feedback: {
    correctAnswer: string | null; // revealed after grading
    chosenText: string | null;
    senseId: string;
  };
  mirrorPatch: Record<string, unknown> | null;
}

export interface ActivityModule {
  type: ActivityTypeValue;
  displayName: string;
  description: string;
  usesDirection: boolean;
  /** Build one session worth of items from eligible senses. */
  build(
    senses: SenseInput[],
    config: ActivityConfig,
  ): BuiltActivity;
  /**
   * Grade a student answer server-side (undefined for self-graded activities
   * like FLASHCARDS, where the student submits an explicit FSRS rating).
   * Throws when the payload is malformed for the session.
   */
  grade?(ctx: {
    answerKey: unknown;
    senseId: string;
    payload: Record<string, unknown>;
    config: ActivityConfig;
    sense: SenseInput | null;
  }): GradeOutcome;
  /** Minimum eligible senses required to run. */
  minSenses: number;
}

// ---------------------------------------------------------------------------
// Deterministic RNG (seeded from session id) — reproducible boards/questions
// ---------------------------------------------------------------------------

export function seededRng(seed: string): () => number {
  const h = createHash("sha256").update(seed).digest();
  let a = h.readUInt32LE(0) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function resolveDirection(config: ActivityConfig, rng: () => number): DirectionValue {
  if (config.direction === "MIXED") return rng() < 0.5 ? "EN_PL" : "PL_EN";
  return config.direction;
}

function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-ząćęłńóśźż\s-]/g, "") // strip punctuation
    .replace(/\s+/g, " ")
    .trim();
}

/** Replace the target lemma inside an example sentence with a blank. */
function blankSentence(text: string, lemma: string): string | null {
  const re = new RegExp(`\\b${lemma.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
  if (!re.test(text)) return null;
  return text.replace(re, "____");
}

// ---------------------------------------------------------------------------
// FLASHCARDS module
// ---------------------------------------------------------------------------

export interface FlashcardItem {
  itemId: string;
  senseId: string;
  direction: DirectionValue;
  front: string;
  frontHint: string | null;
  back: string;
  backExtra: string | null;
}

const flashcardsModule: ActivityModule = {
  type: ActivityType.FLASHCARDS,
  displayName: "Flashcards",
  description: "Two-direction vocabulary cards with self-assessment (Again/Hard/Good/Easy).",
  usesDirection: true,
  minSenses: 1,
  build(senses, config) {
    const rng = seededRng(randomBytes(8).toString("hex"));
    const count = Math.min(config.itemCount, senses.length);
    const picked = shuffle(senses, rng).slice(0, count);
    const items: FlashcardItem[] = picked.map((s, i) => {
      const direction = resolveDirection(config, rng);
      const en = s.word.display;
      const pl = primaryTranslation(s);
      return {
        itemId: `fc_${i}`,
        senseId: s.id,
        direction,
        front: direction === "EN_PL" ? en : pl,
        frontHint: direction === "EN_PL" ? `(${s.pos})` : null,
        back: direction === "EN_PL" ? pl : en,
        backExtra: s.definition,
      };
    });
    // answer key: identity map (no hidden answers; grading is self-assessment)
    return {
      items,
      answerKey: { selfGraded: true, senseOrder: items.map((i) => i.senseId) },
      usedSenseIds: items.map((i) => i.senseId),
      warnings: senses.length < config.itemCount ? [`only ${senses.length} eligible senses available`] : [],
    };
  },
  // grade() intentionally absent: outcomes arrive as explicit ratings
};

// ---------------------------------------------------------------------------
// MEMORY module
// ---------------------------------------------------------------------------

export interface MemoryCard {
  cardId: string;
  senseId: string;
  side: "EN" | "PL";
  text: string;
}

export interface MemoryBoard {
  cards: MemoryCard[]; // shuffled board
  pairCount: number;
}

interface MemoryKey {
  pairs: Record<string, string>; // senseId -> `${cardIdA}|${cardIdB}`
  failedPairs: Record<string, number>; // senseId -> failed attempts
  completed: string[]; // matched senseIds
}

const memoryModule: ActivityModule = {
  type: ActivityType.MEMORY,
  displayName: "Memory / Matching",
  description: "Flip cards and match English–Polish pairs. Outcomes feed the shared learning state.",
  usesDirection: false,
  minSenses: 3,
  build(senses, config) {
    const rng = seededRng(randomBytes(8).toString("hex"));
    // one sense per English lemma to keep the board unambiguous
    const seenLemmas = new Set<string>();
    const unique = senses.filter((s) => {
      if (seenLemmas.has(s.word.lemma)) return false;
      seenLemmas.add(s.word.lemma);
      return true;
    });
    const pairCount = Math.min(config.pairCount, unique.length);
    const picked = shuffle(unique, rng).slice(0, pairCount);
    const cards: MemoryCard[] = [];
    const pairs: Record<string, string> = {};
    let n = 0;
    for (const s of picked) {
      const a = `mc_${n++}`;
      const b = `mc_${n++}`;
      cards.push({ cardId: a, senseId: s.id, side: "EN", text: s.word.display });
      cards.push({ cardId: b, senseId: s.id, side: "PL", text: primaryTranslation(s) });
      pairs[s.id] = `${a}|${b}`;
    }
    const board: MemoryBoard = { cards: shuffle(cards, rng), pairCount: picked.length };
    const key: MemoryKey = { pairs, failedPairs: {}, completed: [] };
    return {
      items: board,
      answerKey: key,
      usedSenseIds: picked.map((s) => s.id),
      warnings:
        unique.length < config.pairCount
          ? [`only ${unique.length} distinct words eligible (pairCount reduced)`]
          : [],
    };
  },
  grade({ answerKey, payload }) {
    const key = answerKey as MemoryKey;
    const senseId = String(payload.senseId ?? "");
    const expected = key.pairs[senseId];
    if (!expected) throw new Error("unknown sense for memory board");
    const cardA = String(payload.cardA ?? "");
    const cardB = String(payload.cardB ?? "");
    const [a, b] = expected.split("|");
    const matched = (cardA === a && cardB === b) || (cardA === b && cardB === a);
    if (matched) {
      key.completed.push(senseId);
    } else {
      key.failedPairs[senseId] = (key.failedPairs[senseId] ?? 0) + 1;
    }
    // Rating mapping: match → Good(3); pair abandoned after 2 failed attempts → Again(1);
    // a first failed attempt is practice and does NOT schedule a review (rating null).
    const attempts = key.failedPairs[senseId] ?? 0;
    let rating: Rating | null = null;
    if (matched) rating = RATING.GOOD;
    else if (attempts >= 2) rating = RATING.AGAIN;
    const completedAll = key.completed.length === Object.keys(key.pairs).length;
    void completedAll;
    return {
      correct: matched,
      rating,
      feedback: { correctAnswer: null, chosenText: null, senseId },
      mirrorPatch: null,
    };
  },
};

// ---------------------------------------------------------------------------
// QUIZ module
// ---------------------------------------------------------------------------

export interface QuizQuestion {
  itemId: string;
  senseId: string;
  direction: DirectionValue;
  prompt: string;
  promptHint: string | null;
  options: { optionId: string; text: string }[];
}

interface QuizKey {
  questions: { itemId: string; senseId: string; correctOptionId: string }[];
}

const quizModule: ActivityModule = {
  type: ActivityType.QUIZ,
  displayName: "Multiple-Choice Quiz",
  description: "Generated questions with plausible same-level distractors; server-side grading.",
  usesDirection: true,
  minSenses: 4,
  build(senses, config) {
    const rng = seededRng(randomBytes(8).toString("hex"));
    const count = Math.min(config.itemCount, senses.length);
    const picked = shuffle(senses, rng).slice(0, count);
    const poolByDir: Record<DirectionValue, SenseInput[]> = {
      EN_PL: shuffle(senses, rng),
      PL_EN: shuffle(senses, rng),
    };
    const questions: QuizQuestion[] = [];
    const key: QuizKey = { questions: [] };
    const wantOptions = Math.min(config.optionsCount, Math.max(3, senses.length));

    picked.forEach((s, i) => {
      const direction = resolveDirection(config, rng);
      const correctText = direction === "EN_PL" ? primaryTranslation(s) : s.word.display;
      // distractors: same direction texts from other senses, preferring same CEFR & pos.
      // Guard against ambiguous options: a distractor that normalizes to the same
      // text (or the same leading variant) as the answer or another option would
      // make the question unanswerable — e.g. "z, ze" vs "z, ze (dopełniacz)".
      const normText = (t: string) =>
        t
          .toLowerCase()
          .replace(/\(.*?\)/g, "")
          .replace(/[.,;:!?"'’]/g, "")
          .replace(/\s+/g, " ")
          .trim();
      const conflicts = (a: string, b: string) => {
        const na = normText(a);
        const nb = normText(b);
        if (!na || !nb) return true;
        if (na === nb) return true;
        const fa = na.split(",")[0].trim();
        const fb = nb.split(",")[0].trim();
        return fa.length > 0 && fa === fb;
      };
      const candidates = poolByDir[direction].filter((c) => {
        if (c.id === s.id || c.word.lemma === s.word.lemma) return false;
        const text = direction === "EN_PL" ? primaryTranslation(c) : c.word.display;
        return !conflicts(text, correctText);
      });
      const scored = candidates
        .map((c) => {
          let score = 1;
          if (c.cefr === s.cefr) score += 2;
          if (c.pos === s.pos) score += 1;
          return { c, score: score + rng() };
        })
        .sort((x, y) => y.score - x.score);
      const optionTexts = [{ optionId: `o_${i}_0`, text: correctText }];
      for (const d of scored) {
        if (optionTexts.length >= wantOptions) break;
        const text = direction === "EN_PL" ? primaryTranslation(d.c) : d.c.word.display;
        if (optionTexts.some((o) => conflicts(o.text, text))) continue;
        optionTexts.push({ optionId: `o_${i}_${optionTexts.length}`, text });
      }
      const options = shuffle(optionTexts, rng);
      questions.push({
        itemId: `q_${i}`,
        senseId: s.id,
        direction,
        prompt: direction === "EN_PL" ? s.word.display : primaryTranslation(s),
        promptHint: config.showHint ? s.definition : null,
        options,
      });
      key.questions.push({
        itemId: `q_${i}`,
        senseId: s.id,
        correctOptionId: options.find((o) => o.text === correctText)!.optionId,
      });
    });

    return {
      items: questions,
      answerKey: key,
      usedSenseIds: questions.map((q) => q.senseId),
      warnings: senses.length < config.itemCount ? [`only ${senses.length} eligible senses available`] : [],
    };
  },
  grade({ answerKey, payload }) {
    const key = answerKey as QuizKey;
    const itemId = String(payload.itemId ?? "");
    const q = key.questions.find((x) => x.itemId === itemId);
    if (!q) throw new Error("unknown question");
    const chosen = String(payload.optionId ?? "");
    const correct = chosen === q.correctOptionId;
    return {
      correct,
      rating: correct ? RATING.GOOD : RATING.AGAIN,
      feedback: { correctAnswer: q.correctOptionId, chosenText: null, senseId: q.senseId },
      mirrorPatch: null,
    };
  },
};

// ---------------------------------------------------------------------------
// FILL_IN_THE_BLANK module
// ---------------------------------------------------------------------------

export interface FillBlankItem {
  itemId: string;
  senseId: string;
  direction: "EN_PL";
  sentence: string; // with ____
  hint: string | null; // definition or first-letter hint
}

interface FillBlankKey {
  items: { itemId: string; senseId: string; accepted: string[] }[];
}

const fillBlankModule: ActivityModule = {
  type: ActivityType.FILL_BLANK,
  displayName: "Fill-in-the-Blank",
  description: "Sense-specific example sentences with the target word removed; normalized server-side evaluation.",
  usesDirection: false,
  minSenses: 1,
  build(senses, config) {
    const rng = seededRng(randomBytes(8).toString("hex"));
    // only senses that have a usable example containing the lemma
    const usable = senses.filter((s) =>
      s.examples.some((e) => {
        const b = e.blanked ?? blankSentence(e.text, s.word.lemma);
        return b != null && b.includes("____");
      }),
    );
    const count = Math.min(config.itemCount, usable.length);
    const picked = shuffle(usable, rng).slice(0, count);
    const items: FillBlankItem[] = [];
    const key: FillBlankKey = { items: [] };
    picked.forEach((s, i) => {
      const ex = s.examples[Math.floor(rng() * s.examples.length)];
      const blanked = ex.blanked ?? blankSentence(ex.text, s.word.lemma)!;
      const accepted = new Set<string>([normalizeAnswer(s.word.lemma)]);
      const m = ex.text.match(new RegExp(`\\b([A-Za-z'-]+)\\b`));
      void m;
      items.push({
        itemId: `fb_${i}`,
        senseId: s.id,
        direction: "EN_PL",
        sentence: blanked,
        hint: config.showHint ? s.definition : null,
      });
      key.items.push({ itemId: `fb_${i}`, senseId: s.id, accepted: [...accepted] });
    });
    return {
      items,
      answerKey: key,
      usedSenseIds: items.map((i) => i.senseId),
      warnings: [
        ...(usable.length < config.itemCount
          ? [`only ${usable.length} senses with valid examples available`]
          : []),
      ],
    };
  },
  grade({ answerKey, payload, sense }) {
    const key = answerKey as FillBlankKey;
    const itemId = String(payload.itemId ?? "");
    const it = key.items.find((x) => x.itemId === itemId);
    if (!it) throw new Error("unknown fill-blank item");
    const raw = String(payload.response ?? "");
    const normalized = normalizeAnswer(raw);
    const correct = it.accepted.includes(normalized);
    return {
      correct,
      rating: correct ? RATING.GOOD : RATING.AGAIN,
      feedback: {
        correctAnswer: sense ? sense.word.display : it.accepted[0],
        chosenText: raw.slice(0, 200),
        senseId: it.senseId,
      },
      mirrorPatch: null,
    };
  },
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const MODULES: Record<ActivityTypeValue, ActivityModule> = {
  FLASHCARDS: flashcardsModule,
  MEMORY: memoryModule,
  QUIZ: quizModule,
  FILL_BLANK: fillBlankModule,
};

export function getActivityModule(type: string): ActivityModule {
  const m = MODULES[type as ActivityTypeValue];
  if (!m) throw new Error(`unknown activity type: ${type}`);
  return m;
}

export function listActivityModules(): ActivityModule[] {
  return Object.values(MODULES);
}

export function normalizeConfig(raw: unknown): ActivityConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const int = (v: unknown, d: number, lim: { min: number; max: number }) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return d;
    return Math.min(Math.max(Math.round(n), lim.min), lim.max);
  };
  const direction = ["EN_PL", "PL_EN", "MIXED"].includes(String(r.direction))
    ? (String(r.direction) as ActivityConfig["direction"])
    : DEFAULT_CONFIG.direction;
  return {
    direction,
    itemCount: int(r.itemCount, DEFAULT_CONFIG.itemCount, CONFIG_LIMITS.itemCount),
    pairCount: int(r.pairCount, DEFAULT_CONFIG.pairCount, CONFIG_LIMITS.pairCount),
    optionsCount: int(r.optionsCount, DEFAULT_CONFIG.optionsCount, CONFIG_LIMITS.optionsCount),
    showHint: r.showHint === undefined ? DEFAULT_CONFIG.showHint : Boolean(r.showHint),
  };
}

export { normalizeAnswer, blankSentence };
