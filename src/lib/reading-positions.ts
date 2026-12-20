/**
 * Shared reading-position contract (Waha ↔ Tahajjud adoptable).
 *
 * Semantics: never-delete, latest-wins by `updatedAt`.
 * - kind "quran": position is { surah: 1..114, ayah: 1..286 }, ref is "".
 * - kind "book": position is an opaque reader payload object, ref is the book id.
 * Server endpoint: GET/POST/PUT /api/positions (session-authenticated, 401 signed out).
 * Clients are localStorage-first: read local instantly, then fetch the server
 * copy and adopt whichever side has the later updatedAt; writes go to local
 * first and write-through to the server when signed in.
 */
import { validPosition } from "./quran.ts";

export type ReadingPositionKind = "quran" | "book";

export type ReadingPosition = {
  kind: ReadingPositionKind;
  ref: string;
  position: Record<string, unknown>;
  updatedAt: string;
};

export function isReadingPositionKind(value: unknown): value is ReadingPositionKind {
  return value === "quran" || value === "book";
}

/** Validate an incoming upsert payload; returns a normalized row or null. */
export function parsePositionUpsert(value: unknown): Omit<ReadingPosition, "updatedAt"> & { updatedAt?: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!isReadingPositionKind(row.kind)) return null;
  const ref = row.ref === undefined ? "" : row.ref;
  if (typeof ref !== "string" || ref.length > 200) return null;
  if (!row.position || typeof row.position !== "object" || Array.isArray(row.position)) return null;
  if (JSON.stringify(row.position).length > 4096) return null;
  const updatedAt =
    typeof row.updatedAt === "string" && !Number.isNaN(Date.parse(row.updatedAt)) ? row.updatedAt : undefined;
  if (row.kind === "quran") {
    const quran = validPosition(row.position);
    if (!quran) return null;
    return { kind: "quran", ref: "", position: { ...quran }, ...(updatedAt ? { updatedAt } : {}) };
  }
  return { kind: row.kind, ref, position: row.position as Record<string, unknown>, ...(updatedAt ? { updatedAt } : {}) };
}

/** Latest-wins: return the row with the later updatedAt (server wins ties). */
export function latestPosition<T extends { updatedAt: string }>(local: T | null, server: T | null): T | null {
  if (!local) return server;
  if (!server) return local;
  return Date.parse(server.updatedAt) >= Date.parse(local.updatedAt) ? server : local;
}

/** Fetch the signed-in user's positions; null when signed out or offline. */
export async function fetchServerPositions(fetchImpl: typeof fetch = fetch): Promise<ReadingPosition[] | null> {
  try {
    const res = await fetchImpl("/api/positions", { cache: "no-store" });
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!data || typeof data !== "object" || !Array.isArray((data as { positions?: unknown }).positions)) return null;
    return (data as { positions: ReadingPosition[] }).positions;
  } catch {
    return null;
  }
}

/** Write-through upsert; silently no-ops when signed out or offline. */
export async function pushServerPosition(
  input: { kind: ReadingPositionKind; ref?: string; position: Record<string, unknown>; updatedAt: string },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl("/api/positions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return res.ok;
  } catch {
    return false;
  }
}
