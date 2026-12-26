import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ARMY_CAP, LEVELS, applyOp, endlessStage, op, opLabel, type EntitySpec, type LevelSpec } from "./levels.ts";
import {
  RUN_SPEED,
  VOLLEY_CD,
  bandProximity,
  createGame,
  fireLosses,
  maxArmyX,
  runSpeed,
  simulate,
  startArmy,
  step,
  steer,
  tryVolley,
} from "./engine.ts";
import { buyUpgrade, emptySave, parseSave, upgradeCost } from "./save.ts";

const BASE = { start: 0, rate: 0, income: 0 };

describe("جيش الواحة — gates", () => {
  it("parses and labels ops with Western digits", () => {
    assert.deepEqual(op("+5"), { kind: "add", v: 5 });
    assert.deepEqual(op("−10"), { kind: "sub", v: 10 });
    assert.deepEqual(op("×2"), { kind: "mul", v: 2 });
    assert.deepEqual(op("÷2"), { kind: "div", v: 2 });
    assert.equal(opLabel(op("x3")), "×3");
    assert.match(opLabel(op("-12")), /^[−+×÷][0-9]+$/);
  });
  it("applies ops, never below zero, never above the cap", () => {
    assert.equal(applyOp(10, op("+5")), 15);
    assert.equal(applyOp(3, op("-10")), 0);
    assert.equal(applyOp(7, op("/2")), 4);
    assert.equal(applyOp(800, op("x3")), ARMY_CAP);
  });
});

describe("جيش الواحة — levels", () => {
  it("has thirty levels, longer later tracks, and a boss on each", () => {
    assert.equal(LEVELS.length, 30);
    assert.ok(LEVELS[29].length > LEVELS[0].length);
    for (let i = 1; i < 10; i++) assert.ok(LEVELS[i].boss.hp > LEVELS[i - 1].boss.hp);
    for (const L of LEVELS) {
      assert.ok(L.boss.hp > 0 && (L.boss.kind === "chief" || L.boss.kind === "fort"));
      for (const e of L.entities) assert.ok(e.at > 20 && e.at < L.length, `${L.id}`);
    }
    assert.ok(LEVELS.slice(15).some((level) => level.entities.some((e) => e.type === "blade" || e.type === "wall" || e.type === "pit")));
  });
  it("every level is winnable with no upgrades by good play", () => {
    for (const L of LEVELS) {
      const s = simulate(L, BASE, 1);
      assert.equal(s.phase, "won", `level ${L.id} should be winnable`);
      assert.ok(s.army.n > 0);
    }
  });
  it("choices matter: always picking the worse gate loses from level 2 on", () => {
    for (const L of LEVELS.slice(1, 10)) assert.equal(simulate(L, BASE, 0).phase, "lost", `level ${L.id}`);
  });
  it("later levels are winnable with care and lost by a greedy multiply", () => {
    for (const L of LEVELS.filter((level) => level.id >= 20)) {
      assert.equal(simulate(L, BASE, 1).phase, "won", `careful ${L.id}`);
      assert.equal(simulate(L, BASE, 0.5).phase, "lost", `greedy ${L.id}`);
    }
  });
  it("endless stages are deterministic and get harder", () => {
    assert.deepEqual(endlessStage(3, 100), endlessStage(3, 100));
    assert.ok(endlessStage(12, 300).boss.hp > endlessStage(2, 300).boss.hp);
  });
});

describe("جيش الواحة — engine", () => {
  it("starts with the upgraded army size", () => {
    assert.equal(startArmy(BASE), 4);
    assert.equal(createGame(LEVELS[0], { ...BASE, start: 3 }).army.n, 10);
  });
  it("steering is clamped to the bridge", () => {
    const s = createGame(LEVELS[0], BASE);
    steer(s, 99);
    assert.ok(s.army.targetX <= maxArmyX(s.army.n));
  });
  it("fire only burns soldiers standing in it", () => {
    assert.equal(fireLosses(10, 4, -1), 0);
    assert.ok(fireLosses(10, -3, -1) > 5);
  });
  it("crossing a gate changes the army and emits an event", () => {
    const s = createGame(LEVELS[0], BASE);
    steer(s, -3);
    const seen: string[] = [];
    for (let i = 0; i < 60 * 5; i++) {
      step(s, 1 / 60);
      for (const e of s.events) seen.push(e.t);
      s.events.length = 0;
    }
    assert.ok(seen.includes("gate"));
    assert.equal(s.army.n, 10); // 4 + 6 on the left gate
  });
});

