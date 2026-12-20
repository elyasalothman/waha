import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_LESSONS,
  LEVELS,
  TRACKS,
  completeLesson,
  emptyProgress,
  getLesson,
  levelForPoints,
  loadProgress,
  nextStreak,
  progressKey,
  saveProgress,
  scoreQuiz,
  trackProgress,
} from "./hissati.ts";

const lesson = ALL_LESSONS[0];
const allCorrect = lesson.quiz.map((q) => q.correctIndex);
const allWrong = lesson.quiz.map((q) => (q.correctIndex + 1) % q.choices.length);

test("content: 3 tracks, at least 3 lessons each, at least 4 explained questions per lesson", () => {
  assert.equal(TRACKS.length, 3);
  const ids = new Set<string>();
  for (const track of TRACKS) {
    assert.ok(track.lessons.length >= 3, track.id);
    for (const l of track.lessons) {
      assert.ok(!ids.has(l.id), `duplicate lesson ${l.id}`);
      ids.add(l.id);
      assert.ok(l.intro.length > 40, l.id);
      assert.ok(l.sections.length >= 2, l.id);
      for (const s of l.sections) assert.ok(s.body.length > 120, `${l.id}:${s.heading}`);
      assert.ok(l.quiz.length >= 4, l.id);
      for (const q of l.quiz) {
        assert.ok(q.choices.length >= 3, q.id);
        assert.ok(q.correctIndex >= 0 && q.correctIndex < q.choices.length, q.id);
        assert.ok(q.explanation.length > 10, q.id);
      }
    }
  }
  assert.equal(getLesson(lesson.id)?.lesson.id, lesson.id);
});

test("scoreQuiz: perfect answers pass with bonus, wrong answers fail", () => {
  const perfect = scoreQuiz(lesson, allCorrect);
  assert.equal(perfect.correct, perfect.total);
  assert.equal(perfect.score, 1);
  assert.equal(perfect.passed, true);
  assert.equal(perfect.points, perfect.total * 10 + 10);

  const wrong = scoreQuiz(lesson, allWrong);
  assert.equal(wrong.correct, 0);
  assert.equal(wrong.score, 0);
  assert.equal(wrong.passed, false);
  assert.equal(wrong.points, 0);

  const partial = scoreQuiz(lesson, lesson.quiz.map((q, i) => (i === 0 ? null : q.correctIndex)));
  assert.equal(partial.correct, partial.total - 1);
  assert.equal(partial.passed, partial.total - 1 >= Math.ceil(partial.total * 0.6) || partial.score >= 0.6);
});

test("completeLesson: failing result changes nothing; passing completes and banks points", () => {
  const start = emptyProgress();
  const failed = completeLesson(start, lesson.id, scoreQuiz(lesson, allWrong), "2026-12-20");
  assert.equal(failed, start);

  const passed = completeLesson(start, lesson.id, scoreQuiz(lesson, allCorrect), "2026-12-20");
  assert.equal(passed.completed[lesson.id]?.score, 1);
  assert.equal(passed.totalPoints, scoreQuiz(lesson, allCorrect).points);
  assert.equal(passed.streak, 1);
  assert.equal(passed.lastActivityDate, "2026-12-20");
});

test("completeLesson is idempotent and keeps the best result", () => {
  const perfect = scoreQuiz(lesson, allCorrect);
  const weaker = scoreQuiz(lesson, lesson.quiz.map((q, i) => (i < 3 ? q.correctIndex : (q.correctIndex + 1) % q.choices.length)));
  let state = completeLesson(emptyProgress(), lesson.id, perfect, "2026-12-20");
  const pointsAfterFirst = state.totalPoints;
  state = completeLesson(state, lesson.id, perfect, "2026-12-20");
  assert.equal(state.totalPoints, pointsAfterFirst);
  state = completeLesson(state, lesson.id, weaker, "2026-12-20");
  assert.equal(state.totalPoints, pointsAfterFirst);
  assert.equal(state.completed[lesson.id]?.score, 1);
  assert.equal(trackProgress(state, TRACKS[0]).done, 1);
});

test("levelForPoints thresholds follow LEVELS and clamp progress", () => {
  assert.equal(levelForPoints(0).level, 1);
  assert.equal(levelForPoints(0).name, LEVELS[0].name);
  for (let i = 1; i < LEVELS.length; i += 1) {
    assert.equal(levelForPoints(LEVELS[i].minPoints).level, i + 1, LEVELS[i].name);
    assert.equal(levelForPoints(LEVELS[i].minPoints - 1).level, i);
  }
  const top = levelForPoints(100000);
  assert.equal(top.level, LEVELS.length);
  assert.equal(top.nextAt, null);
  assert.equal(top.progress, 1);
  const mid = levelForPoints(LEVELS[1].minPoints);
  assert.equal(mid.progress, 0);
  assert.equal(levelForPoints(-50).level, 1);
});

test("streak: same day keeps, next day extends, gap restarts", () => {
  assert.deepEqual(nextStreak({ streak: 0, lastActivityDate: null }, "2026-12-20"), {
    streak: 1,
    lastActivityDate: "2026-12-20",
  });
  assert.equal(nextStreak({ streak: 3, lastActivityDate: "2026-12-20" }, "2026-12-20").streak, 3);
  assert.equal(nextStreak({ streak: 3, lastActivityDate: "2026-12-19" }, "2026-12-20").streak, 4);
  assert.equal(nextStreak({ streak: 3, lastActivityDate: "2026-12-18" }, "2026-12-20").streak, 1);
  assert.equal(nextStreak({ streak: 2, lastActivityDate: "2026-12-31" }, "2027-01-01").streak, 3);
});

test("persistence: keys are namespaced per user and state round-trips", () => {
  assert.equal(progressKey("user-42"), "waha:hissati:user-42");
  assert.equal(progressKey(null), "waha:hissati:guest");
  assert.equal(progressKey(""), "waha:hissati:guest");
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  const state = completeLesson(emptyProgress(), lesson.id, scoreQuiz(lesson, allCorrect), "2026-12-20");
  saveProgress(state, "user-42", storage);
  assert.deepEqual(loadProgress("user-42", storage), state);
  assert.deepEqual(loadProgress("someone-else", storage), emptyProgress());
  store.set(progressKey("user-42"), "{broken json");
  assert.deepEqual(loadProgress("user-42", storage), emptyProgress());
});
