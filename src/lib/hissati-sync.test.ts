import test from "node:test";
import assert from "node:assert/strict";
import { emptyProgress, type HissatiProgress } from "./hissati.ts";
import {
  fetchServerHissatiProgress,
  isEmptyProgress,
  mergeProgress,
  parseHissatiProgressUpsert,
  pushServerHissatiProgress,
} from "./hissati-sync.ts";

function progress(partial: Partial<HissatiProgress>): HissatiProgress {
  return { ...emptyProgress(), ...partial };
}

const localSide = progress({
  completed: {
    "lesson-a": { score: 0.8, points: 40, completedAt: "2026-12-18" },
    "lesson-b": { score: 0.6, points: 30, completedAt: "2026-12-19" },
  },
  totalPoints: 70,
  streak: 2,
  bestStreak: 2,
  lastActivityDate: "2026-12-19",
});

const serverSide = progress({
  completed: {
    "lesson-a": { score: 1, points: 50, completedAt: "2026-12-17" },
    "lesson-c": { score: 0.9, points: 45, completedAt: "2026-12-20" },
  },
  totalPoints: 95,
  streak: 3,
  bestStreak: 4,
  lastActivityDate: "2026-12-20",
});

test("merge unions lessons and keeps per-lesson best score and points", () => {
  const merged = mergeProgress(localSide, serverSide);
  assert.deepEqual(Object.keys(merged.completed).sort(), ["lesson-a", "lesson-b", "lesson-c"]);
  // Best score/points win per lesson; the earliest completion date is kept.
  assert.deepEqual(merged.completed["lesson-a"], { score: 1, points: 50, completedAt: "2026-12-17" });
  assert.deepEqual(merged.completed["lesson-b"], { score: 0.6, points: 30, completedAt: "2026-12-19" });
  // totalPoints is the sum of merged bests — never below either side's total.
  assert.equal(merged.totalPoints, 50 + 30 + 45);
  assert.ok(merged.totalPoints >= localSide.totalPoints);
  assert.ok(merged.totalPoints >= serverSide.totalPoints);
});

test("merge takes the streak from the side with the later activity date", () => {
  const merged = mergeProgress(localSide, serverSide);
  assert.equal(merged.lastActivityDate, "2026-12-20");
  assert.equal(merged.streak, 3);
  assert.equal(merged.bestStreak, 4);
  // Same result regardless of argument order (commutative).
  assert.deepEqual(mergeProgress(serverSide, localSide), merged);
});

test("merge with equal activity dates keeps the larger streak", () => {
  const a = progress({ streak: 5, bestStreak: 5, lastActivityDate: "2026-12-20" });
  const b = progress({ streak: 2, bestStreak: 7, lastActivityDate: "2026-12-20" });
  const merged = mergeProgress(a, b);
  assert.equal(merged.streak, 5);
  assert.equal(merged.bestStreak, 7);
  assert.equal(merged.lastActivityDate, "2026-12-20");
});

test("merge is idempotent and empty progress is a neutral element", () => {
  assert.deepEqual(mergeProgress(localSide, localSide), localSide);
  assert.deepEqual(mergeProgress(localSide, emptyProgress()), localSide);
  assert.deepEqual(mergeProgress(emptyProgress(), serverSide), serverSide);
  assert.ok(isEmptyProgress(emptyProgress()));
  assert.ok(!isEmptyProgress(localSide));
});

test("merge never loses a lesson completed on only one side, even with a stale streak", () => {
  const stale = progress({
    completed: { "lesson-z": { score: 0.7, points: 35, completedAt: "2026-12-01" } },
    totalPoints: 35,
    streak: 1,
    bestStreak: 9,
    lastActivityDate: "2026-12-01",
  });
  const merged = mergeProgress(stale, serverSide);
  assert.ok(merged.completed["lesson-z"]);
  assert.equal(merged.bestStreak, 9);
  assert.equal(merged.streak, 3); // server side is the most recent activity
});

test("parse accepts a valid upsert and recomputes totalPoints from per-lesson bests", () => {
  const parsed = parseHissatiProgressUpsert({
    progress: {
      completed: { "lesson-a": { score: 0.8, points: 40, completedAt: "2026-12-18" } },
      totalPoints: 9999, // untrusted: recomputed by sanitize
      streak: 2,
      bestStreak: 2,
      lastActivityDate: "2026-12-18",
    },
    updatedAt: "2026-12-20T00:00:00.000Z",
  });
  assert.equal(parsed?.progress.totalPoints, 40);
  assert.equal(parsed?.progress.completed["lesson-a"].score, 0.8);
  assert.equal(parsed?.updatedAt, "2026-12-20T00:00:00.000Z");
});

