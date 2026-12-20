/**
 * حصون الواحة — enemy roster and the wave composer (pure, deterministic).
 *
 * Six enemy kinds force different answers:
 * - runner:   fast and fragile — tests raw fire rate.
 * - soldier:  the balanced baseline.
 * - shielded: an energy shield eats damage before its hull — burst matters.
 * - armored:  flat damage reduction per hit — big hits and piercing win,
 *             arrow spam barely scratches it.
 * - flyer:    ignores the maze entirely and flies straight at the castle —
 *             only arrow and marksman towers can engage it.
 * - boss:     every 5th wave — huge hull, shield, armor, and a heavy toll
 *             if it reaches the castle.
 */
import { mulberry32, type Rng } from "../games/rng.ts";

export type EnemyKind = "runner" | "soldier" | "shielded" | "armored" | "flyer" | "boss";

export interface EnemySpec {
  hp: number;
  shield: number;
  /** Flat damage soaked from every hit (after piercing rules). */
  armor: number;
  /** Cells per second. */
  speed: number;
  flying: boolean;
  bounty: number;
  /** Castle lives lost if this enemy leaks. */
  damage: number;
}

export const ENEMIES: Record<EnemyKind, EnemySpec> = {
  runner: { hp: 18, shield: 0, armor: 0, speed: 1.9, flying: false, bounty: 4, damage: 1 },
  soldier: { hp: 44, shield: 0, armor: 1, speed: 1.15, flying: false, bounty: 6, damage: 1 },
  shielded: { hp: 55, shield: 50, armor: 0, speed: 1.0, flying: false, bounty: 9, damage: 1 },
  armored: { hp: 100, shield: 0, armor: 4, speed: 0.8, flying: false, bounty: 11, damage: 2 },
  flyer: { hp: 32, shield: 0, armor: 0, speed: 1.55, flying: true, bounty: 8, damage: 1 },
  boss: { hp: 1250, shield: 220, armor: 3, speed: 0.55, flying: false, bounty: 300, damage: 10 },
};

/** First wave each kind can appear in. */
export const UNLOCK_WAVE: Record<EnemyKind, number> = {
  soldier: 1,
  runner: 2,
  shielded: 4,
  armored: 6,
  flyer: 8,
  boss: 5,
};

export const BOSS_EVERY = 5;
export const FINAL_WAVE = 20;

export const isBossWave = (wave: number): boolean => wave % BOSS_EVERY === 0;

/** Hit-point growth per wave, applied on top of the difficulty multiplier. */
export function waveHpScale(wave: number): number {
  return 1 + 0.22 * (wave - 1) + 0.01 * (wave - 1) * (wave - 1);
}

export interface SpawnEntry {
  kind: EnemyKind;
  /** Seconds after the wave starts when this enemy enters. */
  at: number;
}

/**
 * Compose one wave. Deterministic for a given (wave, seed): weighted picks
 * among unlocked kinds, runners arriving in bursts, flyers in pairs, and a
 * boss with an escort on boss waves.
 */
export function buildWave(wave: number, seed: number): SpawnEntry[] {
  const rng: Rng = mulberry32(seed * 7919 + wave * 131);
  const entries: SpawnEntry[] = [];
  let t = 0.6;
  const gap = Math.max(0.34, 0.95 - wave * 0.03);
  const push = (kind: EnemyKind, dt: number) => {
    t += dt;
    entries.push({ kind, at: t });
  };

  if (isBossWave(wave)) {
    const escorts = 4 + wave;
    for (let i = 0; i < escorts; i++) push(i % 3 === 2 ? "runner" : "soldier", gap);
    push("boss", 1.6);
    const tail = Math.floor(wave / 2);
    for (let i = 0; i < tail; i++) push(i % 2 ? "shielded" : "soldier", gap * 1.4);
    return entries;
  }

  const count = 6 + Math.round(wave * 1.7);
  const weights: Array<[EnemyKind, number]> = [["soldier", 10]];
  if (wave >= UNLOCK_WAVE.runner) weights.push(["runner", 3 + wave * 0.35]);
  if (wave >= UNLOCK_WAVE.shielded) weights.push(["shielded", 2 + wave * 0.22]);
  if (wave >= UNLOCK_WAVE.armored) weights.push(["armored", 1.5 + wave * 0.2]);
  if (wave >= UNLOCK_WAVE.flyer) weights.push(["flyer", 1.2 + wave * 0.18]);
  const total = weights.reduce((s, [, w]) => s + w, 0);

  let placed = 0;
  while (placed < count) {
    let roll = rng() * total;
    let kind: EnemyKind = "soldier";
    for (const [k, w] of weights) {
      roll -= w;
      if (roll <= 0) {
        kind = k;
        break;
      }
    }
    if (kind === "runner") {
      const burst = Math.min(count - placed, 3 + Math.floor(rng() * 3));
      for (let i = 0; i < burst; i++) push("runner", gap * 0.55);
      placed += burst;
    } else if (kind === "flyer") {
      const pair = Math.min(count - placed, 2);
      for (let i = 0; i < pair; i++) push("flyer", gap * 0.8);
      placed += pair;
    } else {
      push(kind, gap * (0.8 + rng() * 0.5));
      placed += 1;
    }
  }
  return entries;
}
