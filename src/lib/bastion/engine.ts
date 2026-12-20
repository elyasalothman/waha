/**
 * حصون الواحة — Bastion: a grid tower-defense simulation (pure, no DOM).
 *
 * The player builds towers on a 12×8 field. Ground enemies re-path around
 * every tower with BFS (see path.ts), so placement is maze-building, not
 * decoration; flyers ignore the maze and demand anti-air coverage. Towers
 * have per-tower targeting modes and three upgrade levels, and the economy
 * pays for kills, wave clears, and — deliberately — for NOT waiting: the
 * build-phase countdown converts into bonus gold when the player starts
 * the next wave early.
 *
 * The renderer reads `state` each frame and drains `events`; visual shot
 * tracers live in `effects` with a short ttl.
 */
import { findPath, key, type Cell } from "./path.ts";
import { ENEMIES, FINAL_WAVE, buildWave, waveHpScale, type EnemyKind, type SpawnEntry } from "./waves.ts";

export const COLS = 12;
export const ROWS = 8;
export const SPAWN: Cell = { x: 0, y: 3 };
export const CASTLE: Cell = { x: 11, y: 4 };
export const INTERMISSION = 25;
export const MAX_LEVEL = 3;
export const SELL_REFUND = 0.7;

export type Difficulty = "easy" | "normal" | "hard";
export type TowerKind = "arrow" | "cannon" | "frost" | "marksman";
export type TargetMode = "first" | "last" | "strongest" | "weakest";
export type Phase = "build" | "combat" | "won" | "lost";

export const DIFFICULTIES: Record<
  Difficulty,
  { startGold: number; lives: number; hpMul: number; speedMul: number }
> = {
  easy: { startGold: 300, lives: 25, hpMul: 0.8, speedMul: 0.95 },
  normal: { startGold: 240, lives: 20, hpMul: 1.0, speedMul: 1.0 },
  hard: { startGold: 220, lives: 15, hpMul: 1.3, speedMul: 1.06 },
};

export interface TowerSpec {
  cost: number;
  range: number;
  damage: number;
  /** Shots per second. */
  rate: number;
  hitsFlying: boolean;
  /** Cannon only: splash radius in cells. */
  splash: number;
  /** Marksman only: damage ignores armor. */
  pierce: boolean;
  /** Frost only: slow fraction (0.45 = 45% slower) and duration. */
  slowPct: number;
  slowSecs: number;
}

export const TOWERS: Record<TowerKind, TowerSpec> = {
  arrow: { cost: 50, range: 2.6, damage: 7, rate: 2.2, hitsFlying: true, splash: 0, pierce: false, slowPct: 0, slowSecs: 0 },
  cannon: { cost: 90, range: 2.4, damage: 17, rate: 0.55, hitsFlying: false, splash: 0.95, pierce: false, slowPct: 0, slowSecs: 0 },
  frost: { cost: 70, range: 2.3, damage: 2, rate: 1.7, hitsFlying: false, splash: 0, pierce: false, slowPct: 0.45, slowSecs: 1.6 },
  marksman: { cost: 110, range: 4.3, damage: 46, rate: 0.5, hitsFlying: true, splash: 0, pierce: true, slowPct: 0, slowSecs: 0 },
};

export interface TowerStats {
  damage: number;
  range: number;
  rate: number;
  slowPct: number;
  slowSecs: number;
}

/** Stats of a tower kind at a level (1..3). */
export function towerStats(kind: TowerKind, level: number): TowerStats {
  const b = TOWERS[kind];
  const l = Math.max(1, Math.min(MAX_LEVEL, level));
  return {
    damage: b.damage * Math.pow(1.55, l - 1),
    range: b.range * Math.pow(1.08, l - 1),
    rate: b.rate * Math.pow(1.12, l - 1),
    slowPct: Math.min(0.7, b.slowPct + (l - 1) * 0.06),
    slowSecs: b.slowSecs + (l - 1) * 0.4,
  };
}

