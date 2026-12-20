import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CASTLE,
  INTERMISSION,
  MAX_LEVEL,
  SPAWN,
  TOWERS,
  applyDamage,
  canPlace,
  createGame,
  currentPath,
  enemiesLeft,
  placeTower,
  scoreOf,
  sellTower,
  sellValue,
  setTargetMode,
  simulate,
  startWave,
  step,
  towerStats,
  upgradeCost,
  upgradeTower,
  type BastionState,
  type Enemy,
} from "./engine.ts";
import { buildWave } from "./waves.ts";

/** A hand-built enemy for applyDamage unit tests (the interface is exported). */
function enemy(patch: Partial<Enemy> = {}): Enemy {
  return {
    id: 999,
    kind: "soldier",
    x: 0,
    y: 3,
    hp: 100,
    maxHp: 100,
    shield: 0,
    maxShield: 0,
    armor: 0,
    speed: 1,
    flying: false,
    bounty: 6,
    damage: 1,
    path: [],
    wp: 0,
    progress: 0,
    slowUntil: 0,
    slowFactor: 1,
    alive: true,
    ...patch,
  };
}

/** Step in build phase until the wave starts itself, then fight it out. */
function runUntil(s: BastionState, done: (s: BastionState) => boolean, guard = 200_000) {
  let n = 0;
  while (!done(s) && n++ < guard) {
    if (s.phase === "build") startWave(s);
    step(s, 0.05);
  }
  return n;
}

describe("حصون الواحة — createGame", () => {
  it("starts each difficulty with its gold and lives, in the build phase", () => {
    const easy = createGame("easy");
    assert.equal(easy.gold, 300);
    assert.equal(easy.lives, 25);
    const normal = createGame("normal");
    assert.equal(normal.gold, 240);
    assert.equal(normal.lives, 20);
    const hard = createGame("hard");
    assert.equal(hard.gold, 220);
    assert.equal(hard.lives, 15);
    for (const s of [easy, normal, hard]) {
      assert.equal(s.phase, "build");
      assert.equal(s.wave, 0);
      assert.equal(s.intermission, INTERMISSION);
      assert.equal(s.towers.length, 0);
      assert.equal(s.enemies.length, 0);
      assert.equal(s.kills, 0);
      assert.equal(s.leaked, 0);
      assert.equal(s.earned, 0);
    }
  });
});

describe("حصون الواحة — placement", () => {
  it("places a tower, deducts its cost, and defaults to first-targeting", () => {
    const s = createGame("normal");
    const t = placeTower(s, "arrow", 5, 3);
    assert.ok(t);
    assert.equal(s.gold, 240 - TOWERS.arrow.cost);
    assert.equal(s.towers.length, 1);
    assert.equal(t.level, 1);
    assert.equal(t.mode, "first");
    assert.equal(t.invested, TOWERS.arrow.cost);
    assert.equal(canPlace(s, 6, 3), "ok");
  });

  it("refuses placement when gold is short, without charging", () => {
    const s = createGame("normal");
    s.gold = TOWERS.arrow.cost - 1;
    assert.equal(placeTower(s, "arrow", 5, 3), null);
    assert.equal(s.gold, TOWERS.arrow.cost - 1);
    assert.equal(s.towers.length, 0);
  });

  it("reserves the spawn and castle cells", () => {
    const s = createGame("normal");
    assert.equal(canPlace(s, SPAWN.x, SPAWN.y), "reserved");
    assert.equal(canPlace(s, CASTLE.x, CASTLE.y), "reserved");
    assert.equal(placeTower(s, "arrow", SPAWN.x, SPAWN.y), null);
    assert.equal(placeTower(s, "arrow", CASTLE.x, CASTLE.y), null);
  });

  it("rejects occupied and out-of-bounds cells", () => {
    const s = createGame("normal");
    assert.ok(placeTower(s, "arrow", 5, 3));
    assert.equal(canPlace(s, 5, 3), "occupied");
    assert.equal(placeTower(s, "cannon", 5, 3), null);
    assert.equal(canPlace(s, -1, 0), "bounds");
    assert.equal(canPlace(s, 12, 0), "bounds");
    assert.equal(canPlace(s, 0, -1), "bounds");
    assert.equal(canPlace(s, 0, 8), "bounds");
  });

  it("refuses the last gap of a wall: sealing the castle is rejected", () => {
    const s = createGame("normal");
    s.gold = 100_000;
    // Wall off column x=5 except the bottom cell (5,7).
    for (let y = 0; y < 7; y++) assert.ok(placeTower(s, "arrow", 5, y), `wall cell (5,${y})`);
    assert.equal(s.towers.length, 7);
    assert.equal(canPlace(s, 5, 7), "sealed");
    assert.equal(placeTower(s, "arrow", 5, 7), null);
    assert.equal(s.towers.length, 7);
  });
});

