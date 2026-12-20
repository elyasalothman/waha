import test from "node:test";
import assert from "node:assert/strict";
import {
  EPOCH,
  bookRefFromStorageKey,
  localBookEntry,
  pushBookPosition,
  serverBookEntry,
  syncBookPosition,
} from "./book-position.ts";
import type { ReadingPosition } from "../reading-positions.ts";

const curatedPick = (row: Record<string, unknown>) => ({
  chapter: row.chapter,
  anchor: row.anchor ?? null,
});

test("refs derive from the readers' existing storage keys", () => {
  assert.equal(bookRefFromStorageKey("waha:curated:alhajda:edition1"), "alhajda:edition1");
  assert.equal(
    bookRefFromStorageKey("waha:curated:trading-guide:20261007"),
    "trading-guide:20261007",
  );
  assert.equal(bookRefFromStorageKey("waha:curated:story:layla"), "story:layla");
  assert.equal(bookRefFromStorageKey("waha:reading:midad-42"), "midad-42");
  assert.equal(bookRefFromStorageKey("waha:reading-shelf"), null);
  assert.equal(bookRefFromStorageKey("waha-quran-position"), null);
  assert.equal(bookRefFromStorageKey("waha:curated:"), null);
  assert.equal(bookRefFromStorageKey(""), null);
});

test("local entries keep the resumable payload and the savedAt timestamp", () => {
  const raw = JSON.stringify({
    chapter: 3,
    anchor: "p-9",
    fontSize: 28,
    savedAt: "2026-12-20T10:00:00.000Z",
  });
  assert.deepEqual(localBookEntry(raw, curatedPick), {
    position: { chapter: 3, anchor: "p-9" },
    updatedAt: "2026-12-20T10:00:00.000Z",
  });
});

test("local entries without a usable savedAt fall back to the epoch", () => {
  const entry = localBookEntry(JSON.stringify({ chapter: 1, anchor: null }), curatedPick);
  assert.equal(entry?.updatedAt, EPOCH);
  const bad = localBookEntry(JSON.stringify({ chapter: 1, savedAt: "soon" }), curatedPick);
  assert.equal(bad?.updatedAt, EPOCH);
});

test("unparseable or non-object local rows yield no entry", () => {
  assert.equal(localBookEntry(null, curatedPick), null);
  assert.equal(localBookEntry("{broken", curatedPick), null);
  assert.equal(localBookEntry("[1,2]", curatedPick), null);
  assert.equal(localBookEntry("42", curatedPick), null);
});

test("server entries match on kind book and ref only", () => {
  const rows: ReadingPosition[] = [
    { kind: "quran", ref: "", position: { surah: 1, ayah: 1 }, updatedAt: "2026-12-20T00:00:00.000Z" },
    { kind: "book", ref: "story:layla", position: { chapter: 2, anchor: null }, updatedAt: "2026-12-20T01:00:00.000Z" },
    { kind: "book", ref: "story:omar", position: { chapter: 5, anchor: null }, updatedAt: "2026-12-20T02:00:00.000Z" },
  ];
  assert.deepEqual(serverBookEntry(rows, "story:layla"), {
    position: { chapter: 2, anchor: null },
    updatedAt: "2026-12-20T01:00:00.000Z",
  });
  assert.equal(serverBookEntry(rows, "story:missing"), null);
});

type Call = { url: string; method: string; body?: Record<string, unknown> };

function fakeFetch(handler: (call: Call) => { ok: boolean; body?: unknown }) {
  const calls: Call[] = [];
  const impl = (async (url: unknown, init?: { method?: string; body?: string }) => {
    const call: Call = {
      url: String(url),
      method: init?.method ?? "GET",
      ...(init?.body ? { body: JSON.parse(init.body) as Record<string, unknown> } : {}),
    };
    calls.push(call);
    const result = handler(call);
    return { ok: result.ok, json: async () => result.body ?? {} } as Response;
  }) as unknown as typeof fetch;
  return { calls, impl };
}

const T1 = "2026-12-20T10:00:00.000Z";
const T2 = "2026-12-20T11:00:00.000Z";

test("guests (401) keep local behavior and nothing is pushed", async () => {
  const { calls, impl } = fakeFetch(() => ({ ok: false }));
  const local = { position: { chapter: 3, anchor: null }, updatedAt: T1 };
  assert.deepEqual(await syncBookPosition("story:layla", local, impl), { action: "local" });
  assert.deepEqual(await syncBookPosition("story:layla", null, impl), { action: "none" });
  assert.equal(calls.filter((c) => c.method === "POST").length, 0);
});