/** Gold to go from `level` to `level + 1` (0 when maxed). */
export function upgradeCost(kind: TowerKind, level: number): number {
  if (level >= MAX_LEVEL) return 0;
  return Math.round(TOWERS[kind].cost * (level === 1 ? 0.8 : 1.25));
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  armor: number;
  speed: number;
  flying: boolean;
  bounty: number;
  damage: number;
  path: Cell[];
  wp: number;
  progress: number;
  slowUntil: number;
  slowFactor: number;
  alive: boolean;
}

export interface Tower {
  id: number;
  kind: TowerKind;
  x: number;
  y: number;
  level: number;
  mode: TargetMode;
  cooldown: number;
  invested: number;
}

export interface Effect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: TowerKind;
  ttl: number;
  max: number;
}

export type BastionEvent =
  | { t: "kill"; id: number; kind: EnemyKind; bounty: number; x: number; y: number }
  | { t: "leak"; kind: EnemyKind; damage: number }
  | { t: "waveClear"; wave: number; bonus: number }
  | { t: "waveStart"; wave: number; earlyBonus: number }
  | { t: "won" }
  | { t: "lost" };

export interface BastionState {
  difficulty: Difficulty;
  seed: number;
  phase: Phase;
  time: number;
  gold: number;
  lives: number;
  /** Wave most recently started (0 before the first). */
  wave: number;
  /** Seconds left in the build phase before the wave auto-starts. */
  intermission: number;
  towers: Tower[];
  enemies: Enemy[];
  queue: SpawnEntry[];
  waveTime: number;
  kills: number;
  leaked: number;
  /** All gold ever gained (bounties + bonuses) — the score base. */
  earned: number;
  effects: Effect[];
  events: BastionEvent[];
  nextId: number;
}

export function createGame(difficulty: Difficulty, seed = 1): BastionState {
  const d = DIFFICULTIES[difficulty];
  return {
    difficulty,
    seed,
    phase: "build",
    time: 0,
    gold: d.startGold,
    lives: d.lives,
    wave: 0,
    intermission: INTERMISSION,
    towers: [],
    enemies: [],
    queue: [],
    waveTime: 0,
    kills: 0,
    leaked: 0,
    earned: 0,
    effects: [],
    events: [],
    nextId: 1,
  };
}

export const towerAt = (s: BastionState, x: number, y: number): Tower | undefined =>
  s.towers.find((t) => t.x === x && t.y === y);

export function blockedSet(s: BastionState): Set<string> {
  const set = new Set<string>();
  for (const t of s.towers) set.add(key(t.x, t.y));
  return set;
}

/** The route ground enemies would walk right now (for rendering). */
export function currentPath(s: BastionState): Cell[] {
  return findPath(COLS, ROWS, blockedSet(s), SPAWN, CASTLE) ?? [];
}

export type PlaceCheck = "ok" | "bounds" | "reserved" | "occupied" | "sealed" | "enemy" | "gold" | "over";

/**
 * Why a tower cannot go on (x, y) — "ok" when it can. A placement is
 * refused when it would seal the castle from the spawn OR strand any
 * living ground enemy away from the castle.
 */
export function canPlace(s: BastionState, x: number, y: number): PlaceCheck {
  if (s.phase === "won" || s.phase === "lost") return "over";
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return "bounds";
  if ((x === SPAWN.x && y === SPAWN.y) || (x === CASTLE.x && y === CASTLE.y)) return "reserved";
  if (towerAt(s, x, y)) return "occupied";
  for (const e of s.enemies) {
    if (e.alive && Math.round(e.x) === x && Math.round(e.y) === y) return "enemy";
  }
  const blocked = blockedSet(s);
  blocked.add(key(x, y));
  if (!findPath(COLS, ROWS, blocked, SPAWN, CASTLE)) return "sealed";
  for (const e of s.enemies) {
    if (!e.alive || e.flying) continue;
    const from = { x: Math.round(e.x), y: Math.round(e.y) };
    if (!findPath(COLS, ROWS, blocked, from, CASTLE)) return "sealed";
  }
  return "ok";
}

