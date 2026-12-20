/**
 * حصتي — محرك التعلّم الأصلي داخل واحة.
 *
 * نموذج بسيط: مسارات ← دروس ← أسئلة اختيار من متعدد، وتقدّم لكل مستخدم
 * (دروس مكتملة، نقاط، سلسلة أيام، مستوى مشتق من النقاط). كل الدوال هنا
 * نقية وقابلة للاختبار، والحفظ في localStorage بمفتاح يحمل معرّف المستخدم.
 */
import { TRACKS } from "./hissati-content.ts";

export type QuizQuestion = {
  id: string;
  prompt: string;
  choices: string[];
  /** Index into `choices`. */
  correctIndex: number;
  explanation: string;
};

export type LessonSection = {
  heading: string;
  /** Paragraphs separated by a blank line. */
  body: string;
};

export type Lesson = {
  id: string;
  title: string;
  /** Rough reading minutes, shown in the UI. */
  minutes: number;
  intro: string;
  sections: LessonSection[];
  quiz: QuizQuestion[];
};

export type Track = {
  id: string;
  title: string;
  blurb: string;
  lessons: Lesson[];
};

export { TRACKS };

export function getTrack(trackId: string): Track | undefined {
  return TRACKS.find((t) => t.id === trackId);
}

export function getLesson(lessonId: string): { track: Track; lesson: Lesson } | undefined {
  for (const track of TRACKS) {
    const lesson = track.lessons.find((l) => l.id === lessonId);
    if (lesson) return { track, lesson };
  }
  return undefined;
}

export const ALL_LESSONS: Lesson[] = TRACKS.flatMap((t) => t.lessons);

/* ------------------------------------------------------------------ */
/* Progress state                                                      */
/* ------------------------------------------------------------------ */

export type LessonResult = {
  /** Best score so far, 0..1. */
  score: number;
  /** Best points earned for this lesson. */
  points: number;
  completedAt: string;
};

export type HissatiProgress = {
  completed: Record<string, LessonResult>;
  totalPoints: number;
  /** Consecutive active days up to and including `lastActivityDate`. */
  streak: number;
  bestStreak: number;
  /** YYYY-MM-DD of the last passing lesson completion, or null. */
  lastActivityDate: string | null;
};

export function emptyProgress(): HissatiProgress {
  return { completed: {}, totalPoints: 0, streak: 0, bestStreak: 0, lastActivityDate: null };
}

