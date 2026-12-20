/**
 * Books wiring for the shared reading-positions service (kind "book").
 *
 * Every books reader already keeps its resumable position in a local store
 * whose JSON row carries a `savedAt` ISO timestamp:
 * - curated readers (الهجدة، دليل التداول، القصص): `waha:curated:<…>` rows
 *   holding a CuratedReading; the resumable payload is { chapter, anchor }.
 * - library reader (منصة الكتب): `waha:reading:<id>` rows holding
 *   { chapter, paragraph, size, theme }; the payload is { chapter, paragraph }.
 *
 * The service ref is derived from the reader's existing storage key, so no
 * new id scheme is invented: `waha:curated:alhajda:edition1` →
 * `alhajda:edition1`, `waha:curated:story:<slug>` → `story:<slug>`,
 * `waha:reading:<id>` → `<id>`.
 *
 * Semantics mirror the Quran wiring in src/routes/quran.tsx exactly:
 * localStorage-first (restore instantly from local), reconcile with the
 * server latest-wins by updatedAt, seed the server from local when it has
 * no row yet, and write-through on change. Signed out or offline, every
 * helper quietly no-ops and local behavior is exactly as before.
 */
import {
  fetchServerPositions,
  latestPosition,
  pushServerPosition,
  type ReadingPosition,
} from "../reading-positions.ts";

export const EPOCH = "1970-01-01T00:00:00.000Z";

export type BookPositionEntry = {
  /** Resumable payload only (no savedAt, no display preferences). */
  position: Record<string, unknown>;
  updatedAt: string;
};

/** Derive the shared-service ref from a reader's existing localStorage key. */
export function bookRefFromStorageKey(storageKey: string): string | null {
  const match = /^waha:(?:curated|reading):(.+)$/.exec(storageKey);
  const ref = match?.[1]?.trim();
  return ref ? ref : null;
}

function validTimestamp(value: unknown): string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : EPOCH;
}

/**
 * Parse a reader's local store row into a sync entry: the resumable payload
 * (the row minus `savedAt`) plus its timestamp (epoch when the row predates
 * savedAt stamping, so any server copy wins and a missing one gets seeded).
 */
export function localBookEntry(
  raw: string | null,
  pick: (row: Record<string, unknown>) => Record<string, unknown>,
): BookPositionEntry | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const row = parsed as Record<string, unknown>;
  return { position: pick(row), updatedAt: validTimestamp(row.savedAt) };
}

/** The server row for one book ref, shaped like a local entry. */
export function serverBookEntry(rows: ReadingPosition[], ref: string): BookPositionEntry | null {
  const row = rows.find((r) => r.kind === "book" && r.ref === ref);
  return row ? { position: row.position, updatedAt: row.updatedAt } : null;
}

export type BookSyncOutcome =
  /** Server copy is newer: adopt its position (and persist it locally). */
  | { action: "adopt"; position: Record<string, unknown>; updatedAt: string }
  /** Local copy stands: it was pushed up, or the server is unreachable. */
  | { action: "local" }
  /** Nothing stored anywhere yet. */
  | { action: "none" };

/**
 * Reconcile one book's local entry with the server, Quran-style:
 * - signed out / offline → local stands, nothing is pushed;
 * - no server row → seed it from local (when local exists);
 * - both exist → latest-wins by updatedAt (server wins ties); a strictly
 *   newer local entry is pushed up so the server catches up.
 */
export async function syncBookPosition(
  ref: string,
  local: BookPositionEntry | null,
  fetchImpl: typeof fetch = fetch,
): Promise<BookSyncOutcome> {
  const rows = await fetchServerPositions(fetchImpl);
  if (!rows) return local ? { action: "local" } : { action: "none" };
  const server = serverBookEntry(rows, ref);
  if (!server) {
    if (!local) return { action: "none" };
    await pushServerPosition(
      {
        kind: "book",
        ref,
        position: local.position,
        updatedAt: local.updatedAt === EPOCH ? new Date().toISOString() : local.updatedAt,
      },
      fetchImpl,
    );
    return { action: "local" };
  }
  const winner = latestPosition(local, server);
  if (!winner) return { action: "none" };
  if (winner === server) {
    const same =
      local !== null && JSON.stringify(local.position) === JSON.stringify(server.position);
    return same
      ? { action: "local" }
      : { action: "adopt", position: server.position, updatedAt: server.updatedAt };
  }
  // Local is strictly newer: write it through so the server catches up.
  if (!local) return { action: "none" };
  await pushServerPosition(
    { kind: "book", ref, position: local.position, updatedAt: local.updatedAt },
    fetchImpl,
  );
  return { action: "local" };
}

/** Write-through upsert for a book position; no-ops signed out or offline. */
export function pushBookPosition(
  ref: string,
  position: Record<string, unknown>,
  updatedAt: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  return pushServerPosition({ kind: "book", ref, position, updatedAt }, fetchImpl);
}
