import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptySave, parseSave } from "./save.ts";

describe("جيش الواحة — save scores", () => {
  it("defaults bestScore and endlessBestScore to 0", () => {
    const d = emptySave();
    assert.equal(d.bestScore, 0);
    assert.equal(d.endlessBestScore, 0);
    assert.equal(parseSave(null).bestScore, 0);
    assert.equal(parseSave(null).endlessBestScore, 0);
    assert.equal(parseSave("{}").bestScore, 0);
    assert.equal(parseSave("{}").endlessBestScore, 0);
    assert.equal(parseSave("not json").bestScore, 0);
    assert.equal(parseSave("not json").endlessBestScore, 0);
  });

  it("parses stored scores, flooring fractions", () => {
    const s = parseSave(JSON.stringify({ bestScore: 12345.9, endlessBestScore: 678 }));
    assert.equal(s.bestScore, 12345);
    assert.equal(s.endlessBestScore, 678);
  });

  it("clamps scores into 0..1e9", () => {
    const s = parseSave(JSON.stringify({ bestScore: 5e9, endlessBestScore: -42 }));
    assert.equal(s.bestScore, 1e9);
    assert.equal(s.endlessBestScore, 0);
    const t = parseSave(JSON.stringify({ bestScore: -1, endlessBestScore: 2e9 }));
    assert.equal(t.bestScore, 0);
    assert.equal(t.endlessBestScore, 1e9);
  });

  it("falls back to 0 for non-numeric scores", () => {
    const s = parseSave(JSON.stringify({ bestScore: "lots", endlessBestScore: null }));
    assert.equal(s.bestScore, 0);
    assert.equal(s.endlessBestScore, 0);
  });

  it("keeps the rest of the save intact when scores are present", () => {
    const s = parseSave(JSON.stringify({ coins: 250, unlocked: 7, endlessBest: 3, bestArmy: 40, bestScore: 900, endlessBestScore: 1500 }));
    assert.equal(s.coins, 250);
    assert.equal(s.unlocked, 7);
    assert.equal(s.endlessBest, 3);
    assert.equal(s.bestArmy, 40);
    assert.equal(s.bestScore, 900);
    assert.equal(s.endlessBestScore, 1500);
  });
});