export function placeTower(s: BastionState, kind: TowerKind, x: number, y: number): Tower | null {
  if (canPlace(s, x, y) !== "ok") return null;
  const cost = TOWERS[kind].cost;
  if (s.gold < cost) return null;
  s.gold -= cost;
  const tower: Tower = {
    id: s.nextId++,
    kind,
    x,
    y,
    level: 1,
    mode: "first",
    cooldown: 0,
    invested: cost,
  };
  s.towers.push(tower);
  repath(s);
  return tower;
}

export function upgradeTower(s: BastionState, towerId: number): boolean {
  const t = s.towers.find((tw) => tw.id === towerId);
  if (!t || t.level >= MAX_LEVEL) return false;
  const cost = upgradeCost(t.kind, t.level);
  if (s.gold < cost) return false;
  s.gold -= cost;
  t.invested += cost;
  t.level += 1;
  return true;
}

export function sellValue(t: Tower): number {
  // Multiply before dividing: invested * 0.7 loses a gold to IEEE-754
  // (90 * 0.7 = 62.999…), invested * 7 / 10 does not.
  return Math.floor((t.invested * 7) / 10);
}

export function sellTower(s: BastionState, towerId: number): boolean {
  const i = s.towers.findIndex((tw) => tw.id === towerId);
  if (i < 0) return false;
  s.gold += sellValue(s.towers[i]!);
  s.towers.splice(i, 1);
  repath(s);
  return true;
}

export function setTargetMode(s: BastionState, towerId: number, mode: TargetMode): boolean {
  const t = s.towers.find((tw) => tw.id === towerId);
  if (!t) return false;
  t.mode = mode;
  return true;
}

/** Recompute every living ground enemy's route after the maze changes. */
function repath(s: BastionState) {
  const blocked = blockedSet(s);
  for (const e of s.enemies) {
    if (!e.alive || e.flying) continue;
    const from = { x: Math.round(e.x), y: Math.round(e.y) };
    const path = findPath(COLS, ROWS, blocked, from, CASTLE);
    if (path) {
      e.path = path;
      e.wp = 0;
    }
  }
}

export function enemiesLeft(s: BastionState): number {
  return s.queue.length + s.enemies.filter((e) => e.alive).length;
}

/**
 * Start the next wave now. In the build phase this pays the early-call
 * bonus (the unused countdown, capped at INTERMISSION) — readiness is
 * rewarded, idling is not.
 */
export function startWave(s: BastionState): boolean {
  if (s.phase !== "build") return false;
  const earlyBonus = Math.min(INTERMISSION, Math.ceil(s.intermission));
  s.gold += earlyBonus;
  s.earned += earlyBonus;
  s.wave += 1;
  s.queue = buildWave(s.wave, s.seed);
  s.waveTime = 0;
  s.phase = "combat";
  s.events.push({ t: "waveStart", wave: s.wave, earlyBonus });
  return true;
}

export function scoreOf(s: BastionState): number {
  return s.earned + s.kills * 5 + s.wave * 25 + (s.phase === "won" ? s.lives * 100 : 0);
}

function spawnEnemy(s: BastionState, kind: EnemyKind) {
  const spec = ENEMIES[kind];
  const d = DIFFICULTIES[s.difficulty];
  const scale = waveHpScale(s.wave) * d.hpMul;
  const hp = Math.round(spec.hp * scale);
  const shield = Math.round(spec.shield * scale);
  const path = spec.flying
    ? [{ ...CASTLE }]
    : (findPath(COLS, ROWS, blockedSet(s), SPAWN, CASTLE) ?? [{ ...CASTLE }]);
  s.enemies.push({
    id: s.nextId++,
    kind,
    x: SPAWN.x,
    y: SPAWN.y,
    hp,
    maxHp: hp,
    shield,
    maxShield: shield,
    armor: spec.armor,
    speed: spec.speed * d.speedMul,
    flying: spec.flying,
    bounty: spec.bounty,
    damage: spec.damage,
    path,
    wp: 0,
    progress: 0,
    slowUntil: 0,
    slowFactor: 1,
    alive: true,
  });
}

