/**
 * مزامنة تقدّم «حصتي» مع الخادم — عقد التزامن الخادمي لتقدّم التعلّم.
 *
 * الدلالات: لا حذف أبدًا، والأحدث يفوز، والدمج لا يُفقد شيئًا أبدًا.
 * نقطة الخادم: GET/POST/PUT /api/hissati-progress (بجلسة موثقة فقط، 401 عند
 * عدم تسجيل الدخول). صف واحد لكل مستخدم يحمل حمولة التقدّم كاملة.
 *
 * العملاء محليون أولًا (localStorage): يُقرأ المحلي فورًا، ثم يُجلب نسخة
 * الخادم وتُدمج مع المحلي دمجًا تصاعديًا (mergeProgress)، وتُكتب التغييرات
 * محليًا ثم تُمرَّر إلى الخادم عند تسجيل الدخول. الضيوف يبقون محليين فقط.
 */
import {
  sanitizeProgress,
  type HissatiProgress,
  type LessonResult,
} from "./hissati.ts";

export type HissatiProgressEnvelope = {
  progress: HissatiProgress;
  updatedAt: string;
};

const MAX_PROGRESS_JSON = 16384;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validate an incoming upsert payload `{ progress, updatedAt? }`; returns a
 * normalized envelope or null when the shape is malformed. The progress is
 * run through sanitizeProgress, so totalPoints is always recomputed from the
 * per-lesson bests and out-of-range values are clamped.
 */
export function parseHissatiProgressUpsert(
  value: unknown,
): { progress: HissatiProgress; updatedAt?: string } | null {
  if (!isPlainObject(value)) return null;
  const raw = value.progress;
  if (!isPlainObject(raw)) return null;
  if (JSON.stringify(raw).length > MAX_PROGRESS_JSON) return null;
  if (raw.completed !== undefined) {
    if (!isPlainObject(raw.completed)) return null;
    for (const entry of Object.values(raw.completed)) {
      if (!isPlainObject(entry)) return null;
      if (!Number.isFinite(entry.score) || !Number.isFinite(entry.points)) return null;
      if (entry.completedAt !== undefined && typeof entry.completedAt !== "string") return null;
    }
  }
  for (const field of ["totalPoints", "streak", "bestStreak"] as const) {
    if (raw[field] !== undefined && !Number.isFinite(raw[field])) return null;
  }
  if (
    raw.lastActivityDate !== undefined &&
    raw.lastActivityDate !== null &&
    (typeof raw.lastActivityDate !== "string" || !DATE_KEY.test(raw.lastActivityDate))
  ) {
    return null;
  }
  const updatedAt =
    typeof value.updatedAt === "string" && !Number.isNaN(Date.parse(value.updatedAt))
      ? value.updatedAt
      : undefined;
  return { progress: sanitizeProgress(raw), ...(updatedAt ? { updatedAt } : {}) };
}

/** Earliest known completion date wins (it records the first completion). */
function earliestCompletedAt(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

function mergeLessonResult(a: LessonResult, b: LessonResult): LessonResult {
  return {
    score: Math.max(a.score, b.score),
    points: Math.max(a.points, b.points),
    completedAt: earliestCompletedAt(a.completedAt, b.completedAt),
  };
}

/**
 * Monotonic merge of two progress states — the reconcile rule that can never
 * lose progress:
 * - completed lessons are unioned; per lesson the best score and best points
 *   win (max), and the earliest completion date is kept;
 * - totalPoints is recomputed as the sum of merged per-lesson best points
 *   (the same invariant completeLesson maintains), so it never decreases;
 * - the streak comes from whichever side has the later lastActivityDate
 *   (ties take the larger streak); bestStreak is the max of both sides.
 * The merge is commutative, associative and idempotent.
 */
export function mergeProgress(a: HissatiProgress, b: HissatiProgress): HissatiProgress {
  const left = sanitizeProgress(a);
  const right = sanitizeProgress(b);
  const completed: Record<string, LessonResult> = {};
  for (const id of new Set([...Object.keys(left.completed), ...Object.keys(right.completed)])) {
    const ra = left.completed[id];
    const rb = right.completed[id];
    completed[id] = ra && rb ? mergeLessonResult(ra, rb) : (ra ?? rb);
  }
  const totalPoints = Object.values(completed).reduce((sum, r) => sum + r.points, 0);

  let streak: number;
  let lastActivityDate: string | null;
  if (left.lastActivityDate && right.lastActivityDate) {
    if (left.lastActivityDate > right.lastActivityDate) {
      streak = left.streak;
      lastActivityDate = left.lastActivityDate;
    } else if (right.lastActivityDate > left.lastActivityDate) {
      streak = right.streak;
      lastActivityDate = right.lastActivityDate;
    } else {
      streak = Math.max(left.streak, right.streak);
      lastActivityDate = left.lastActivityDate;
    }
  } else if (left.lastActivityDate || right.lastActivityDate) {
    const active = left.lastActivityDate ? left : right;
    streak = active.streak;
    lastActivityDate = active.lastActivityDate;
  } else {
    streak = Math.max(left.streak, right.streak);
    lastActivityDate = null;
  }

  return {
    completed,
    totalPoints,
    streak,
    bestStreak: Math.max(left.bestStreak, right.bestStreak, streak),
    lastActivityDate,
  };
}

export function isEmptyProgress(progress: HissatiProgress): boolean {
  return Object.keys(progress.completed).length === 0 && progress.totalPoints === 0;
}

/**
 * Fetch the signed-in user's stored progress.
 * Returns null when signed out or unreachable; otherwise an envelope whose
 * progress is null when the server has no row for this user yet.
 */
export async function fetchServerHissatiProgress(
  fetchImpl: typeof fetch = fetch,
): Promise<{ progress: HissatiProgress | null; updatedAt: string | null } | null> {
  try {
    const res = await fetchImpl("/api/hissati-progress", { cache: "no-store" });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!isPlainObject(data)) return null;
    if (data.progress === null || data.progress === undefined) {
      return { progress: null, updatedAt: null };
    }
    if (!isPlainObject(data.progress)) return null;
    return {
      progress: sanitizeProgress(data.progress),
      updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
    };
  } catch {
    return null;
  }
}

/** Write-through upsert; silently no-ops (false) when signed out or offline. */
export async function pushServerHissatiProgress(
  progress: HissatiProgress,
  updatedAt: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl("/api/hissati-progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ progress, updatedAt }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
