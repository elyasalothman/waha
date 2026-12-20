import { createFileRoute } from "@tanstack/react-router";
import { parseHissatiProgressUpsert } from "@/lib/hissati-sync";
import { sanitizeProgress, type HissatiProgress } from "@/lib/hissati";

const headers = { "Cache-Control": "no-store" };

/**
 * Hissati progress sync — see public/llms.txt for the published contract.
 * Session-authenticated only: 401 when signed out. One row per user, never
 * deleted; an upsert only replaces the stored payload when its updatedAt is
 * not older than the stored one (latest-wins by updated_at). Clients merge
 * monotonically before pushing (see src/lib/hissati-sync.ts), so a replace
 * never loses lessons, points or streak data.
 */
async function sessionUserId(request: Request): Promise<string | null> {
  try {
    const { auth } = await import("@/lib/auth/server");
    const session = await auth.api.getSession({ headers: request.headers });
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
}

function toIso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

async function handleGet(request: Request): Promise<Response> {
  const userId = await sessionUserId(request);
  if (!userId) return Response.json({ error: "سجّل الدخول أولًا." }, { status: 401, headers });
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql.query<{ progress: unknown; updated_at: unknown }>(
    "select progress, updated_at from hissati_progress where user_id = $1",
    [userId],
  );
  const row = rows[0];
  if (!row) return Response.json({ progress: null, updatedAt: null }, { headers });
  const stored = typeof row.progress === "string" ? JSON.parse(row.progress) : row.progress;
  const progress: HissatiProgress = sanitizeProgress(stored);
  return Response.json({ progress, updatedAt: toIso(row.updated_at) }, { headers });
}

async function handleUpsert(request: Request): Promise<Response> {
  const userId = await sessionUserId(request);
  if (!userId) return Response.json({ error: "سجّل الدخول أولًا." }, { status: 401, headers });
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "بيانات الطلب غير صالحة." }, { status: 400, headers });
  }
  const parsed = parseHissatiProgressUpsert(input);
  if (!parsed) return Response.json({ error: "تقدّم حصتي غير صالح." }, { status: 400, headers });
  const updatedAt = parsed.updatedAt ?? new Date().toISOString();
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  // Latest-wins: a stale write must not overwrite a newer stored payload.
  await sql.query(
    `insert into hissati_progress (user_id, progress, updated_at)
     values ($1, $2::jsonb, $3)
     on conflict (user_id) do update
       set progress = excluded.progress, updated_at = excluded.updated_at
       where hissati_progress.updated_at <= excluded.updated_at`,
    [userId, JSON.stringify(parsed.progress), updatedAt],
  );
  const rows = await sql.query<{ progress: unknown; updated_at: unknown }>(
    "select progress, updated_at from hissati_progress where user_id = $1",
    [userId],
  );
  const stored = rows[0];
  const storedProgress = stored
    ? sanitizeProgress(typeof stored.progress === "string" ? JSON.parse(stored.progress) : stored.progress)
    : parsed.progress;
  return Response.json(
    { progress: storedProgress, updatedAt: stored ? toIso(stored.updated_at) : updatedAt },
    { headers },
  );
}

export const Route = createFileRoute("/api/hissati-progress")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          return await handleGet(request);
        } catch {
          return Response.json({ error: "تعذّر قراءة تقدّم حصتي." }, { status: 503, headers });
        }
      },
      POST: async ({ request }) => {
        try {
          return await handleUpsert(request);
        } catch {
          return Response.json({ error: "تعذّر حفظ تقدّم حصتي." }, { status: 503, headers });
        }
      },
      PUT: async ({ request }) => {
        try {
          return await handleUpsert(request);
        } catch {
          return Response.json({ error: "تعذّر حفظ تقدّم حصتي." }, { status: 503, headers });
        }
      },
    },
  },
});