/** Damage after shield and armor; `pierce` ignores armor. Returns true on kill. */
export function applyDamage(s: BastionState, e: Enemy, raw: number, pierce: boolean): boolean {
  if (!e.alive) return false;
  let dmg = raw;
  if (e.shield > 0) {
    const absorbed = Math.min(e.shield, dmg);
    e.shield -= absorbed;
    dmg -= absorbed;
  }
  if (dmg > 0) {
    const eff = pierce ? dmg : Math.max(1, dmg - e.armor);
    e.hp -= eff;
  }
  if (e.hp <= 0) {
    e.alive = false;
    s.kills += 1;
    s.gold += e.bounty;
    s.earned += e.bounty;
    s.events.push({ t: "kill", id: e.id, kind: e.kind, bounty: e.bounty, x: e.x, y: e.y });
    return true;
  }
  return false;
}

function pickTarget(s: BastionState, t: Tower, stats: { range: number }): Enemy | null {
  const spec = TOWERS[t.kind];
  let best: Enemy | null = null;
  for (const e of s.enemies) {
    if (!e.alive) continue;
    if (e.flying && !spec.hitsFlying) continue;
    const dist = Math.hypot(e.x - t.x, e.y - t.y);
    if (dist > stats.range) continue;
    if (!best) {
      best = e;
      continue;
    }
    if (t.mode === "first" && e.progress > best.progress) best = e;
    else if (t.mode === "last" && e.progress < best.progress) best = e;
    else if (t.mode === "strongest" && e.hp + e.shield > best.hp + best.shield) best = e;
    else if (t.mode === "weakest" && e.hp + e.shield < best.hp + best.shield) best = e;
  }
  return best;
}

function fire(s: BastionState, t: Tower, target: Enemy) {
  const spec = TOWERS[t.kind];
  const stats = towerStats(t.kind, t.level);
  s.effects.push({ x1: t.x, y1: t.y, x2: target.x, y2: target.y, kind: t.kind, ttl: 0.12, max: 0.12 });
  if (t.kind === "frost") {
    if (!target.flying) {
      const factor = 1 - stats.slowPct;
      if (s.time < target.slowUntil) target.slowFactor = Math.min(target.slowFactor, factor);
      else target.slowFactor = factor;
      target.slowUntil = s.time + stats.slowSecs;
    }
    applyDamage(s, target, stats.damage, false);
    return;
  }
  applyDamage(s, target, stats.damage, spec.pierce);
  if (spec.splash > 0) {
    for (const e of [...s.enemies]) {
      if (!e.alive || e === target || e.flying) continue;
      if (Math.hypot(e.x - target.x, e.y - target.y) <= spec.splash) {
        applyDamage(s, e, stats.damage, false);
      }
    }
  }
}

/** Advance the simulation by dt seconds. */
export function step(s: BastionState, dt: number) {
  if (s.phase === "won" || s.phase === "lost") return;
  dt = Math.min(dt, 0.05);
  s.time += dt;

  // effects fade
  for (const fx of s.effects) fx.ttl -= dt;
  s.effects = s.effects.filter((fx) => fx.ttl > 0);

  if (s.phase === "build") {
    s.intermission -= dt;
    if (s.intermission <= 0) {
      s.intermission = 0;
      startWave(s);
    }
    return;
  }

  // combat: spawn due enemies
  s.waveTime += dt;
  while (s.queue.length && s.queue[0]!.at <= s.waveTime) {
    const entry = s.queue.shift()!;
    spawnEnemy(s, entry.kind);
  }

  // move enemies
  for (const e of s.enemies) {
    if (!e.alive) continue;
    const slow = s.time < e.slowUntil ? e.slowFactor : 1;
    let budget = e.speed * slow * dt;
    while (budget > 0 && e.wp < e.path.length) {
      const target = e.path[e.wp]!;
      const dx = target.x - e.x;
      const dy = target.y - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= budget) {
        e.x = target.x;
        e.y = target.y;
        e.progress += dist;
        budget -= dist;
        e.wp += 1;
      } else {
        e.x += (dx / dist) * budget;
        e.y += (dy / dist) * budget;
        e.progress += budget;
        budget = 0;
      }
    }
    if (e.wp >= e.path.length) {
      e.alive = false;
      s.lives -= e.damage;
      s.leaked += 1;
      s.events.push({ t: "leak", kind: e.kind, damage: e.damage });
    }
  }
  s.enemies = s.enemies.filter((e) => e.alive);

  if (s.lives <= 0) {
    s.lives = 0;
    s.phase = "lost";
    s.events.push({ t: "lost" });
    return;
  }

  // towers fire
  for (const t of s.towers) {
    t.cooldown -= dt;
    if (t.cooldown > 0) continue;
    const stats = towerStats(t.kind, t.level);
    const target = pickTarget(s, t, stats);
    if (!target) {
      t.cooldown = 0;
      continue;
    }
    fire(s, t, target);
    t.cooldown = 1 / stats.rate;
  }
  s.enemies = s.enemies.filter((e) => e.alive);

  // wave cleared?
  if (s.queue.length === 0 && s.enemies.length === 0) {
    const bonus = 22 + s.wave * 3;
    s.gold += bonus;
    s.earned += bonus;
    s.events.push({ t: "waveClear", wave: s.wave, bonus });
    if (s.wave >= FINAL_WAVE) {
      s.phase = "won";
      s.events.push({ t: "won" });
    } else {
      s.phase = "build";
      s.intermission = INTERMISSION;
    }
  }
}