test("parse clamps out-of-range scores and floors streaks via sanitize", () => {
  const parsed = parseHissatiProgressUpsert({
    progress: {
      completed: { "lesson-a": { score: 7, points: -5, completedAt: "2026-12-18" } },
      streak: 2.9,
      bestStreak: 1,
      lastActivityDate: "2026-12-18",
    },
  });
  assert.equal(parsed?.progress.completed["lesson-a"].score, 1);
  assert.equal(parsed?.progress.completed["lesson-a"].points, 0);
  assert.equal(parsed?.progress.streak, 2);
  assert.equal(parsed?.progress.bestStreak, 2); // never below the current streak
});

test("parse rejects malformed payloads", () => {
  assert.equal(parseHissatiProgressUpsert(null), null);
  assert.equal(parseHissatiProgressUpsert("progress"), null);
  assert.equal(parseHissatiProgressUpsert({}), null);
  assert.equal(parseHissatiProgressUpsert({ progress: null }), null);
  assert.equal(parseHissatiProgressUpsert({ progress: [] }), null);
  assert.equal(parseHissatiProgressUpsert({ progress: { completed: [] } }), null);
  assert.equal(
    parseHissatiProgressUpsert({ progress: { completed: { a: { score: "high", points: 10 } } } }),
    null,
  );
  assert.equal(
    parseHissatiProgressUpsert({ progress: { completed: { a: { score: 0.5 } } } }),
    null,
  );
  assert.equal(parseHissatiProgressUpsert({ progress: { streak: "3" } }), null);
  assert.equal(parseHissatiProgressUpsert({ progress: { lastActivityDate: "20-12-2026" } }), null);
  assert.equal(parseHissatiProgressUpsert({ progress: { lastActivityDate: 42 } }), null);
});

test("parse ignores an unparseable updatedAt instead of rejecting the payload", () => {
  const parsed = parseHissatiProgressUpsert({ progress: emptyProgress(), updatedAt: "not-a-date" });
  assert.ok(parsed);
  assert.equal(parsed.updatedAt, undefined);
});

function fakeFetch(handler: (url: string, init?: unknown) => Promise<unknown>) {
  return (async (url: string, init?: unknown) => handler(url, init)) as unknown as typeof fetch;
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

test("fetch returns the stored progress, null-progress when no row, and null on 401/offline", async () => {
  const stored = await fetchServerHissatiProgress(
    fakeFetch(async () => jsonResponse(200, { progress: localSide, updatedAt: "2026-12-20T00:00:00.000Z" })),
  );
  assert.deepEqual(stored?.progress, localSide);
  assert.equal(stored?.updatedAt, "2026-12-20T00:00:00.000Z");

  const noRow = await fetchServerHissatiProgress(
    fakeFetch(async () => jsonResponse(200, { progress: null, updatedAt: null })),
  );
  assert.deepEqual(noRow, { progress: null, updatedAt: null });

  const signedOut = await fetchServerHissatiProgress(
    fakeFetch(async () => jsonResponse(401, { error: "x" })),
  );
  assert.equal(signedOut, null);

  const offline = await fetchServerHissatiProgress(
    fakeFetch(async () => {
      throw new Error("network down");
    }),
  );
  assert.equal(offline, null);
});

test("push posts the envelope and reports success/failure without throwing", async () => {
  let seenBody: unknown;
  const ok = await pushServerHissatiProgress(
    localSide,
    "2026-12-20T00:00:00.000Z",
    fakeFetch(async (_url, init) => {
      seenBody = JSON.parse((init as { body: string }).body);
      return jsonResponse(200, {});
    }),
  );
  assert.equal(ok, true);
  assert.deepEqual(seenBody, { progress: localSide, updatedAt: "2026-12-20T00:00:00.000Z" });

  const denied = await pushServerHissatiProgress(
    localSide,
    "2026-12-20T00:00:00.000Z",
    fakeFetch(async () => jsonResponse(401, {})),
  );
  assert.equal(denied, false);

  const offline = await pushServerHissatiProgress(
    localSide,
    "2026-12-20T00:00:00.000Z",
    fakeFetch(async () => {
      throw new Error("network down");
    }),
  );
  assert.equal(offline, false);
});
