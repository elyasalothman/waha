/**
 * Book reader counting contract.
 *
 * POST /api/book-open { ref } records one opening of a book: it always raises
 * the book's total-open counter, and when the caller carries a Waha session
 * it also upserts that reader's row (distinct registered readers + their own
 * open count). GET /api/book-open?ref=… (session required) reports
 * { ref, opens, registeredReaders }. Refs are short slug-like ids such as
 * "alhajda:edition2" — the same ids the reading-positions service uses.
 */

const REF_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,63}$/;

export function isBookRef(value: unknown): value is string {
  return typeof value === "string" && REF_PATTERN.test(value);
}

/** Validate a POST body; returns the book ref or null. */
export function parseBookOpen(value: unknown): { ref: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const ref = (value as Record<string, unknown>).ref;
  return isBookRef(ref) ? { ref } : null;
}

/** Validate a GET ?ref= parameter; falls back to the current book edition. */
export function bookRefFromQuery(value: string | null): string | null {
  if (value === null || value === "") return "alhajda:edition2";
  return isBookRef(value) ? value : null;
}