describe("جيش الواحة — volley, combo, score, pace", () => {
  const lvl = (entities: EntitySpec[], length = 200, pace?: number): LevelSpec => ({
    id: 900,
    name: "اختبار",
    length,
    boss: { hp: 1, slam: 1, every: 3, kind: "chief" },
    entities,
    ...(pace !== undefined ? { pace } : {}),
  });
  const runUntil = (s: ReturnType<typeof createGame>, done: () => boolean, seconds = 30) => {
    let guard = 0;
    while (!done() && guard++ < 60 * seconds) step(s, 1 / 60);
  };

  it("volley hits a target in extended range, consumes cooldown, and refuses a second shot", () => {
    const s = createGame(lvl([{ type: "enemy", at: 35, count: 10, x: 0 }]), BASE, { n: 50, stacks: 0 });
    assert.equal(tryVolley(s), true);
    assert.equal(s.volleyCd, VOLLEY_CD);
    assert.equal(s.enemies[0].count, 0); // volleyDamage 24 ≥ 10
    assert.equal(s.enemies[0].dead, true);
    assert.ok(s.events.some((e) => e.t === "volley"));
    assert.equal(tryVolley(s), false); // still on cooldown
  });

  it("volley with nothing in reach returns false and keeps the cooldown ready", () => {
    const s = createGame(lvl([{ type: "enemy", at: 150, count: 10, x: 0 }], 300), BASE, { n: 50, stacks: 0 });
    assert.equal(tryVolley(s), false);
    assert.equal(s.volleyCd, 0);
  });

  it("kills build score and raise the combo multiplier", () => {
    const s = createGame(lvl([{ type: "enemy", at: 50, count: 30, x: 0 }]), BASE, { n: 200, stacks: 0 });
    steer(s, 0);
    runUntil(s, () => s.enemies[0].dead, 20);
    assert.equal(s.enemies[0].dead, true);
    assert.ok(s.combo >= 2, `combo ${s.combo}`);
    assert.ok(s.score >= 300, `score ${s.score}`);
  });

  it("army losses in a fire reset the combo to 1", () => {
    const s = createGame(
      lvl([
        { type: "enemy", at: 50, count: 40, x: 0 },
        { type: "fire", at: 85, side: 0, len: 10 },
      ]),
      BASE,
      { n: 200, stacks: 0 },
    );
    steer(s, 0);
    let bestCombo = 1;
    let guard = 0;
    while (!s.fires[0].done && guard++ < 60 * 30) {
      if (s.combo > bestCombo) bestCombo = s.combo;
      step(s, 1 / 60);
      s.events.length = 0;
    }
    assert.equal(s.fires[0].done, true);
    assert.ok(bestCombo >= 2, `combo before the fire reached ${bestCombo}`);
    assert.ok(s.army.n < 200 && s.army.n > 0, `army ${s.army.n} survived with losses`);
    assert.equal(s.combo, 1);
  });

  it("threading just past a fire band earns a near-miss; standing far away does not", () => {
    const near = createGame(lvl([{ type: "fire", at: 60, side: -1, len: 10 }]), BASE, { n: 4, stacks: 0 });
    steer(near, 0.9); // closest shown slot sits ~1.02 m from the band edge, nobody inside
    const kinds: string[] = [];
    let guard = 0;
    while (!near.fires[0].done && guard++ < 60 * 30) {
      step(near, 1 / 60);
      for (const e of near.events) kinds.push(e.t);
      near.events.length = 0;
    }
    assert.equal(near.fires[0].done, true);
    assert.equal(near.army.n, 4); // cleared the band untouched
    assert.ok(kinds.includes("nearMiss"));
    assert.equal(near.nearMisses, 1);
    assert.ok(near.score >= 50);

    const far = createGame(lvl([{ type: "fire", at: 60, side: -1, len: 10 }]), BASE, { n: 4, stacks: 0 });
    steer(far, 4);
    runUntil(far, () => far.fires[0].done);
    far.events.length = 0;
    assert.equal(far.nearMisses, 0);
  });

  it("runSpeed follows pace at the start and ramps up late in the level", () => {
    const s = createGame(lvl([], 200, 1.3), BASE);
    s.army.dist = 0;
    assert.equal(runSpeed(s), RUN_SPEED * 1.3);
    const early = runSpeed(s);
    s.army.dist = 0.9 * s.level.length;
    assert.ok(runSpeed(s) > early, `${runSpeed(s)} > ${early}`);
  });

  it("bandProximity is 0 inside the band and large far away", () => {
    assert.equal(bandProximity(10, -3, -1), 0);
    assert.ok(bandProximity(10, 4, -1) > 2);
  });
});

