import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findPath, key, pathExists, type Cell } from "./path.ts";

const COLS = 12;
const ROWS = 8;
// The engine's SPAWN / CASTLE cells (engine.ts), mirrored here so the
// pathfinding tests stand on the pure module alone.
const SPAWN: Cell = { x: 0, y: 3 };
const CASTLE: Cell = { x: 11, y: 4 };

const NONE: ReadonlySet<string> = new Set();
const column = (x: number, exceptY?: number): Set<string> => {
  const s = new Set<string>();
  for (let y = 0; y < ROWS; y++) if (y !== exceptY) s.add(key(x, y));
  return s;
};
const manhattan = (a: Cell, b: Cell): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

describe("حصون الواحة — path keys", () => {
  it("formats cell keys as x,y", () => {
    assert.equal(key(3, 4), "3,4");
    assert.equal(key(0, 0), "0,0");
    assert.equal(key(11, 7), "11,7");
  });
});

describe("حصون الواحة — findPath", () => {
  it("finds a Manhattan-optimal straight route across an empty field", () => {
    const path = findPath(COLS, ROWS, NONE, SPAWN, CASTLE);
    assert.ok(path);
    assert.equal(path.length, manhattan(SPAWN, CASTLE)); // 11 across + 1 down = 12 steps
    assert.deepEqual(path[path.length - 1], CASTLE);
    // The first step leaves the spawn cell, and every step is 4-directional.
    assert.equal(manhattan(SPAWN, path[0]!), 1);
    let prev = SPAWN;
    for (const c of path) {
      assert.equal(manhattan(prev, c), 1);
      assert.ok(c.x >= 0 && c.x < COLS && c.y >= 0 && c.y < ROWS);
      prev = c;
    }
  });

  it("is Manhattan-optimal for other corner pairs too", () => {
    assert.equal(findPath(COLS, ROWS, NONE, { x: 0, y: 0 }, { x: 11, y: 7 })!.length, 18);
    assert.equal(findPath(COLS, ROWS, NONE, { x: 2, y: 2 }, { x: 2, y: 6 })!.length, 4);
    assert.equal(findPath(COLS, ROWS, NONE, { x: 11, y: 0 }, { x: 0, y: 7 })!.length, 18);
  });

  it("detours around a blocked column through exactly the one gap left", () => {
    const blocked = column(5, 7); // wall at x=5, only (5,7) open
    const path = findPath(COLS, ROWS, blocked, SPAWN, CASTLE);
    assert.ok(path);
    assert.ok(path.some((c) => c.x === 5 && c.y === 7), "route must use the gap cell");
    for (const c of path) assert.ok(!blocked.has(key(c.x, c.y)), "route never crosses the wall");
    // Any route is forced down to row 7 and back: (5+4) + (6+3) = 18 steps.
    assert.equal(path.length, 18);
    assert.ok(path.length > manhattan(SPAWN, CASTLE));
  });

  it("returns null when the target is fully sealed off", () => {
    assert.equal(findPath(COLS, ROWS, column(5), SPAWN, CASTLE), null);
    // Sealing the castle's own neighbours works too.
    const around = new Set([key(10, 4), key(11, 3), key(11, 5)]);
    assert.equal(findPath(COLS, ROWS, around, SPAWN, CASTLE), null);
  });

  it("never crosses blocked cells on a scattered field", () => {
    // Isolated rubble cells: they force detours but can never seal the field.
    const rubble: Cell[] = [
      { x: 2, y: 1 }, { x: 2, y: 5 }, { x: 4, y: 3 }, { x: 4, y: 6 },
      { x: 6, y: 1 }, { x: 6, y: 5 }, { x: 7, y: 3 }, { x: 8, y: 6 },
      { x: 9, y: 1 }, { x: 10, y: 5 }, { x: 3, y: 7 }, { x: 10, y: 2 },
    ];
    const blocked = new Set(rubble.map((c) => key(c.x, c.y)));
    const path = findPath(COLS, ROWS, blocked, SPAWN, CASTLE);
    assert.ok(path);
    assert.ok(path.length >= manhattan(SPAWN, CASTLE));
    for (const c of path) assert.ok(!blocked.has(key(c.x, c.y)));
  });

  it("treats the target cell itself as walkable even when listed blocked", () => {
    const blocked = new Set([key(CASTLE.x, CASTLE.y)]);
    const path = findPath(COLS, ROWS, blocked, SPAWN, CASTLE);
    assert.ok(path);
    assert.deepEqual(path[path.length - 1], CASTLE);
  });

  it("returns an empty path when from === to", () => {
    assert.deepEqual(findPath(COLS, ROWS, NONE, { x: 3, y: 3 }, { x: 3, y: 3 }), []);
    assert.deepEqual(findPath(COLS, ROWS, column(5), SPAWN, SPAWN), []);
  });
});

describe("حصون الواحة — pathExists", () => {
  it("is true on an open field and false once sealed", () => {
    assert.equal(pathExists(COLS, ROWS, NONE, NONE, SPAWN, CASTLE), true);
    assert.equal(pathExists(COLS, ROWS, column(5), NONE, SPAWN, CASTLE), false);
  });

  it("accounts for the extra blocked cells", () => {
    assert.equal(pathExists(COLS, ROWS, NONE, column(5), SPAWN, CASTLE), false);
    assert.equal(pathExists(COLS, ROWS, NONE, column(5, 0), SPAWN, CASTLE), true);
    assert.equal(pathExists(COLS, ROWS, column(5, 0), new Set([key(5, 0)]), SPAWN, CASTLE), false);
  });
});
