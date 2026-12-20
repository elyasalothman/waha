import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SAVE_KEY, emptySave, parseSave, recordRun } from "./save.ts";

describe("حصون الواحة — save parsing", () => {
  it("uses the versioned storage key", () => {
    assert.equal(SAVE_KEY, "waha:bastion:v1");
  });

  it("returns the empty save for missing or corrupt data", () => {
    assert.deepEqual(parseSave(null), emptySave());
    assert.deepEqual(parseSave(""), emptySave());
    assert.deepEqual(parseSave("{bad json"), emptySave());
    assert.deepEqual(parseSave("null"), emptySave());
    assert.deepEqual(parseSave("[1,2,3]"), emptySave());
    const d = emptySave();
    assert.deepEqual(d.best, { easy: 0, normal: 0, hard: 0 });
    assert.deepEqual(d.wins, { easy: 0, normal: 0, hard: 0 });
    assert.equal(d.games, 0);
    assert.equal(d.lastDifficulty, "normal");
  });

  it("clamps negative and huge values, floors fractions, and zeroes junk", () => {
    const s = parseSave(
      JSON.stringify({
        best: { easy: -50, normal: 2e9, hard: 12.9 },
        wins: { easy: 3.7, normal: "abc", hard: null },
        games: -1,
        lastDifficulty: "extreme",
      }),
    );
    assert.equal(s.best.easy, 0);
    assert.equal(s.best.normal, 1e9); // capped
    assert.equal(s.best.hard, 12); // floored
    assert.equal(s.wins.easy, 3);
    assert.equal(s.wins.normal, 0); // non-numeric -> 0
    assert.equal(s.wins.hard, 0);
    assert.equal(s.games, 0);
    assert.equal(s.lastDifficulty, "normal"); // unknown difficulty falls back
  });

  it("keeps valid values, including numeric strings and real difficulties", () => {
    const s = parseSave(
      JSON.stringify({
        best: { easy: "42", normal: 100, hard: 7 },
        wins: { hard: 2 },
        games: 5,
        lastDifficulty: "hard",
      }),
    );
    assert.equal(s.best.easy, 42);
    assert.equal(s.best.normal, 100);
    assert.equal(s.wins.hard, 2);
    assert.equal(s.wins.easy, 0); // missing sections default to 0
    assert.equal(s.games, 5);
    assert.equal(s.lastDifficulty, "hard");
    assert.equal(parseSave(JSON.stringify({ lastDifficulty: "easy" })).lastDifficulty, "easy");
  });
});

describe("حصون الواحة — recordRun", () => {
  it("records a run: games increments, best and difficulty update", () => {
    const s0 = emptySave();
    const s1 = recordRun(s0, "easy", 250, false);
    assert.equal(s1.games, 1);
    assert.equal(s1.best.easy, 250);
    assert.equal(s1.wins.easy, 0); // a loss is not a win
    assert.equal(s1.lastDifficulty, "easy");
    // The input save is not mutated.
    assert.equal(s0.games, 0);
    assert.equal(s0.best.easy, 0);
  });

  it("only raises the best score, never lowers it", () => {
    let s = recordRun(emptySave(), "normal", 500, false);
    s = recordRun(s, "normal", 120, false);
    assert.equal(s.best.normal, 500);
    s = recordRun(s, "normal", 900, false);
    assert.equal(s.best.normal, 900);
    assert.equal(s.games, 3);
  });

  it("counts wins only for won runs, per difficulty", () => {
    let s = emptySave();
    s = recordRun(s, "hard", 100, true);
    s = recordRun(s, "hard", 100, false);
    s = recordRun(s, "easy", 100, true);
    assert.equal(s.wins.hard, 1);
    assert.equal(s.wins.easy, 1);
    assert.equal(s.wins.normal, 0);
    assert.equal(s.games, 3);
    assert.equal(s.lastDifficulty, "easy");
  });

  it("floors fractional scores before storing them", () => {
    assert.equal(recordRun(emptySave(), "hard", 99.9, false).best.hard, 99);
  });

  it("round-trips through JSON unchanged", () => {
    let s = emptySave();
    s = recordRun(s, "normal", 1234, true);
    s = recordRun(s, "hard", 55, false);
    s = recordRun(s, "easy", 7, true);
    assert.deepEqual(parseSave(JSON.stringify(s)), s);
  });
});
