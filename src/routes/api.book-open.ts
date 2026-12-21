import { createFileRoute } from "@tanstack/react-router";
import { bookRefFromQuery, parseBookOpen } from "@/lib/book-stats";

const headers = { "Cache-Control": "no-store" };

/**
 * Book reader counting — see src/lib/book-stats.ts and public/llms.txt.
 * POST records one opening: the total-open counter always rises, and a
 * signed-in caller also lands in book_readers (distinct registered readers).
 * POST never fails the reader's page: a storage problem answers
 * { counted: false } with 200 so the book's open beacon stays silent.
 * GET reports { ref, opens, registeredReaders } and requires a session.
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

async function handlePost(request: Request): Promise<Response> {
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "بيانات الطلب غير صالحة." }, { status: 400, headers });
  }
  const parsed = parseBookOpen(input);
  if (!parsed) return Response.json({ error: "معرّف كتاب غير صالح." }, { status: 400, headers });
  try {
    const userId = await sessionUserId(request);
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    await sql.query(
      `insert into book_open_counts (book_ref, opens) values ($1, 1)
       on conflict (book_ref) do update set opens = book_open_counts.opens + 1`,
      [parsed.ref],
    );
    if (userId) {
      await sql.query(
        `insert into book_readers (book_ref, user_id) values ($1, $2)
         on conflict (book_ref, user_id) do update
           set opens = book_readers.opens + 1, last_open_at = now()`,
        [parsed.ref, userId],
      );
    }
    return Response.json({ counted: true, registered: Boolean(userId) }, { headers });
  } catch {
    return Response.json({ counted: false }, { headers });
  }
}

async function handleGet(request: Request): Promise<Response> {
  const userId = await sessionUserId(request);
  if (!userId) return Response.json({ error: "سجّل الدخول أولًا." }, { status: 401, headers });
  const ref = bookRefFromQuery(new URL(request.url).searchParams.get("ref"));
  if (!ref) return Response.json({ error: "معرّف كتاب غير صالح." }, { status: 400, headers });
  try {
    const { getSql } = await import("@/lib/db");
    const sql = await getSql();
    const counts = await sql.query<{ opens: number | string }>(
      "select opens from book_open_counts where book_ref = $1",
      [ref],
    );
    const readers = await sql.query<{ count: number | string }>(
      "select count(*)::int as count from book_readers where book_ref = $1",
      [ref],
    );
    return Response.json(
      {
        ref,
        opens: Number(counts[0]?.opens ?? 0),
        registeredReaders: Number(readers[0]?.count ?? 0),
      },
      { headers },
    );
  } catch {
    return Response.json({ error: "تعذّر قراءة عدّاد القراء." }, { status: 503, headers });
  }
}

export const Route = createFileRoute("/api/book-open")({
  server: {
    handlers: {
      GET: async ({ request }) => handleGet(request),
      POST: async ({ request }) => handlePost(request),
    },
  },
});