/**
 * Headless driver for tests and balance checks: plays with a greedy
 * strategy — keeps a reserve, builds a mixed fort near the path, upgrades
 * the strongest towers, answers flyers with marksmen — and starts every
 * wave immediately. Returns the finished state.
 */
export function simulate(difficulty: Difficulty, seed = 1, dt = 0.1): BastionState {
  const s = createGame(difficulty, seed);
  let guard = 0;
  const maxTicks = 60 * 60 * 30; // 30 game-hours at dt=0.1 — far beyond any real run
  while (s.phase !== "won" && s.phase !== "lost" && guard++ < maxTicks) {
    autopilotSpend(s);
    if (s.phase === "build") startWave(s);
    step(s, dt);
    s.events.length = 0;
    s.effects.length = 0;
  }
  return s;
}

function autopilotSpend(s: BastionState) {
  // Desired fort composition, in build order.
  const plan: TowerKind[] = [
    "arrow", "cannon", "arrow", "frost", "arrow", "cannon",
    "marksman", "arrow", "frost", "cannon", "marksman", "arrow",
    "cannon", "frost", "marksman", "arrow", "cannon", "marksman",
    "arrow", "frost", "cannon", "arrow", "marksman", "cannon",
  ];
  const built = s.towers.length;
  if (built < plan.length) {
    const kind = plan[built]!;
    if (s.gold >= TOWERS[kind].cost + 10) {
      const cell = bestCellFor(s, kind);
      if (cell) {
        placeTower(s, kind, cell.x, cell.y);
        return;
      }
    }
  }
  // Otherwise upgrade: level-1 towers first (best value), cheapest first.
  let target: Tower | null = null;
  let cheapest = Infinity;
  for (const t of s.towers) {
    const c = upgradeCost(t.kind, t.level);
    if (c > 0 && c < cheapest && s.gold >= c) {
      cheapest = c;
      target = t;
    }
  }
  if (target) upgradeTower(s, target.id);
}

/**
 * Best free cell for a tower: rewards path coverage, a longer maze (the
 * detour the placement forces), and a watch over the castle approach.
 */
function bestCellFor(s: BastionState, kind: TowerKind): Cell | null {
  const range = TOWERS[kind].range;
  const baseLen = currentPath(s).length;
  let best: Cell | null = null;
  let bestScore = -1;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (canPlace(s, x, y) !== "ok") continue;
      const blocked = blockedSet(s);
      blocked.add(key(x, y));
      const newPath = findPath(COLS, ROWS, blocked, SPAWN, CASTLE);
      if (!newPath) continue;
      let cover = 0;
      for (const p of newPath) {
        if (Math.hypot(p.x - x, p.y - y) <= range) cover++;
      }
      const detour = Math.max(0, newPath.length - baseLen);
      const castleWatch = Math.max(0, range + 2 - Math.hypot(CASTLE.x - x, CASTLE.y - y));
      const score = cover * 2 + detour * 1.5 + castleWatch;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}
