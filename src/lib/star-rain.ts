/**
 * مطر النجوم — Star Rain engine (pure, no DOM/React).
 *
 * A catcher slides along the bottom of a 100×100 field. Stars, golden stars
 * and rocks fall from the top. Catching a star scores, a golden star scores
 * a bonus, and catching a rock costs a life. Every LEVEL_SECONDS the fall
 * speed and spawn rate rise. The round always terminates: lives can run out,
 * and a ROUND_SECONDS timer ends the round even with zero player input.
 * Reaching TARGET_SCORE by the end is a win.
 */
import { mulberry32, type Rng } from "./games/rng.ts";

export const FIELD_W = 100;
export const FIELD_H = 100;
/** Catcher width in field units. */
export const CATCHER_W = 18;
/** Y of the catch line (the catcher's mouth), in field units from the top. */
export const CATCH_Y = 90;
export const START_LIVES = 3;
export const ROUND_SECONDS = 90;
export const TARGET_SCORE = 300;
export const LEVEL_SECONDS = 15;
export const STAR_POINTS = 10;
export const GOLDEN_POINTS = 30;
/** Combo bonus: every 5th consecutive catch adds this many extra points. */
export const COMBO_BONUS = 5;
export const COMBO_EVERY = 5;

export type FallingKind = "star" | "golden" | "rock";
export type StarRainStatus = "ready" | "playing" | "over";
export type EndReason = "lives" | "time" | null;

export interface FallingItem {
  id: number;
  kind: FallingKind;
  /** Centre x, field units. */
  x: number;
  /** Centre y, field units from the top. */
  y: number;
  /** Radius, field units. */
  r: number;
  /** Per-item speed multiplier (0.85–1.15). */
  speedMul: number;
}

export interface StarRainState {
  status: StarRainStatus;
  endReason: EndReason;
  /** True when the round ended at or above TARGET_SCORE. */
  won: boolean;
  score: number;
  lives: number;
  combo: number;
  bestCombo: number;
  caught: number;
  level: number;
  /** Seconds played in this round. */
  elapsed: number;
  timeLeft: number;
  /** Catcher centre x, field units. */
  catcherX: number;
  items: FallingItem[];
  /** Seconds until the next spawn. */
  spawnIn: number;
  nextId: number;
  rng: Rng;
}

export function fallSpeed(level: number): number {
  return 26 + (level - 1) * 5.5;
}

export function spawnInterval(level: number): number {
  return Math.max(0.32, 0.85 - (level - 1) * 0.09);
}

export function levelForElapsed(elapsed: number): number {
  return 1 + Math.floor(elapsed / LEVEL_SECONDS);
}

export function clampCatcher(x: number): number {
  const half = CATCHER_W / 2;
  return Math.min(FIELD_W - half, Math.max(half, x));
}

export function createGame(rng: Rng = Math.random): StarRainState {
  return {
    status: "ready",
    endReason: null,
    won: false,
    score: 0,
    lives: START_LIVES,
    combo: 0,
    bestCombo: 0,
    caught: 0,
    level: 1,
    elapsed: 0,
    timeLeft: ROUND_SECONDS,
    catcherX: FIELD_W / 2,
    items: [],
    spawnIn: 0.25,
    nextId: 1,
    rng,
  };
}

/** Start (or restart) a round, keeping the same RNG stream. */
export function startGame(state: StarRainState): StarRainState {
  return { ...createGame(state.rng), status: "playing" };
}

export function moveCatcher(state: StarRainState, x: number): StarRainState {
  const next = clampCatcher(x);
  if (next === state.catcherX) return state;
  return { ...state, catcherX: next };
}

function spawnItem(state: StarRainState): FallingItem {
  const rng = state.rng;
  const roll = rng();
  const kind: FallingKind = roll < 0.16 ? "rock" : roll < 0.28 ? "golden" : "star";
  return {
    id: state.nextId,
    kind,
    x: 4 + rng() * (FIELD_W - 8),
    y: -4,
    r: kind === "golden" ? 3.4 : 3,
    speedMul: 0.85 + rng() * 0.3,
  };
}

function finish(state: StarRainState, endReason: Exclude<EndReason, null>): StarRainState {
  return {
    ...state,
    status: "over",
    endReason,
    won: state.score >= TARGET_SCORE,
    timeLeft: Math.max(0, state.timeLeft),
  };
}

/**
 * Advance the game by dt seconds. Pure: returns a new state when anything
 * changed, and the same state when the game is not playing.
 */
export function step(state: StarRainState, dt: number): StarRainState {
  if (state.status !== "playing" || dt <= 0) return state;
  const stepDt = Math.min(dt, 0.1);

  const elapsed = state.elapsed + stepDt;
  const timeLeft = state.timeLeft - stepDt;
  const level = levelForElapsed(elapsed);

  let { score, lives, combo, bestCombo, caught } = state;
  let items = state.items;
  let spawnIn = state.spawnIn - stepDt;
  let nextId = state.nextId;
  let spawned = false;
  const working: FallingItem[] = [...items];
  while (spawnIn <= 0) {
    const draft: StarRainState = { ...state, nextId };
    const item = spawnItem(draft);
    working.push(item);
    nextId += 1;
    spawnIn += spawnInterval(level);
    spawned = true;
  }
  if (spawned) items = working;

  const speed = fallSpeed(level);
  const half = CATCHER_W / 2;
  const kept: FallingItem[] = [];
  for (const item of items) {
    const prevY = item.y;
    const y = item.y + speed * item.speedMul * stepDt;
    const crossedCatch = prevY + item.r < CATCH_Y && y + item.r >= CATCH_Y;
    if (crossedCatch && Math.abs(item.x - state.catcherX) <= half + item.r) {
      if (item.kind === "rock") {
        lives -= 1;
        combo = 0;
      } else {
        combo += 1;
        caught += 1;
        bestCombo = Math.max(bestCombo, combo);
        score += item.kind === "golden" ? GOLDEN_POINTS : STAR_POINTS;
        if (combo % COMBO_EVERY === 0) score += COMBO_BONUS;
      }
      continue;
    }
    if (y - item.r > FIELD_H) {
      // A missed star or golden star only resets the combo — never a life.
      if (item.kind !== "rock") combo = 0;
      continue;
    }
    kept.push(y === item.y ? item : { ...item, y });
  }

  const next: StarRainState = {
    ...state,
    score,
    lives,
    combo,
    bestCombo,
    caught,
    level,
    elapsed,
    timeLeft,
    items: kept,
    spawnIn,
    nextId,
  };

  if (lives <= 0) return finish({ ...next, lives: 0 }, "lives");
  if (timeLeft <= 0) return finish(next, "time");
  return next;
}

/** Convenience seeded game for tests and demos. */
export function seededGame(seed: number): StarRainState {
  return startGame(createGame(mulberry32(seed)));
}
