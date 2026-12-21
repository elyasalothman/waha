import test from "node:test";
import assert from "node:assert/strict";
import { continueReading, savedReading } from "./continue-reading.ts";

test("continue reading uses a saved chapter and ignores a book still on the first page", () => {
  const values = new Map<string, string>([
    ["waha:curated:story:al-dalla", JSON.stringify({ chapter: 2, anchor: null, savedAt: "2026-11-07T10:00:00.000Z" })],
    ["waha:reading:midad-elevator-key", JSON.stringify({ chapter: 0, paragraph: 0 })],
    ["waha:curated:alhajda:edition1", JSON.stringify({ chapter: 1, savedAt: "2026-11-06T10:00:00.000Z" })],
    ["waha:reading:not-a-book", JSON.stringify({ chapter: 4, paragraph: 2, savedAt: "2026-11-08T10:00:00.000Z" })],
  ]);
  const hits = continueReading({ getItem: (key) => values.get(key) ?? null });
  assert.deepEqual(
    hits.map((item) => item.href),
    ["/books/stories/al-dalla", "/books/alhajda-legacy"],
  );
  assert.equal(hits[0]?.detail, "الفصل 3 من 6");
  assert.equal(hits[1]?.title, "الهجدة");
});

test("continue reading resumes the new Alhajda edition from its scroll ratio", () => {
  const values = new Map<string, string>([
    [
      "alhajdaBookV2Pos",
      JSON.stringify({ y: 4200, ratio: 0.35, anchor: "s2", savedAt: "2026-12-21T10:00:00.000Z" }),
    ],
  ]);
  const hits = continueReading({ getItem: (key) => values.get(key) ?? null });
  assert.deepEqual(
    hits.map((item) => item.href),
    ["/books/alhajda-v2/index.html"],
  );
  assert.equal(hits[0]?.detail, "الكتاب الجديد · قرأت 35٪");
});

test("a barely opened new edition does not count as continue-reading", () => {
  const hits = continueReading({
    getItem: (key) =>
      key === "alhajdaBookV2Pos"
        ? JSON.stringify({ y: 40, ratio: 0.01, savedAt: "2026-12-21T10:00:00.000Z" })
        : null,
  });
  assert.deepEqual(hits, []);
});

test("saved reading uses the shelf and bookmarks, not an unread book", () => {
  const values = new Map<string, string>([
    ["waha:reading-shelf", JSON.stringify(["midad-elevator-key", "missing"])],
    ["waha:curated:alhajda:edition1", JSON.stringify({ chapter: 0, bookmarks: [{ chapter: 2, anchor: null }] })],
    ["waha:curated:story:al-dalla", JSON.stringify({ chapter: 0, bookmarks: [] })],
  ]);
  const hits = savedReading({ getItem: (key) => values.get(key) ?? null });
  assert.deepEqual(
    hits.map((item) => item.href),
    ["/books/library/midad-elevator-key", "/books/alhajda-legacy"],
  );
});

test("opening the first chapter does not count as continue-reading", () => {
  const hits = continueReading({
    getItem: () => JSON.stringify({ chapter: 0, anchor: "tg-p-0", bookmarks: [] }),
  });
  assert.deepEqual(hits, []);
});

test("damaged continue records are skipped", () => {
  const hits = continueReading({
    getItem: (key) => (key.endsWith("al-dalla") ? "{chapter:2}" : "null"),
  });
  assert.deepEqual(hits, []);
});
