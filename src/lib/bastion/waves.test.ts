import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BOSS_EVERY,
  FINAL_WAVE,
  UNLOCK_WAVE,
  buildWave,
  isBossWave,
  waveHpScale,
  type EnemyKind,
} from "./waves.ts";

const kindsOf = (wave: number, seed: number): Set<EnemyKind> =>
  new Set(buildWave(wave, seed).map((e) => e.kind));
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

describe("حصون الواحة — wave composer determinism", () => {
  it("builds the identical wave for the same seed and wave", () => {
    assert.deepEqual(buildWave(7, 42), buildWave(7, 42));
    assert.deepEqual(buildWave(13, 9), buildWave(13, 9));
    assert.deepEqual(buildWave(20, 5), buildWave(20, 5));
  });

  it("builds a different wave for a different wave number", () => {
    assert.notDeepEqual(buildWave(7, 42), buildWave(8, 42));
    assert.notDeepEqual(buildWave(1, 1), buildWave(2, 1));
  });
});

describe("حصون الواحة — unlock rules", () => {
  it("records the intended unlock waves", () => {
    assert.equal(UNLOCK_WAVE.soldier, 1);
    assert.equal(UNLOCK_WAVE.runner, 2);
    assert.equal(UNLOCK_WAVE.shielded, 4);
    assert.equal(UNLOCK_WAVE.armored, 6);
    assert.equal(UNLOCK_WAVE.flyer, 8);
    assert.equal(UNLOCK_WAVE.boss, 5);
  });

  it("wave 1 contains only soldiers", () => {
    for (const seed of SEEDS) {
      const entries = buildWave(1, seed);
      assert.ok(entries.length > 0);
      assert.ok(entries.every((e) => e.kind === "soldier"), `seed ${seed}`);
    }
  });

  it("never fields a kind before its unlock wave", () => {
    for (const seed of SEEDS) {
      for (let w = 1; w < UNLOCK_WAVE.flyer; w++) {
        assert.ok(!kindsOf(w, seed).has("flyer"), `flyer in wave ${w} seed ${seed}`);
      }
      for (let w = 1; w < UNLOCK_WAVE.armored; w++) {
        assert.ok(!kindsOf(w, seed).has("armored"), `armored in wave ${w} seed ${seed}`);
      }
      for (let w = 1; w < UNLOCK_WAVE.shielded; w++) {
        assert.ok(!kindsOf(w, seed).has("shielded"), `shielded in wave ${w} seed ${seed}`);
      }
      assert.ok(!kindsOf(1, seed).has("runner"), `runner in wave 1 seed ${seed}`);
    }
  });

  it("runners join from wave 2", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      assert.ok(kindsOf(2, seed).has("runner"), `no runner in wave 2 seed ${seed}`);
    }
  });
});

describe("حصون الواحة — boss waves", () => {
  it("marks every fifth wave as a boss wave, up to the final wave", () => {
    assert.equal(BOSS_EVERY, 5);
    assert.equal(FINAL_WAVE, 20);
    for (const w of [5, 10, 15, 20]) assert.equal(isBossWave(w), true, `wave ${w}`);
    for (const w of [1, 2, 3, 4, 6, 9, 11, 19]) assert.equal(isBossWave(w), false, `wave ${w}`);
  });

  it("boss waves contain exactly one boss", () => {
    for (const w of [5, 10, 15, 20]) {
      for (const seed of [1, 7, 42]) {
        const bosses = buildWave(w, seed).filter((e) => e.kind === "boss");
        assert.equal(bosses.length, 1, `wave ${w} seed ${seed}`);
      }
    }
    for (let w = 1; w <= FINAL_WAVE; w++) {
      if (isBossWave(w)) continue;
      assert.ok(!kindsOf(w, 3).has("boss"), `boss in non-boss wave ${w}`);
    }
  });
});

describe("حصون الواحة — spawn schedule shape", () => {
  it("schedules every entry after zero, in ascending order", () => {
    for (let w = 1; w <= FINAL_WAVE; w++) {
      const entries = buildWave(w, 3);
      let prev = 0;
      for (const e of entries) {
        assert.ok(e.at > 0, `wave ${w} entry at ${e.at}`);
        assert.ok(e.at > prev, `wave ${w} entries not ascending at ${e.at}`);
        prev = e.at;
      }
    }
  });

  it("fields more enemies as the waves grow", () => {
    assert.equal(buildWave(1, 1).length, 8);
    assert.equal(buildWave(3, 1).length, 11);
    assert.equal(buildWave(12, 1).length, 26);
    assert.ok(buildWave(12, 1).length > buildWave(3, 1).length);
    assert.ok(buildWave(18, 2).length > buildWave(6, 2).length);
  });
});

describe("حصون الواحة — wave hp scaling", () => {
  it("starts at 1 and grows strictly with the wave", () => {
    assert.equal(waveHpScale(1), 1);
    let prev = waveHpScale(1);
    for (let w = 2; w <= FINAL_WAVE; w++) {
      const cur = waveHpScale(w);
      assert.ok(cur > prev, `scale(${w}) should exceed scale(${w - 1})`);
      prev = cur;
    }
    assert.ok(waveHpScale(FINAL_WAVE) > 3);
  });
});