describe("حصون الواحة — repathing", () => {
  it("lengthens the enemy route when a tower blocks the direct way", () => {
    const s = createGame("normal");
    const before = currentPath(s);
    assert.equal(before.length, 12); // Manhattan distance spawn -> castle
    s.gold = 100_000;
    // Wall off column x=5 except the top cell (5,0): the route must climb.
    for (let y = 1; y < 8; y++) assert.ok(placeTower(s, "arrow", 5, y), `wall cell (5,${y})`);
    const after = currentPath(s);
    assert.ok(after.length > before.length, `${after.length} should exceed ${before.length}`);
    assert.equal(after.length, 18); // (5+3) up to the gap, then (6+4) down to the castle
    assert.ok(after.some((c) => c.x === 5 && c.y === 0), "route goes through the only gap");
    assert.deepEqual(after[after.length - 1], CASTLE);
  });
});

describe("حصون الواحة — targeting modes", () => {
  it("setTargetMode switches a real tower and rejects unknown ids", () => {
    const s = createGame("normal");
    const t = placeTower(s, "marksman", 4, 2)!;
    for (const mode of ["last", "strongest", "weakest", "first"] as const) {
      assert.equal(setTargetMode(s, t.id, mode), true);
      assert.equal(t.mode, mode);
    }
    assert.equal(setTargetMode(s, 999_999, "weakest"), false);
  });
});

describe("حصون الواحة — applyDamage", () => {
  it("armor soaks flat damage from non-piercing hits, down to a minimum of 1", () => {
    const s = createGame("normal");
    const armored = enemy({ kind: "armored", armor: 4, hp: 100 });
    assert.equal(applyDamage(s, armored, 7, false), false);
    assert.equal(armored.hp, 97); // 7 raw - 4 armor = 3 through
    const tickle = enemy({ kind: "armored", armor: 4, hp: 100 });
    assert.equal(applyDamage(s, tickle, 3, false), false);
    assert.equal(tickle.hp, 99); // never less than 1 per hit
  });

  it("piercing damage ignores armor entirely", () => {
    const s = createGame("normal");
    const armored = enemy({ kind: "armored", armor: 4, hp: 100 });
    assert.equal(applyDamage(s, armored, 7, true), false);
    assert.equal(armored.hp, 93);
  });

  it("the shield absorbs damage before the hull is touched", () => {
    const s = createGame("normal");
    const shielded = enemy({ kind: "shielded", hp: 55, shield: 50, maxShield: 50 });
    assert.equal(applyDamage(s, shielded, 30, false), false);
    assert.equal(shielded.shield, 20);
    assert.equal(shielded.hp, 55);
    assert.equal(applyDamage(s, shielded, 60, false), false);
    assert.equal(shielded.shield, 0);
    assert.equal(shielded.hp, 15); // 60 - 20 shield = 40 through, armor 0
  });

  it("a kill credits the bounty in gold and earned, and emits a kill event", () => {
    const s = createGame("normal");
    const goldBefore = s.gold;
    const doomed = enemy({ kind: "armored", hp: 5, bounty: 11 });
    assert.equal(applyDamage(s, doomed, 50, false), true);
    assert.equal(doomed.alive, false);
    assert.equal(s.kills, 1);
    assert.equal(s.gold, goldBefore + 11);
    assert.equal(s.earned, 11);
    const ev = s.events.find((e) => e.t === "kill");
    assert.ok(ev && ev.t === "kill");
    assert.equal(ev.kind, "armored");
    assert.equal(ev.bounty, 11);
    // A corpse cannot be killed twice or pay out twice.
    assert.equal(applyDamage(s, doomed, 50, false), false);
    assert.equal(s.kills, 1);
    assert.equal(s.gold, goldBefore + 11);
  });
});

