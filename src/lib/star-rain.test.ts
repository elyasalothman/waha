import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CATCH_Y,
  GOLDEN_POINTS,
  LEVEL_SECONDS,
  ROUND_SECONDS,
  STAR_POINTS,
  TARGET_SCORE,
  createGame,
  levelForElapsed,
  moveCatcher,
  seededGame,
  startGame,
  step,
  type FallingItem,
  type StarRainState,
} from "./star-rain.ts";
import { mulberry32 } from "./games/rng.ts";

function playing(patch: Partial<StarRainState> = {}): StarRainState {
  return { ...startGame(createGame(mulberry32(1))), ...patch };
}

function item(patch: Partial<FallingItem> = {}): FallingItem {
  return { id: 99, kind: "star", x: 50, y: 85, r: 3, speedMul: 1, ...patch };
}

function snapshot(s: StarRainState) {
  const { rng: _rng, ...rest } = s;
  return JSON.stringify(rest);
}

describe("star-rain engine", () => {
  it("is deterministic with a seeded RNG", () => {
    let a = seededGame(42);
    let b = seededGame(42);
    for (let i = 0; i < 600; i++) {
      a = step(a, 1 / 60);
      b = step(b, 1 / 60);
    }
    assert.equal(snapshot(a), snapshot(b));
    assert.ok(a.items.length > 0 || a.caught > 0 || a.elapsed > 9);
  });

  it("spawns falling items over time", () => {
    let s = seededGame(3);
    let sawItem = false;
    for (let i = 0; i < 120 && !sawItem; i++) {
      s = step(s, 1 / 60);
      if (s.items.length > 0) sawItem = true;
    }
    assert.equal(sawItem, true);
  });

  it("scores a caught star and grows the combo", () => {
    const s = playing({ items: [item()] });
    const next = step(s, 0.1);
    assert.equal(next.score, STAR_POINTS);
    assert.equal(next.combo, 1);
    assert.equal(next.caught, 1);
    assert.equal(next.items.length, 0);
  });

  it("pays the golden bonus for a golden star", () => {
    const s = playing({ items: [item({ kind: "golden", r: 3.4 })] });
    const next = step(s, 0.1);
    assert.equal(next.score, GOLDEN_POINTS);
  });

  it("costs a life when a rock is caught, and ends at zero lives", () => {
    const s = playing({ items: [item({ kind: "rock" })] });
    const next = step(s, 0.1);
    assert.equal(next.lives, 2);
    assert.equal(next.score, 0);

    const dying = playing({ lives: 1, items: [item({ kind: "rock" })] });
    const over = step(dying, 0.1);
    assert.equal(over.status, "over");
    assert.equal(over.endReason, "lives");
    assert.equal(over.lives, 0);
  });

  it("a missed star only resets the combo — never a life", () => {
    const s = playing({ combo: 4, items: [item({ y: 102 })] });
    const next = step(s, 0.1);
    assert.equal(next.combo, 0);
    assert.equal(next.lives, 3);
    assert.equal(next.items.length, 0);
  });

  it("does not catch items away from the catcher", () => {
    const s = playing({ catcherX: 10, items: [item({ x: 90 })] });
    const next = step(s, 0.1);
    assert.equal(next.score, 0);
    assert.equal(next.items.length, 1);
  });

  it("levels up every LEVEL_SECONDS and speeds the fall", () => {
    assert.equal(levelForElapsed(0), 1);
    assert.equal(levelForElapsed(LEVEL_SECONDS - 0.01), 1);
    assert.equal(levelForElapsed(LEVEL_SECONDS), 2);
    const s = playing({ elapsed: LEVEL_SECONDS - 0.05, timeLeft: ROUND_SECONDS });
    const next = step(s, 0.1);
    assert.equal(next.level, 2);
  });

  it("the round timer always terminates the game", () => {
    const s = playing({ timeLeft: 0.05 });
    const next = step(s, 0.1);
    assert.equal(next.status, "over");
    assert.equal(next.endReason, "time");
    assert.equal(next.won, false);
  });

  it("reaching the target by the timer is a win", () => {
    const s = playing({ timeLeft: 0.05, score: TARGET_SCORE });
    const next = step(s, 0.1);
    assert.equal(next.status, "over");
    assert.equal(next.won, true);
  });

  it("a no-input run still reaches a terminal state", () => {
    let s = seededGame(7);
    let guard = 0;
    while (s.status === "playing" && guard < 60 * 240) {
      s = step(s, 1 / 60);
      guard++;
    }
    assert.equal(s.status, "over");
    assert.ok(s.elapsed <= ROUND_SECONDS + 1, `elapsed ${s.elapsed}`);
  });

  it("restart resets score, lives, items and the clock", () => {
    const messy = playing({
      score: 120,
      lives: 1,
      combo: 3,
      elapsed: 40,
      timeLeft: 12,
      items: [item()],
      status: "over",
      endReason: "lives",
    });
    const fresh = startGame(messy);
    assert.equal(fresh.status, "playing");
    assert.equal(fresh.score, 0);
    assert.equal(fresh.lives, 3);
    assert.equal(fresh.items.length, 0);
    assert.equal(fresh.timeLeft, ROUND_SECONDS);
    assert.equal(fresh.endReason, null);
  });

  it("clamps the catcher inside the field", () => {
    const s = playing();
    assert.equal(moveCatcher(s, -50).catcherX, 9);
    assert.equal(moveCatcher(s, 500).catcherX, 91);
    assert.equal(moveCatcher(s, 50).catcherX, 50);
  });

  it("step is a no-op unless playing", () => {
    const ready = createGame(mulberry32(5));
    assert.equal(step(ready, 0.1), ready);
    const over = playing({ status: "over" });
    assert.equal(step(over, 0.1), over);
  });

  it("the catch line sits near the bottom of the field", () => {
    assert.ok(CATCH_Y >= 85 && CATCH_Y <= 95);
  });
});
