import { createFileRoute } from "@tanstack/react-router";
import { parsePositionUpsert, type ReadingPosition } from "@/lib/reading-positions";

const headers = { "Cache-Control": "no-store" };

/**
 * Shared reading positions — see public/llms.txt for the published contract.
 * Session-authenticated only: 401 when signed out. Never deletes; an upsert
 * only replaces a row when its updatedAt is not older than the stored one
 * (latest-wins by updated_at).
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

async function handleGet(request: Request): Promise<Response> {
  const userId = await sessionUserId(request);
  if (!userId) return Response.json({ error: "سجّل الدخول أولًا." }, { status: 401, headers });
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql.query<{ kind: string; ref: string; position: unknown; updated_at: unknown }>(
    "select kind, ref, position, updated_at from reading_positions where user_id = $1 order by updated_at desc",
    [userId],
  );
  const positions: ReadingPosition[] = rows.map((r) => ({
    kind: r.kind as ReadingPosition["kind"],
    ref: r.ref,
    position: (typeof r.position === "string" ? JSON.parse(r.position) : r.position) as Record<string, unknown>,
    updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  }));
  return Response.json({ positions }, { headers });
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
  const parsed = parsePositionUpsert(input);
  if (!parsed) return Response.json({ error: "موضع قراءة غير صالح." }, { status: 400, headers });
  const updatedAt = parsed.updatedAt ?? new Date().toISOString();
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  // Latest-wins: a stale write must not overwrite a newer stored position.
  await sql.query(
    `insert into reading_positions (user_id, kind, ref, position, updated_at)
     values ($1, $2, $3, $4::jsonb, $5)
     on conflict (user_id, kind, ref) do update
       set position = excluded.position, updated_at = excluded.updated_at
       where reading_positions.updated_at <= excluded.updated_at`,
    [userId, parsed.kind, parsed.ref, JSON.stringify(parsed.position), updatedAt],
  );
  const rows = await sql.query<{ updated_at: unknown }>(
    "select updated_at from reading_positions where user_id = $1 and kind = $2 and ref = $3",
    [userId, parsed.kind, parsed.ref],
  );
  const stored = rows[0]?.updated_at;
  return Response.json(
    {
      position: {
        kind: parsed.kind,
        ref: parsed.ref,
        position: parsed.position,
        updatedAt: stored instanceof Date ? stored.toISOString() : String(stored ?? updatedAt),
      },
    },
    { headers },
  );
}

export const Route = createFileRoute("/api/positions")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          return await handleGet(request);
        } catch {
          return Response.json({ error: "تعذّر قراءة مواضع القراءة." }, { status: 503, headers });
        }
      },
      POST: async ({ request }) => {
        try {
          return await handleUpsert(request);
        } catch {
          return Response.json({ error: "تعذّر حفظ موضع القراءة." }, { status: 503, headers });
        }
      },
      PUT: async ({ request }) => {
        try {
          return await handleUpsert(request);
        } catch {
          return Response.json({ error: "تعذّر حفظ موضع القراءة." }, { status: 503, headers });
        }
      },
    },
  },
});