describe("حصون الواحة — tower stats and frost slow", () => {
  it("scales damage, range and rate with level", () => {
    const l1 = towerStats("arrow", 1);
    const l2 = towerStats("arrow", 2);
    assert.ok(Math.abs(l2.damage - TOWERS.arrow.damage * 1.55) < 1e-9);
    assert.ok(l2.range > l1.range);
    assert.ok(l2.rate > l1.rate);
    assert.ok(towerStats("arrow", 3).damage > l2.damage);
  });

  it("frost slow grows with level, lengthens, and never exceeds the 0.7 cap", () => {
    assert.equal(TOWERS.frost.slowPct, 0.45);
    const f1 = towerStats("frost", 1);
    const f3 = towerStats("frost", MAX_LEVEL);
    assert.equal(f1.slowPct, 0.45);
    assert.ok(f3.slowPct > f1.slowPct);
    assert.ok(f3.slowSecs > f1.slowSecs);
    for (const kind of ["arrow", "cannon", "frost", "marksman"] as const) {
      for (let lvl = 1; lvl <= MAX_LEVEL; lvl++) {
        assert.ok(towerStats(kind, lvl).slowPct <= 0.7, `${kind} lvl ${lvl}`);
      }
    }
  });
});

describe("حصون الواحة — economy: upgrade and sell", () => {
  it("upgrades an arrow tower for 40, scaling its damage, and refuses past max level", () => {
    assert.equal(upgradeCost("arrow", 1), 40); // round(50 * 0.8)
    assert.equal(upgradeCost("arrow", 2), 63); // round(50 * 1.25)
    assert.equal(upgradeCost("arrow", MAX_LEVEL), 0);
    const s = createGame("normal");
    const t = placeTower(s, "arrow", 5, 3)!;
    assert.equal(upgradeTower(s, t.id), true);
    assert.equal(t.level, 2);
    assert.equal(s.gold, 240 - 50 - 40);
    assert.equal(t.invested, 90);
    assert.ok(Math.abs(towerStats(t.kind, t.level).damage - TOWERS.arrow.damage * 1.55) < 1e-9);
    assert.equal(upgradeTower(s, t.id), true);
    assert.equal(t.level, MAX_LEVEL);
    assert.equal(upgradeTower(s, t.id), false); // maxed
    assert.equal(upgradeTower(s, 999_999), false); // unknown tower
  });

  it("refuses an upgrade the player cannot afford", () => {
    const s = createGame("normal");
    const t = placeTower(s, "arrow", 5, 3)!;
    s.gold = upgradeCost("arrow", 1) - 1;
    assert.equal(upgradeTower(s, t.id), false);
    assert.equal(t.level, 1);
  });

  it("selling refunds 70% of everything invested and frees the cell", () => {
    const s = createGame("normal");
    const t = placeTower(s, "arrow", 5, 3)!;
    assert.equal(sellValue(t), 35); // floor(50 * 0.7)
    const goldBefore = s.gold;
    assert.equal(sellTower(s, t.id), true);
    assert.equal(s.gold, goldBefore + 35);
    assert.equal(s.towers.length, 0);
    assert.equal(canPlace(s, 5, 3), "ok");
    assert.equal(sellTower(s, t.id), false); // already gone
  });

  it("the sell refund is computed on the total invested, upgrades included", () => {
    const s = createGame("normal");
    const t = placeTower(s, "arrow", 5, 3)!;
    assert.equal(upgradeTower(s, t.id), true); // invested 50 + 40 = 90
    assert.equal(t.invested, 90);
    // 70% of 90 is exactly 63 (the engine multiplies before dividing, so
    // the IEEE-754 trap in 90 * 0.7 = 62.999… does not bite).
    assert.equal(sellValue(t), 63);
    const goldBefore = s.gold;
    assert.equal(sellTower(s, t.id), true);
    assert.equal(s.gold, goldBefore + sellValue(t));
  });
});