test("offline fetch failures keep local behavior", async () => {
  const impl = (async () => {
    throw new Error("offline");
  }) as unknown as typeof fetch;
  const local = { position: { chapter: 1, anchor: null }, updatedAt: T1 };
  assert.deepEqual(await syncBookPosition("story:layla", local, impl), { action: "local" });
});

test("a newer server copy is adopted (latest-wins)", async () => {
  const { impl } = fakeFetch((call) =>
    call.method === "GET"
      ? {
          ok: true,
          body: {
            positions: [
              { kind: "book", ref: "story:layla", position: { chapter: 7, anchor: "p-2" }, updatedAt: T2 },
            ],
          },
        }
      : { ok: true },
  );
  const outcome = await syncBookPosition(
    "story:layla",
    { position: { chapter: 3, anchor: null }, updatedAt: T1 },
    impl,
  );
  assert.deepEqual(outcome, { action: "adopt", position: { chapter: 7, anchor: "p-2" }, updatedAt: T2 });
});

test("the server wins timestamp ties when the payload differs", async () => {
  const { impl } = fakeFetch((call) =>
    call.method === "GET"
      ? {
          ok: true,
          body: {
            positions: [
              { kind: "book", ref: "story:layla", position: { chapter: 9, anchor: null }, updatedAt: T1 },
            ],
          },
        }
      : { ok: true },
  );
  const outcome = await syncBookPosition(
    "story:layla",
    { position: { chapter: 3, anchor: null }, updatedAt: T1 },
    impl,
  );
  assert.equal(outcome.action, "adopt");
});

test("identical payloads need no adoption even when the server is newer", async () => {
  const { impl } = fakeFetch((call) =>
    call.method === "GET"
      ? {
          ok: true,
          body: {
            positions: [
              { kind: "book", ref: "story:layla", position: { chapter: 3, anchor: null }, updatedAt: T2 },
            ],
          },
        }
      : { ok: true },
  );
  const outcome = await syncBookPosition(
    "story:layla",
    { position: { chapter: 3, anchor: null }, updatedAt: T1 },
    impl,
  );
  assert.deepEqual(outcome, { action: "local" });
});

test("a strictly newer local copy is pushed up to the server", async () => {
  const { calls, impl } = fakeFetch((call) =>
    call.method === "GET"
      ? {
          ok: true,
          body: {
            positions: [
              { kind: "book", ref: "story:layla", position: { chapter: 1, anchor: null }, updatedAt: T1 },
            ],
          },
        }
      : { ok: true },
  );
  const outcome = await syncBookPosition(
    "story:layla",
    { position: { chapter: 4, anchor: "p-1" }, updatedAt: T2 },
    impl,
  );
  assert.deepEqual(outcome, { action: "local" });
  const post = calls.find((c) => c.method === "POST");
  assert.deepEqual(post?.body, {
    kind: "book",
    ref: "story:layla",
    position: { chapter: 4, anchor: "p-1" },
    updatedAt: T2,
  });
});

test("a missing server row is seeded from local; no local means no write", async () => {
  const { calls, impl } = fakeFetch((call) =>
    call.method === "GET" ? { ok: true, body: { positions: [] } } : { ok: true },
  );
  const local = { position: { chapter: 2, anchor: null }, updatedAt: T1 };
  assert.deepEqual(await syncBookPosition("alhajda:edition1", local, impl), { action: "local" });
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
  assert.deepEqual(await syncBookPosition("alhajda:edition1", null, impl), { action: "none" });
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
});

test("pushBookPosition posts a book upsert and reports failure quietly", async () => {
  const { calls, impl } = fakeFetch(() => ({ ok: true }));
  assert.equal(await pushBookPosition("midad-42", { chapter: 1, paragraph: 5 }, T1, impl), true);
  assert.deepEqual(calls[0]?.body, {
    kind: "book",
    ref: "midad-42",
    position: { chapter: 1, paragraph: 5 },
    updatedAt: T1,
  });
  const failing = (async () => ({ ok: false }) as Response) as unknown as typeof fetch;
  assert.equal(await pushBookPosition("midad-42", { chapter: 1, paragraph: 5 }, T1, failing), false);
});
