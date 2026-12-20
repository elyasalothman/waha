/** حصون الواحة — local progress: best score and wins per difficulty. */
import type { Difficulty } from "./engine.ts";

export const SAVE_KEY = "waha:bastion:v1";

export interface BastionSave {
  best: Record<Difficulty, number>;
  wins: Record<Difficulty, number>;
  games: number;
  lastDifficulty: Difficulty;
}

export function emptySave(): BastionSave {
  return {
    best: { easy: 0, normal: 0, hard: 0 },
    wins: { easy: 0, normal: 0, hard: 0 },
    games: 0,
    lastDifficulty: "normal",
  };
}

const score = (v: unknown): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(1e9, n)) : 0;
};

const difficulty = (v: unknown): Difficulty =>
  v === "easy" || v === "hard" ? v : "normal";

export function parseSave(raw: string | null): BastionSave {
  const d = emptySave();
  if (!raw) return d;
  try {
    const j = JSON.parse(raw) as Partial<BastionSave>;
    const best = (j.best ?? {}) as Partial<Record<Difficulty, number>>;
    const wins = (j.wins ?? {}) as Partial<Record<Difficulty, number>>;
    return {
      best: { easy: score(best.easy), normal: score(best.normal), hard: score(best.hard) },
      wins: { easy: score(wins.easy), normal: score(wins.normal), hard: score(wins.hard) },
      games: score(j.games),
      lastDifficulty: difficulty(j.lastDifficulty),
    };
  } catch {
    return d;
  }
}

export function loadSave(): BastionSave {
  try {
    return parseSave(localStorage.getItem(SAVE_KEY));
  } catch {
    return emptySave();
  }
}

export function writeSave(s: BastionSave) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: progress stays in memory */
  }
}

/** Fold a finished run into the save; returns the updated save. */
export function recordRun(s: BastionSave, difficulty: Difficulty, scoreValue: number, won: boolean): BastionSave {
  return {
    ...s,
    best: { ...s.best, [difficulty]: Math.max(s.best[difficulty], Math.floor(scoreValue)) },
    wins: won ? { ...s.wins, [difficulty]: s.wins[difficulty] + 1 } : s.wins,
    games: s.games + 1,
    lastDifficulty: difficulty,
  };
}