describe("حصون الواحة — waves, bonuses and clearing", () => {
  it("startWave pays the early-call bonus (the unused countdown, capped) and starts wave 1", () => {
    const s = createGame("normal");
    assert.equal(startWave(s), true);
    assert.equal(s.wave, 1);
    assert.equal(s.phase, "combat");
    assert.equal(s.gold, 240 + INTERMISSION); // full 25s countdown converts
    assert.equal(s.earned, INTERMISSION);
    assert.equal(enemiesLeft(s), buildWave(1, s.seed).length);
    const ev = s.events.find((e) => e.t === "waveStart");
    assert.ok(ev && ev.t === "waveStart");
    assert.equal(ev.wave, 1);
    assert.equal(ev.earlyBonus, INTERMISSION);
    assert.equal(startWave(s), false); // already fighting
  });

  it("caps the early bonus at the intermission length", () => {
    const s = createGame("normal");
    s.intermission = 999;
    assert.equal(startWave(s), true);
    const ev = s.events.find((e) => e.t === "waveStart");
    assert.ok(ev && ev.t === "waveStart");
    assert.equal(ev.earlyBonus, INTERMISSION);
  });

  it("a defended wave 1 clears, pays the wave-clear bonus, and returns to build", () => {
    const s = createGame("easy", 1);
    // Six arrow towers ringing the spawn approach: 6 * 50 = the full 300 gold.
    for (const [x, y] of [[1, 2], [1, 4], [2, 2], [2, 4], [3, 2], [3, 4]] as const) {
      assert.ok(placeTower(s, "arrow", x, y), `tower at (${x},${y})`);
    }
    assert.equal(s.gold, 0);
    assert.equal(startWave(s), true);
    const goldAfterStart = s.gold;
    let guard = 0;
    while (s.phase === "combat" && guard++ < 20_000) step(s, 0.05);
    assert.equal(s.phase, "build");
    assert.equal(s.wave, 1);
    assert.equal(s.intermission, INTERMISSION);
    assert.equal(s.kills, 8); // every wave-1 soldier died
    assert.equal(s.leaked, 0);
    const wc = s.events.find((e) => e.t === "waveClear");
    assert.ok(wc && wc.t === "waveClear");
    assert.equal(wc.wave, 1);
    // NOTE: the on-disk engine pays 22 + wave * 3 (= 25 for wave 1).
    assert.equal(wc.bonus, 25);
    assert.ok(s.gold >= goldAfterStart + wc.bonus, "bounties plus the clear bonus landed");
  });
});

describe("حصون الواحة — leaking and losing", () => {
  it("an undefended castle falls: lives drain to zero and the game is lost", () => {
    const s = createGame("normal", 1);
    runUntil(s, (st) => st.phase === "lost");
    assert.equal(s.phase, "lost");
    assert.equal(s.lives, 0);
    assert.ok(s.leaked > 0);
    assert.equal(s.leaked, 20); // 20 lives, every early enemy costs exactly 1
    assert.ok(s.events.some((e) => e.t === "leak"));
    assert.ok(s.events.some((e) => e.t === "lost"));
    // A finished game is frozen: no more waves, no more time.
    assert.equal(startWave(s), false);
    const t = s.time;
    step(s, 0.05);
    assert.equal(s.time, t);
  });
});

describe("حصون الواحة — score", () => {
  it("scoreOf grows with bonuses, waves and kills", () => {
    const s = createGame("normal");
    assert.equal(scoreOf(s), 0);
    assert.equal(startWave(s), true);
    const afterStart = scoreOf(s);
    assert.equal(afterStart, INTERMISSION + 25); // earned 25 + wave 1 * 25
    const victim = enemy({ hp: 1, bounty: 6 });
    assert.equal(applyDamage(s, victim, 10, false), true);
    assert.ok(scoreOf(s) > afterStart);
    assert.equal(scoreOf(s), afterStart + 6 + 5); // bounty earned + 5 per kill
  });
});

describe("حصون الواحة — simulate (built-in autopilot)", () => {
  it("terminates on easy for seeds 1..3, and at least one run reaches wave 10+", () => {
    const runs = [1, 2, 3].map((seed) => simulate("easy", seed));
    for (const s of runs) {
      assert.ok(s.phase === "won" || s.phase === "lost", `unterminated: ${s.phase}`);
    }
    assert.ok(
      runs.some((s) => s.phase === "won" || s.wave >= 10),
      "expected at least one easy seed to reach wave 10 or win",
    );
  });

  it("terminates on normal too", () => {
    const s = simulate("normal", 1);
    assert.ok(s.phase === "won" || s.phase === "lost", `unterminated: ${s.phase}`);
    assert.ok(s.wave >= 1);
  });
});
