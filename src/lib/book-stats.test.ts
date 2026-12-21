import test from "node:test";
import assert from "node:assert/strict";
import { bookRefFromQuery, isBookRef, parseBookOpen } from "./book-stats.ts";

test("book open accepts the current edition ref", () => {
  assert.deepEqual(parseBookOpen({ ref: "alhajda:edition2" }), { ref: "alhajda:edition2" });
  assert.equal(isBookRef("alhajda:edition2"), true);
  assert.equal(isBookRef("story:al-dalla"), true);
});

test("book open rejects malformed refs and bodies", () => {
  assert.equal(parseBookOpen(null), null);
  assert.equal(parseBookOpen("alhajda:edition2"), null);
  assert.equal(parseBookOpen({}), null);
  assert.equal(parseBookOpen({ ref: "" }), null);
  assert.equal(parseBookOpen({ ref: "Alhajda Edition" }), null);
  assert.equal(parseBookOpen({ ref: "a".repeat(65) }), null);
  assert.equal(parseBookOpen({ ref: "../etc/passwd" }), null);
});

test("book ref query defaults to the current edition and validates input", () => {
  assert.equal(bookRefFromQuery(null), "alhajda:edition2");
  assert.equal(bookRefFromQuery(""), "alhajda:edition2");
  assert.equal(bookRefFromQuery("alhajda:edition1"), "alhajda:edition1");
  assert.equal(bookRefFromQuery("bad ref!"), null);
});
