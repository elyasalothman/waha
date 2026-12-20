import test from "node:test";
import assert from "node:assert/strict";
import { latestPosition, parsePositionUpsert } from "./reading-positions.ts";

test("quran upserts are validated and normalized to an empty ref", () => {
  assert.deepEqual(parsePositionUpsert({ kind: "quran", position: { surah: 2, ayah: 255 } }), {
    kind: "quran",
    ref: "",
    position: { surah: 2, ayah: 255 },
  });
  assert.equal(parsePositionUpsert({ kind: "quran", position: { surah: 999, ayah: 1 } }), null);
  assert.equal(parsePositionUpsert({ kind: "quran", position: { surah: 1 } }), null);
});

test("book upserts keep their ref and payload; bad shapes are refused", () => {
  const row = parsePositionUpsert({ kind: "book", ref: "book-1", position: { chapter: 3, anchor: "a" } });
  assert.equal(row?.kind, "book");
  assert.equal(row?.ref, "book-1");
  assert.equal(parsePositionUpsert({ kind: "other", position: {} }), null);
  assert.equal(parsePositionUpsert({ kind: "book", position: [1] }), null);
  assert.equal(parsePositionUpsert(null), null);
});

test("latest-wins compares updatedAt and the server wins ties", () => {
  const local = { updatedAt: "2026-12-20T00:00:00.000Z", v: "local" };
  const newer = { updatedAt: "2026-12-20T01:00:00.000Z", v: "server" };
  assert.equal(latestPosition(local, newer)?.v, "server");
  assert.equal(latestPosition(newer, local)?.v, "server");
  assert.equal(latestPosition(local, { ...local, v: "tie" })?.v, "tie");
  assert.equal(latestPosition(null, newer), newer);
  assert.equal(latestPosition(local, null), local);
});
