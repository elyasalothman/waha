/**
 * حصون الواحة — grid pathfinding (pure, no DOM).
 *
 * The field is a COLS×ROWS grid. Ground enemies walk a shortest path from
 * the spawn cell to the castle cell, recomputed with breadth-first search
 * whenever a tower is placed or sold, so maze-building is real tactics:
 * every placement re-routes the enemy. A placement that would seal the
 * castle off entirely is rejected by the engine (canPlace checks this).
 */

export interface Cell {
  x: number;
  y: number;
}

export const key = (x: number, y: number): string => `${x},${y}`;
export const sameCell = (a: Cell, b: Cell): boolean => a.x === b.x && a.y === b.y;

/**
 * Shortest 4-directional path from `from` to `to` avoiding `blocked`
 * (the from/to cells themselves are always walkable). Returns the list of
 * cells to walk through, starting with the neighbour of `from` and ending
 * with `to`, or null when no route exists.
 */
export function findPath(
  cols: number,
  rows: number,
  blocked: ReadonlySet<string>,
  from: Cell,
  to: Cell,
): Cell[] | null {
  if (sameCell(from, to)) return [];
  const prev = new Map<string, string>();
  const seen = new Set<string>([key(from.x, from.y)]);
  const queue: Cell[] = [from];
  const targetKey = key(to.x, to.y);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      if (blocked.has(k) && k !== targetKey) continue;
      seen.add(k);
      prev.set(k, key(cur.x, cur.y));
      if (k === targetKey) {
        const path: Cell[] = [];
        let walk = k;
        while (walk !== key(from.x, from.y)) {
          const [wx, wy] = walk.split(",").map(Number) as [number, number];
          path.push({ x: wx, y: wy });
          walk = prev.get(walk)!;
        }
        return path.reverse();
      }
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** True when a route exists with `extra` cells additionally blocked. */
export function pathExists(
  cols: number,
  rows: number,
  blocked: ReadonlySet<string>,
  extra: ReadonlySet<string>,
  from: Cell,
  to: Cell,
): boolean {
  const merged = new Set(blocked);
  for (const k of extra) merged.add(k);
  return findPath(cols, rows, merged, from, to) !== null;
}
