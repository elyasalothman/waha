/**
 * جيش الواحة — pure, deterministic simulation. No DOM, no three.js.
 * The renderer reads `state` each frame and drains `events`.
 */
import { ARMY_CAP, applyOp, isGood, type BossSpec, type EnemyKind, type EntitySpec, type GateOp, type LevelSpec, type Side } from "./levels.ts";

export const LANE = 5; // half width in metres
export const RUN_SPEED = 13;
export const RANGE = 30;
export const VISIBLE_CAP = 260;
export const BOSS_GAP = 17; // boss stands this far beyond the stop line

/** How fast each enemy kind marches toward the army (m/s). */
export const MARCH: Record<EnemyKind, number> = { mob: 3.2, swift: 6.8, shield: 2.6, hunter: 3.8 };
/** Sideways tracking speed of a hunter (m/s) — it walks toward the army's x. */
export const HUNTER_DRIFT = 2.4;
/** Fraction of arrow/volley damage an armoured (shield) enemy takes. */
export const SHIELD_RANGED = 0.45;

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const SPACING = 0.42;

/** Sunflower formation slot i, relative to the army centre (x, back-offset). */
export function slot(i: number): { x: number; z: number } {
  const r = SPACING * Math.sqrt(i + 0.5);
  const a = i * GOLDEN;
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

export function formationRadius(n: number): number {
  return SPACING * Math.sqrt(Math.min(n, VISIBLE_CAP) + 0.5) + 0.35;
}

/** Horizontal squeeze so a big army still fits between the parapets. */
export function squeeze(n: number, armyX: number): number {
  const r = formationRadius(n);
  const room = LANE - 0.35 - Math.abs(armyX);
  return r > room ? Math.max(0.35, room / r) : 1;
}

export function maxArmyX(n: number): number {
  return Math.max(1.4, LANE - 0.45 - formationRadius(n) * 0.6);
}

export function fireBand(side: Side): [number, number] {
  if (side === 0) return [-1.4, 1.4];
  return side < 0 ? [-LANE, -0.5] : [0.5, LANE];
}

export type Upgrades = { start: number; rate: number; income: number };

export type RtGate = { id: number; at: number; left?: GateOp; right?: GateOp; used: boolean; picked?: -1 | 1; swap: number; swapT: number };
export type RtGrow = { id: number; at: number; side: -1 | 1; value: number; hp: number; acc: number; max: number; used: boolean };
export type RtEnemy = { id: number; at: number; count: number; start: number; x: number; kind: EnemyKind; awake: boolean; dead: boolean };
export type RtBow = { id: number; at: number; side: Side; taken: boolean };
export type RtFire = { id: number; at: number; side: Side; len: number; done: boolean };
export type HazardKind = "blade" | "wall" | "pit";
export type RtHazard = { id: number; at: number; side: Side; kind: HazardKind; done: boolean };

export type GameEvent =
  | { t: "gate"; id: number; side: -1 | 1; good: boolean; before: number; after: number }
  | { t: "gateShift"; id: number }
  | { t: "grow"; id: number; value: number }
  | { t: "growHit"; id: number; value: number }
  | { t: "enemyKilled"; id: number; n: number }
  | { t: "armyKilled"; n: number; reason: "clash" | "fire" | "slam" | HazardKind }
  | { t: "hazard"; id: number; kind: HazardKind; killed: number }
  | { t: "clashStart"; id: number }
  | { t: "clashEnd"; id: number; won: boolean }
  | { t: "bow"; id: number; stacks: number }
  | { t: "fire"; id: number; killed: number }
  | { t: "shoot"; n: number; tx: number; tdist: number; kind: "enemy" | "grow" | "boss" }
  | { t: "bossArrive" }
  | { t: "bossHit"; dmg: number }
  | { t: "slam"; killed: number }
  | { t: "volley"; n: number; tx: number; tdist: number; kind: "enemy" | "grow" | "boss" }
  | { t: "nearMiss"; kind: "fire" | HazardKind; bonus: number }
  | { t: "comboUp"; combo: number }
  | { t: "comboLost" }
  | { t: "won" }
  | { t: "lost" };

export type Phase = "run" | "clash" | "boss" | "won" | "lost";

export type GameState = {
  level: LevelSpec;
  phase: Phase;
  time: number;
  army: { n: number; x: number; targetX: number; dist: number; stacks: number; peak: number };
  gates: RtGate[];
  grows: RtGrow[];
  enemies: RtEnemy[];
  bows: RtBow[];
  fires: RtFire[];
  hazards: RtHazard[];
  boss: { spec: BossSpec; hp: number; max: number; timer: number; arrived: boolean; at: number };
  clashWith: number | null;
  shotAcc: number;
  clashAcc: number;
  dmgAcc: number;
  killed: number;
  score: number;
  comboHeat: number;
  combo: number;
  bestCombo: number;
  nearMisses: number;
  volleyCd: number;
  events: GameEvent[];
  rateMult: number;
};

export function startArmy(u: Upgrades): number {
  return 4 + 2 * u.start;
}

export function rateMultFor(u: Upgrades): number {
  return 1 + 0.1 * u.rate;
}

export function createGame(level: LevelSpec, u: Upgrades, carry?: { n: number; stacks: number }): GameState {
  let id = 0;
  const gates: RtGate[] = [];
  const grows: RtGrow[] = [];
  const enemies: RtEnemy[] = [];
  const bows: RtBow[] = [];
  const fires: RtFire[] = [];
  const hazards: RtHazard[] = [];
  for (const e of level.entities as EntitySpec[]) {
    id++;
    if (e.type === "gates") gates.push({ id, at: e.at, left: e.left, right: e.right, used: false, swap: e.shift ?? 0, swapT: 0 });
    else if (e.type === "gate")
      gates.push({ id, at: e.at, [e.side < 0 ? "left" : "right"]: e.op, used: false, swap: 0, swapT: 0 } as RtGate);
    else if (e.type === "grow")
      grows.push({ id, at: e.at, side: e.side, value: e.start, hp: e.hp, acc: 0, max: e.max, used: false });
    else if (e.type === "enemy")
      enemies.push({ id, at: e.at, count: e.count, start: e.count, x: e.x, kind: e.kind ?? "mob", awake: false, dead: false });
    else if (e.type === "bow") bows.push({ id, at: e.at, side: e.side, taken: false });
    else if (e.type === "fire") fires.push({ id, at: e.at, side: e.side, len: e.len, done: false });
    else if (e.type === "blade" || e.type === "wall" || e.type === "pit")
      hazards.push({ id, at: e.at, side: e.side, kind: e.type, done: false });
  }
  const n = carry?.n ?? startArmy(u);
  return {
    level,
    phase: "run",
    time: 0,
    army: { n, x: 0, targetX: 0, dist: 0, stacks: carry?.stacks ?? 0, peak: n },
    gates,
    grows,
    enemies,
    bows,
    fires,
    hazards,
    boss: { spec: level.boss, hp: level.boss.hp, max: level.boss.hp, timer: 1.4, arrived: false, at: level.length + BOSS_GAP },
    clashWith: null,
    shotAcc: 0,
    clashAcc: 0,
    dmgAcc: 0,
    killed: 0,
    score: 0,
    comboHeat: 0,
    combo: 1,
    bestCombo: 1,
    nearMisses: 0,
    volleyCd: 0,
    events: [],
    rateMult: rateMultFor(u),
  };
}

/** Current run speed: level pace, plus a ramp over the last three quarters. */
export function runSpeed(s: GameState): number {
  const ramp = Math.max(0, Math.min(1, (s.army.dist / s.level.length - 0.25) / 0.75));
  return RUN_SPEED * (s.level.pace ?? 1) * (1 + 0.22 * ramp);
}

/** Shots per second for the whole army (the back rows can only lob a few). */
export function shotsPerSecond(s: GameState): number {
  const n = s.army.n;
  const eff = Math.min(n, 110) + 0.35 * Math.max(0, n - 110);
  return eff * 1.35 * s.rateMult * (1 + 0.35 * s.army.stacks);
}

export function damagePerShot(s: GameState): number {
  return 1 + 0.5 * s.army.stacks;
}

export function steer(s: GameState, x: number) {
  const m = maxArmyX(s.army.n);
  s.army.targetX = Math.max(-m, Math.min(m, x));
}

/** Score kills and feed the combo heat; crossing a tier raises the multiplier. */
function awardKills(s: GameState, k: number) {
  if (k <= 0) return;
  s.score += 10 * k * s.combo;
  s.comboHeat += k;
  const tier = 1 + Math.min(4, Math.floor(s.comboHeat / 10));
  if (tier > s.combo) {
    s.combo = tier;
    s.bestCombo = Math.max(s.bestCombo, tier);
    s.events.push({ t: "comboUp", combo: tier });
  } else {
    s.combo = tier;
  }
}

function kill(s: GameState, n: number, reason: "clash" | "fire" | "slam" | HazardKind) {
  if (!Number.isFinite(n)) return;
  const k = Math.min(s.army.n, Math.max(0, Math.round(n)));
  if (k <= 0) return;
  if (s.combo > 1) s.events.push({ t: "comboLost" });
  s.comboHeat = 0;
  s.combo = 1;
  s.army.n -= k;
  s.events.push({ t: "armyKilled", n: k, reason });
}

function setN(s: GameState, n: number) {
  s.army.n = n;
  if (n > s.army.peak) s.army.peak = n;
}

/** Advance the simulation by dt seconds. */
export function step(s: GameState, dt: number) {
  if (s.phase === "won" || s.phase === "lost") return;
  dt = Math.min(dt, 0.05);
  s.time += dt;
  const a = s.army;

  // combo heat cools off (silently — no event on decay); volley recharges
  s.comboHeat = Math.max(0, s.comboHeat - 4 * dt);
  s.combo = 1 + Math.min(4, Math.floor(s.comboHeat / 10));
  s.volleyCd = Math.max(0, s.volleyCd - dt);

  // steering: ease toward target
  const maxX = maxArmyX(a.n);
  a.targetX = Math.max(-maxX, Math.min(maxX, a.targetX));
  a.x += (a.targetX - a.x) * Math.min(1, dt * 12);

  // enemies wake and march — each kind at its own speed; hunters also track
  for (const e of s.enemies) {
    if (e.dead) continue;
    if (!e.awake && e.at - a.dist < 46) e.awake = true;
    if (e.awake && s.clashWith !== e.id && s.phase === "run") {
      e.at -= MARCH[e.kind] * dt;
      if (e.kind === "hunter") {
        const dx = a.x - e.x;
        const stepX = Math.max(-HUNTER_DRIFT * dt, Math.min(HUNTER_DRIFT * dt, dx));
        e.x = Math.max(-3.6, Math.min(3.6, e.x + stepX));
      }
    }
  }

  // shifting gates swap their two sides on a timer while they approach —
  // but lock once the army is close (14 m), so the final choice is readable
  // and a well-timed run is never robbed at the crossing instant
  for (const g of s.gates) {
    if (g.used || g.swap <= 0 || !g.left || !g.right) continue;
    const ahead = g.at - a.dist;
    if (ahead <= 14 || ahead > 70) continue;
    g.swapT += dt;
    if (g.swapT >= g.swap) {
      g.swapT -= g.swap;
      const l = g.left;
      g.left = g.right;
      g.right = l;
      s.events.push({ t: "gateShift", id: g.id });
    }
  }

  // movement
  const stopLine = s.level.length;
  if (s.phase === "run") {
    let speed = runSpeed(s);
    const next = a.dist + speed * dt;
    // clash detection: enemy front within formation radius
    const r = formationRadius(a.n);
    for (const e of s.enemies) {
      if (e.dead) continue;
      const er = formationRadius(e.count);
      if (e.at - er - (next + r * 0.6) <= 0) {
        s.phase = "clash";
        s.clashWith = e.id;
        s.events.push({ t: "clashStart", id: e.id });
        speed = 0;
        break;
      }
    }
    if (s.phase === "run") {
      const prev = a.dist;
      a.dist = Math.min(next, stopLine);
      crossings(s, prev, a.dist);
      if (a.dist >= stopLine && s.phase === "run" && a.n > 0) {
        s.phase = "boss";
        s.boss.arrived = true;
        s.events.push({ t: "bossArrive" });
      }
    }
  }

  // shooting
  shoot(s, dt);

  // clash resolution
  if (s.phase === "clash" && s.clashWith != null) {
    const e = s.enemies.find((x) => x.id === s.clashWith)!;
    if (!e.dead) {
      const rate = 14 + 1.1 * Math.min(a.n, e.count);
      s.clashAcc += rate * dt;
      const hit = Math.min(Math.floor(s.clashAcc), e.count, a.n);
      if (hit > 0) {
        s.clashAcc -= hit;
        e.count -= hit;
        s.killed += hit;
        awardKills(s, hit);
        s.events.push({ t: "enemyKilled", id: e.id, n: hit });
        kill(s, hit, "clash");
      }
    }
    if (e.count <= 0) {
      e.dead = true;
      s.events.push({ t: "clashEnd", id: e.id, won: a.n > 0 });
      s.clashWith = null;
      if (a.n > 0) s.phase = "run";
    }
  }

  // boss fight
  if (s.phase === "boss") {
    const b = s.boss;
    b.timer -= dt;
    if (b.timer <= 0 && b.hp > 0) {
      b.timer = b.spec.every;
      const killed = Math.min(a.n, b.spec.slam);
      kill(s, killed, "slam");
      s.events.push({ t: "slam", killed });
    }
    if (b.hp <= 0) {
      s.score += 500 * s.combo;
      s.phase = "won";
      s.events.push({ t: "won" });
    }
  }

  if (a.n <= 0 && s.phase !== "won") {
    a.n = 0;
    s.phase = "lost";
    s.events.push({ t: "lost" });
  }
}

function crossings(s: GameState, prev: number, now: number) {
  const a = s.army;
  for (const g of s.gates) {
    if (g.used || g.at > now || g.at < prev) continue;
    g.used = true;
    const side: -1 | 1 = a.x < 0 ? -1 : 1;
    const o = side < 0 ? g.left : g.right;
    if (!o) continue; // walked past the empty side of a single gate
    g.picked = side;
    const before = a.n;
    setN(s, applyOp(a.n, o));
    if (a.n > before) s.score += 30 * s.combo;
    s.events.push({ t: "gate", id: g.id, side, good: isGood(o), before, after: a.n });
  }
  for (const w of s.grows) {
    if (w.used || w.at > now || w.at < prev) continue;
    w.used = true;
    const side: -1 | 1 = a.x < 0 ? -1 : 1;
    if (side !== w.side) continue;
    const before = a.n;
    setN(s, Math.min(ARMY_CAP, a.n + w.value));
    s.score += 20 * s.combo;
    s.events.push({ t: "gate", id: w.id, side, good: true, before, after: a.n });
  }
  for (const b of s.bows) {
    if (b.taken || b.at > now || b.at < prev) continue;
    const bx = b.side * 2.6;
    if (Math.abs(a.x - bx) <= 1.6 + formationRadius(a.n) * 0.5) {
      b.taken = true;
      a.stacks = Math.min(3, a.stacks + 1);
      s.score += 40 * s.combo;
      s.events.push({ t: "bow", id: b.id, stacks: a.stacks });
    }
  }
  for (const f of s.fires) {
    if (f.done || f.at > now || f.at < prev) continue;
    f.done = true;
    const killed = fireLosses(a.n, a.x, f.side);
    if (killed === 0 && bandProximity(a.n, a.x, f.side) <= 1.1) {
      const bonus = 50 * s.combo;
      s.score += bonus;
      s.nearMisses++;
      s.events.push({ t: "nearMiss", kind: "fire", bonus });
    }
    kill(s, killed, "fire");
    s.events.push({ t: "fire", id: f.id, killed });
  }
  for (const h of s.hazards) {
    if (h.done || h.at > now || h.at < prev) continue;
    h.done = true;
    const killed = hazardLosses(a.n, a.x, h.side);
    if (killed === 0 && bandProximity(a.n, a.x, h.side) <= 1.1) {
      const bonus = 50 * s.combo;
      s.score += bonus;
      s.nearMisses++;
      s.events.push({ t: "nearMiss", kind: h.kind, bonus });
    }
    kill(s, killed, h.kind);
    s.events.push({ t: "hazard", id: h.id, kind: h.kind, killed });
  }
}

/** How many soldiers of an army of n centred at x stand inside a fire band. */
export function fireLosses(n: number, x: number, side: Side): number {
  if (!(n > 0)) return 0;
  const [lo, hi] = fireBand(side);
  const shown = Math.min(n, VISIBLE_CAP);
  const sq = squeeze(n, x);
  let inside = 0;
  for (let i = 0; i < shown; i++) {
    const px = x + slot(i).x * sq;
    if (px >= lo && px <= hi) inside++;
  }
  return Math.round((inside / shown) * n);
}

/** Soldiers cut by a blade, wall, or pit when the army stands at x. */
export function hazardLosses(n: number, x: number, side: Side): number {
  return fireLosses(n, x, side);
}

/**
 * Closest distance from any shown soldier's world x to the fire band for
 * `side` (0 when a soldier stands inside it). Mirrors fireLosses' geometry.
 */
export function bandProximity(n: number, x: number, side: Side): number {
  if (!(n > 0)) return Infinity;
  const [lo, hi] = fireBand(side);
  const shown = Math.min(n, VISIBLE_CAP);
  const sq = squeeze(n, x);
  let best = Infinity;
  for (let i = 0; i < shown; i++) {
    const px = x + slot(i).x * sq;
    const d = px < lo ? lo - px : px > hi ? px - hi : 0;
    if (d < best) best = d;
  }
  return best;
}

function sideSurvival(s: GameState, side: -1 | 1, from: number, until: number): number {
  let keep = 1;
  for (const h of s.hazards) {
    if (h.done || h.at < from || h.at > until) continue;
    if (h.side !== 0 && h.side !== side) continue;
    const stand = h.side === 0 ? 0 : side * 3;
    const loss = hazardLosses(100, stand, h.side);
    keep *= 1 - loss / 100;
  }
  return keep;
}

type Target = { kind: "enemy" | "grow" | "boss"; dist: number; x: number; ref: RtEnemy | RtGrow | null };

/** Shared target priority for shoot() and tryVolley(): nearest living enemy,
 * else a grow on the army's side below max, else the boss during its phase. */
function pickTarget(s: GameState, range: number): Target | null {
  const a = s.army;
  let target: Target | null = null;
  let best = Infinity;
  for (const e of s.enemies) {
    if (e.dead) continue;
    const d = e.at - a.dist;
    if (d > -2 && d < range && d < best) {
      best = d;
      target = { kind: "enemy", dist: e.at, x: e.x, ref: e };
    }
  }
  if (!target) {
    const side: -1 | 1 = a.x < 0 ? -1 : 1;
    for (const w of s.grows) {
      if (w.used || w.side !== side || w.value >= w.max) continue;
      const d = w.at - a.dist;
      if (d > 2 && d < range && d < best) {
        best = d;
        target = { kind: "grow", dist: w.at, x: w.side * 2.5, ref: w };
      }
    }
  }
  if (!target && s.boss.hp > 0 && s.phase === "boss") {
    target = { kind: "boss", dist: s.boss.at, x: 0, ref: null };
  }
  return target;
}

function shoot(s: GameState, dt: number) {
  const a = s.army;
  if (a.n <= 0) return;
  const target = pickTarget(s, RANGE);
  if (!target) {
    s.shotAcc = 0;
    return;
  }
  s.shotAcc += shotsPerSecond(s) * dt;
  const shots = Math.floor(s.shotAcc);
  if (shots <= 0) return;
  s.shotAcc -= shots;
  let dmg = shots * damagePerShot(s);
  if (target.kind === "enemy" && (target.ref as RtEnemy).kind === "shield") dmg *= SHIELD_RANGED;
  s.events.push({ t: "shoot", n: shots, tx: target.x, tdist: target.dist, kind: target.kind });
  if (target.kind === "enemy") {
    const e = target.ref as RtEnemy;
    s.dmgAcc += dmg;
    const k = Math.min(e.count, Math.floor(s.dmgAcc));
    s.dmgAcc -= k;
    if (k > 0) {
      e.count -= k;
      s.killed += k;
      awardKills(s, k);
      s.events.push({ t: "enemyKilled", id: e.id, n: k });
    }
    if (e.count <= 0 && !e.dead) {
      e.dead = true;
      if (s.clashWith === e.id) {
        s.clashWith = null;
        s.events.push({ t: "clashEnd", id: e.id, won: true });
        if (s.phase === "clash") s.phase = "run";
      }
    }
  } else if (target.kind === "grow") {
    const w = target.ref as RtGrow;
    w.acc += dmg;
    let grew = false;
    while (w.acc >= w.hp && w.value < w.max) {
      w.acc -= w.hp;
      w.value++;
      grew = true;
    }
    if (grew) s.events.push({ t: "grow", id: w.id, value: w.value });
    else s.events.push({ t: "growHit", id: w.id, value: w.value });
  } else {
    s.boss.hp = Math.max(0, s.boss.hp - dmg);
    s.score += Math.floor(dmg);
    s.events.push({ t: "bossHit", dmg });
  }
}

export const VOLLEY_CD = 5;

/** Damage of one volley: a burst that scales with bows and army size. */
export function volleyDamage(s: GameState): number {
  return (16 + 10 * s.army.stacks + Math.floor(Math.min(s.army.n, 150) / 6)) * damagePerShot(s);
}

/**
 * The player's active ability: one heavy burst at the same target shoot()
 * would pick, reaching a little further. Returns false (and consumes no
 * cooldown) when on cooldown, finished, or nothing is in reach.
 */
export function tryVolley(s: GameState): boolean {
  if (s.volleyCd > 0 || s.phase === "won" || s.phase === "lost") return false;
  const target = pickTarget(s, RANGE + 10);
  if (!target) return false;
  let dmg = volleyDamage(s);
  if (target.kind === "enemy" && (target.ref as RtEnemy).kind === "shield") dmg *= SHIELD_RANGED;
  s.volleyCd = VOLLEY_CD;
  s.events.push({ t: "volley", n: Math.ceil(dmg), tx: target.x, tdist: target.dist, kind: target.kind });
  if (target.kind === "enemy") {
    const e = target.ref as RtEnemy;
    const kills = Math.min(e.count, Math.floor(dmg));
    if (kills > 0) {
      e.count -= kills;
      s.killed += kills;
      awardKills(s, kills);
      s.events.push({ t: "enemyKilled", id: e.id, n: kills });
    }
    if (e.count <= 0 && !e.dead) {
      e.dead = true;
      if (s.clashWith === e.id) {
        s.clashWith = null;
        s.events.push({ t: "clashEnd", id: e.id, won: true });
        if (s.phase === "clash") s.phase = "run";
      }
    }
  } else if (target.kind === "grow") {
    const w = target.ref as RtGrow;
    w.acc += dmg;
    let grew = false;
    while (w.acc >= w.hp && w.value < w.max) {
      w.acc -= w.hp;
      w.value++;
      grew = true;
    }
    if (grew) s.events.push({ t: "grow", id: w.id, value: w.value });
    else s.events.push({ t: "growHit", id: w.id, value: w.value });
  } else {
    s.boss.hp = Math.max(0, s.boss.hp - dmg);
    s.events.push({ t: "bossHit", dmg });
  }
  return true;
}

/** Fraction of the level run so far (0..1), boss counts as the last 10%. */
export function progress(s: GameState): number {
  const run = Math.min(1, s.army.dist / s.level.length) * 0.9;
  const boss = s.boss.arrived ? 0.1 * (1 - s.boss.hp / s.boss.max) : 0;
  return run + boss;
}

export function coinsFor(s: GameState, u: Upgrades): number {
  const mult = 1 + 0.15 * u.income;
  const lvl = Math.min(s.level.id, 30);
  if (s.phase === "won") return Math.round((12 + lvl * 6 + Math.min(s.army.n, 600) * 0.6) * mult);
  return Math.round(progress(s) * (6 + lvl * 3) * mult);
}

/**
 * Simple autopilot: aims at the better gate, dodges fire, grabs bows.
 * Used by the title-screen demo and by the balance tests.
 */
export function autopilot(s: GameState, skill = 1): number {
  const a = s.army;
  const ahead = (at: number) => at - a.dist;
  type Want = { d: number; x: number };
  const wants: Want[] = [];
  for (const g of s.gates) {
    if (g.used || ahead(g.at) < 0 || ahead(g.at) > 40) continue;
    const score = (op: GateOp | undefined, side: -1 | 1) => {
      if (!op) return -1;
      const after = applyOp(a.n, op);
      // hazards just before the gate count too: you cross them already
      // standing on the side you are committing to
      if (skill >= 1) return after * sideSurvival(s, side, g.at - 24, g.at + 30);
      return after;
    };
    const l = score(g.left, -1);
    const r = score(g.right, 1);
    const pickLeft = skill <= 0 ? l < r && l >= 0 : l >= r;
    wants.push({ d: ahead(g.at), x: pickLeft ? -3 : 3 });
  }
  for (const w of s.grows) {
    if (w.used || ahead(w.at) < 0 || ahead(w.at) > 40) continue;
    if (skill >= 1) wants.push({ d: ahead(w.at), x: w.side * 3 });
  }
  for (const f of s.fires) {
    if (f.done || ahead(f.at) < 0 || ahead(f.at) > 30) continue;
    if (skill >= 1) {
      let bestX = 0;
      let bestK = Infinity;
      for (const x of [-4, -2.5, 0, 2.5, 4]) {
        const k = fireLosses(a.n, x, f.side);
        if (k < bestK) {
          bestK = k;
          bestX = x;
        }
      }
      wants.push({ d: ahead(f.at), x: bestX });
    }
  }
  for (const h of s.hazards) {
    if (h.done || ahead(h.at) < 0 || ahead(h.at) > 30 || skill < 1) continue;
    let bestX = 0;
    let bestK = Infinity;
    for (const x of [-4, -2, 0, 2, 4]) {
      const k = hazardLosses(a.n, x, h.side);
      if (k < bestK) {
        bestK = k;
        bestX = x;
      }
    }
    wants.push({ d: ahead(h.at), x: bestX });
  }
  for (const b of s.bows) {
    if (b.taken || ahead(b.at) < 0 || ahead(b.at) > 30) continue;
    if (skill >= 1) wants.push({ d: ahead(b.at) + 6, x: b.side * 2.6 });
  }
  wants.sort((p, q) => p.d - q.d);
  return wants.length ? wants[0].x : 0;
}

/** Run a whole level headless (tests / balance). */
export function simulate(level: LevelSpec, u: Upgrades, skill = 1, carry?: { n: number; stacks: number }) {
  const s = createGame(level, u, carry);
  let guard = 0;
  while (s.phase !== "won" && s.phase !== "lost" && guard++ < 60 * 400) {
    steer(s, autopilot(s, skill));
    tryVolley(s);
    step(s, 1 / 60);
    s.events.length = 0;
  }
  return s;
}