describe("جيش الواحة — tension and enemy kinds", () => {
  const lvl = (entities: EntitySpec[], length = 300): LevelSpec => ({
    id: 901,
    name: "اختبار",
    length,
    boss: { hp: 1, slam: 1, every: 3, kind: "chief" },
    entities,
  });
  /** No steering, no volley — the army just runs down the middle. */
  const idle = (level: LevelSpec) => {
    const s = createGame(level, BASE);
    let guard = 0;
    while (s.phase !== "won" && s.phase !== "lost" && guard++ < 60 * 400) {
      step(s, 1 / 60);
      s.events.length = 0;
    }
    return s;
  };

  it("an idle player loses from the very first levels", () => {
    for (const L of LEVELS.slice(0, 3)) {
      const s = idle(L);
      assert.equal(s.phase, "lost", `idle should lose level ${L.id}`);
      assert.ok(s.army.dist < L.length, `idle should die on the road in level ${L.id}`);
    }
  });

  it("the new mechanics are on the track: swift, shield, hunter, shifting gates", () => {
    const kinds = new Set<string>();
    let shifting = 0;
    for (const L of LEVELS) {
      for (const e of L.entities) {
        if (e.type === "enemy") kinds.add(e.kind ?? "mob");
        if (e.type === "gates" && e.shift) shifting++;
      }
    }
    for (const k of ["swift", "shield", "hunter"]) assert.ok(kinds.has(k), `missing ${k}`);
    assert.ok(shifting >= 5, `only ${shifting} shifting gates`);
    assert.equal(LEVELS[0].entities.some((e) => e.type === "enemy" && e.kind === "swift"), true);
  });

  it("swift raiders close the gap much faster than mobs", () => {
    const run = (kind: "mob" | "swift") => {
      const s = createGame(lvl([{ type: "enemy", at: 40, count: 500, x: 0, kind }]), BASE);
      for (let i = 0; i < 60; i++) step(s, 1 / 60);
      return s.enemies[0].at;
    };
    assert.ok(run("swift") < run("mob") - 2.5, "swift should gain several metres in a second");
  });

  it("shield enemies soak arrow damage: a volley kills far fewer of them", () => {
    const volleyed = (kind: "mob" | "shield") => {
      const s = createGame(lvl([{ type: "enemy", at: 35, count: 30, x: 0, kind }]), BASE, { n: 50, stacks: 0 });
      assert.equal(tryVolley(s), true);
      return s.enemies[0].count;
    };
    assert.equal(volleyed("mob"), 6); // 24 damage
    assert.equal(volleyed("shield"), 20); // 24 × 0.45 → 10 kills
  });

  it("hunters drift sideways toward wherever the army stands", () => {
    const s = createGame(lvl([{ type: "enemy", at: 40, count: 500, x: -3, kind: "hunter" }]), BASE);
    for (let i = 0; i < 60; i++) {
      steer(s, 2.5);
      step(s, 1 / 60);
    }
    assert.ok(s.enemies[0].x > -1.2, `hunter x ${s.enemies[0].x} should have tracked right`);
  });

  it("shifting gates swap sides on a timer, then lock as the army arrives", () => {
    const s = createGame(
      lvl([{ type: "gates", at: 60, left: op("+9"), right: op("−3"), shift: 0.5 }]),
      BASE,
    );
    const g = s.gates[0];
    assert.equal(g.left?.v, 9);
    for (let i = 0; i < 33; i++) step(s, 1 / 60); // ≈0.55 s: one swap
    assert.equal(g.left?.v, 3, "sides should have swapped");
    assert.equal(g.right?.v, 9);
    s.army.dist = 50; // 10 m out — inside the lock distance
    const lockedLeft = g.left?.v;
    for (let i = 0; i < 90; i++) step(s, 1 / 60);
    assert.equal(g.left?.v, lockedLeft, "no swaps once locked");
  });
});

describe("جيش الواحة — save", () => {  it("parses junk safely and clamps values", () => {
    assert.deepEqual(parseSave("{bad"), emptySave());
    const s = parseSave(JSON.stringify({ coins: -5, unlocked: 99, upgrades: { start: 999 } }));
    assert.equal(s.coins, 0);
    assert.equal(s.unlocked, 31);
    assert.equal(s.upgrades.start, 20);
  });
  it("buys upgrades only when affordable", () => {
    const s = { ...emptySave(), coins: upgradeCost("start", 0) };
    assert.equal(buyUpgrade({ ...s, coins: 0 }, "start"), null);
    const b = buyUpgrade(s, "start")!;
    assert.equal(b.upgrades.start, 1);
    assert.equal(b.coins, 0);
  });
});