/** YYYY-MM-DD (UTC) for a date — the same key style the rest of Waha uses. */
export function todayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function dayDiff(fromKey: string, toKey: string): number {
  const from = Date.parse(`${fromKey}T00:00:00Z`);
  const to = Date.parse(`${toKey}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return Number.NaN;
  return Math.round((to - from) / 86_400_000);
}

/**
 * Streak after an activity on `today` (YYYY-MM-DD):
 * same day keeps the streak, yesterday extends it, anything older restarts at 1.
 */
export function nextStreak(
  current: { streak: number; lastActivityDate: string | null },
  today: string,
): { streak: number; lastActivityDate: string } {
  if (current.lastActivityDate === today) {
    return { streak: Math.max(1, current.streak), lastActivityDate: today };
  }
  if (current.lastActivityDate && dayDiff(current.lastActivityDate, today) === 1) {
    return { streak: current.streak + 1, lastActivityDate: today };
  }
  return { streak: 1, lastActivityDate: today };
}

/* ------------------------------------------------------------------ */
/* Quiz scoring                                                        */
/* ------------------------------------------------------------------ */

export const PASS_RATIO = 0.6;
export const POINTS_PER_CORRECT = 10;
export const PERFECT_BONUS = 10;

export type QuizResult = {
  correct: number;
  total: number;
  /** 0..1 */
  score: number;
  points: number;
  passed: boolean;
};

/** `answers[i]` is the chosen index for question i (null/undefined = unanswered = wrong). */
export function scoreQuiz(lesson: Lesson, answers: readonly (number | null | undefined)[]): QuizResult {
  const total = lesson.quiz.length;
  let correct = 0;
  lesson.quiz.forEach((q, i) => {
    if (answers[i] === q.correctIndex) correct += 1;
  });
  const score = total === 0 ? 0 : correct / total;
  const passed = total > 0 && score >= PASS_RATIO;
  const points = correct * POINTS_PER_CORRECT + (total > 0 && correct === total ? PERFECT_BONUS : 0);
  return { correct, total, score, points, passed };
}

/**
 * Record a quiz outcome. Only a passing result completes a lesson.
 * Idempotent: re-completing a lesson keeps the best score/points, and
 * `totalPoints` is always the sum of best per-lesson points, so replaying
 * a lesson never inflates the total.
 */
export function completeLesson(
  state: HissatiProgress,
  lessonId: string,
  result: QuizResult,
  today: string = todayKey(),
): HissatiProgress {
  if (!result.passed) return state;
  const previous = state.completed[lessonId];
  const best: LessonResult = {
    score: Math.max(previous?.score ?? 0, result.score),
    points: Math.max(previous?.points ?? 0, result.points),
    completedAt: previous?.completedAt ?? today,
  };
  const completed = { ...state.completed, [lessonId]: best };
  const totalPoints = Object.values(completed).reduce((sum, r) => sum + r.points, 0);
  const streak = nextStreak(state, today);
  return {
    completed,
    totalPoints,
    streak: streak.streak,
    bestStreak: Math.max(state.bestStreak, streak.streak),
    lastActivityDate: streak.lastActivityDate,
  };
}

/* ------------------------------------------------------------------ */
/* Levels                                                              */
/* ------------------------------------------------------------------ */

export type Level = {
  /** 1-based level number. */
  level: number;
  name: string;
  /** Points needed to reach this level. */
  minPoints: number;
  /** Points needed for the next level, or null at the top. */
  nextAt: number | null;
  /** 0..1 progress toward the next level (1 at the top). */
  progress: number;
};

export const LEVELS: { minPoints: number; name: string }[] = [
  { minPoints: 0, name: "بذرة المعرفة" },
  { minPoints: 50, name: "القارئ الفضولي" },
  { minPoints: 120, name: "المتعلّم النشيط" },
  { minPoints: 220, name: "صاحب الحصة" },
  { minPoints: 350, name: "نجم المسار" },
  { minPoints: 500, name: "حكيم الواحة" },
];

export function levelForPoints(points: number): Level {
  const safe = Math.max(0, Math.floor(points));
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i += 1) {
    if (safe >= LEVELS[i].minPoints) idx = i;
  }
  const current = LEVELS[idx];
  const next = LEVELS[idx + 1] ?? null;
  const progress = next
    ? Math.min(1, Math.max(0, (safe - current.minPoints) / (next.minPoints - current.minPoints)))
    : 1;
  return {
    level: idx + 1,
    name: current.name,
    minPoints: current.minPoints,
    nextAt: next ? next.minPoints : null,
    progress,
  };
}

/* ------------------------------------------------------------------ */
/* Derived summaries                                                   */
/* ------------------------------------------------------------------ */

export function trackProgress(
  state: HissatiProgress,
  track: Track,
): { done: number; total: number; ratio: number } {
  const total = track.lessons.length;
  const done = track.lessons.filter((l) => state.completed[l.id]).length;
  return { done, total, ratio: total === 0 ? 0 : done / total };
}

export function overallProgress(state: HissatiProgress): { done: number; total: number; ratio: number } {
  const total = ALL_LESSONS.length;
  const done = ALL_LESSONS.filter((l) => state.completed[l.id]).length;
  return { done, total, ratio: total === 0 ? 0 : done / total };
}

/* ------------------------------------------------------------------ */
/* Persistence (localStorage, namespaced per user)                     */
/* ------------------------------------------------------------------ */

export const GUEST_USER_ID = "guest";

export function progressKey(userId: string | null | undefined): string {
  return `waha:hissati:${userId && userId.trim() ? userId : GUEST_USER_ID}`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

/** Normalize an untrusted progress-shaped value; recomputes totalPoints from per-lesson bests. */
export function sanitizeProgress(raw: unknown): HissatiProgress {
  if (!raw || typeof raw !== "object") return emptyProgress();
  const value = raw as Partial<HissatiProgress>;
  const completed: Record<string, LessonResult> = {};
  if (value.completed && typeof value.completed === "object") {
    for (const [id, r] of Object.entries(value.completed)) {
      if (r && typeof r === "object" && Number.isFinite(r.score) && Number.isFinite(r.points)) {
        completed[id] = {
          score: Math.min(1, Math.max(0, r.score)),
          points: Math.max(0, r.points),
          completedAt: typeof r.completedAt === "string" ? r.completedAt : "",
        };
      }
    }
  }
  const totalPoints = Object.values(completed).reduce((sum, r) => sum + r.points, 0);
  const streak = Number.isFinite(value.streak) ? Math.max(0, Math.floor(value.streak as number)) : 0;
  return {
    completed,
    totalPoints,
    streak,
    bestStreak: Math.max(
      streak,
      Number.isFinite(value.bestStreak) ? Math.max(0, Math.floor(value.bestStreak as number)) : 0,
    ),
    lastActivityDate:
      typeof value.lastActivityDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.lastActivityDate)
        ? value.lastActivityDate
        : null,
  };
}

export function loadProgress(
  userId: string | null | undefined,
  storage: StorageLike | null = defaultStorage(),
): HissatiProgress {
  if (!storage) return emptyProgress();
  try {
    const raw = storage.getItem(progressKey(userId));
    if (!raw) return emptyProgress();
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(
  state: HissatiProgress,
  userId: string | null | undefined,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(progressKey(userId), JSON.stringify(state));
  } catch {
    /* quota or private mode — progress simply stays in memory */
  }
}
