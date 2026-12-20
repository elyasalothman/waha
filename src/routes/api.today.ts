import { createFileRoute } from "@tanstack/react-router";
import { findCity } from "@/lib/cities";
import { civilDateInZone, formatHmInZone } from "@/lib/clock";
import { HIJRI_MONTHS, toHijri } from "@/lib/hijri";
import { getTimesInZone, nextPrayer, PRAYER_KEYS, PRAYER_LABELS, timesMap } from "@/lib/prayer";

/**
 * Agent-readable daily brief. One GET gives any agent — including the owner's
 * own assistant — today's date in both calendars, the day's prayer times and
 * the next prayer for a known city, and the market desk snapshot.
 * It serves public facts only: the owner's personal state (his money, his
 * reading positions, his commitments) is never exposed here; that lives
 * behind his authenticated Waha session.
 */
export const Route = createFileRoute("/api/today")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const city = findCity(url.searchParams.get("city") || "riyadh");
        const now = new Date();
        try {
          const civil = civilDateInZone(now, city.tz);
          const hijri = toHijri(civil);
          const hijriMonth = HIJRI_MONTHS.ar[hijri.hm - 1] ?? "";
          const pt = getTimesInZone(city.lat, city.lon, now, city.tz);
          const map = timesMap(pt);
          const next = nextPrayer(pt, now, city.tz);
          const times = PRAYER_KEYS.map((key) => ({
            key,
            label: PRAYER_LABELS[key].ar,
            labelEn: PRAYER_LABELS[key].en,
            time: formatHmInZone(map[key], city.tz),
            at: map[key].toISOString(),
          }));
          let market: unknown = null;
          try {
            const upstream = await fetch("https://market.alhajda.com/api/pulse", {
              signal: AbortSignal.timeout(8000),
            });
            if (upstream.ok) {
              const data = await upstream.json();
              if (Array.isArray(data.suggestions)) {
                market = {
                  generatedAt: typeof data.generated_at === "string" ? data.generated_at : null,
                  quotes: data.suggestions
                    .filter(
                      (q: { symbol?: unknown; refPrice?: unknown }) =>
                        typeof q.symbol === "string" &&
                        typeof q.refPrice === "number" &&
                        Number.isFinite(q.refPrice),
                    )
                    .slice(0, 6)
                    .map(
                      (q: {
                        symbol: string;
                        nameAr?: string;
                        refPrice: number;
                        currency?: string;
                        asOf?: string;
                        changePct?: number;
                        quoteSource?: string;
                      }) => ({
                        symbol: q.symbol,
                        name: q.nameAr || q.symbol,
                        price: q.refPrice,
                        currency: q.currency || "",
                        changePct:
                          typeof q.changePct === "number" && Number.isFinite(q.changePct)
                            ? q.changePct
                            : null,
                        at: typeof q.asOf === "string" ? q.asOf : null,
                        source: q.quoteSource || "",
                      }),
                    ),
                };
              }
            }
          } catch {
            /* The market leg is optional; the brief still stands without it. */
          }
          const pad = (n: number) => String(n).padStart(2, "0");
          const body = {
            service: "waha",
            kind: "daily-brief",
            version: 1,
            generatedAt: now.toISOString(),
            city: { id: city.id, name: city.ar, nameEn: city.en, timeZone: city.tz },
            date: {
              gregorian: `${civil.getFullYear()}-${pad(civil.getMonth() + 1)}-${pad(civil.getDate())}`,
              hijri: {
                day: hijri.hd,
                month: hijri.hm,
                monthName: hijriMonth,
                year: hijri.hy,
                text: `${hijri.hd} ${hijriMonth} ${hijri.hy}هـ`,
              },
            },
            prayer: {
              method: "Umm al-Qura",
              times,
              next: {
                key: next.key,
                label: PRAYER_LABELS[next.key].ar,
                time: formatHmInZone(next.at, city.tz),
                at: next.at.toISOString(),
                inMinutes: Math.max(0, Math.round((next.at.getTime() - now.getTime()) / 60000)),
              },
            },
            market,
            links: {
              waha: "https://waha.hajdah.com/",
              mohsen: "https://si.alhajda.com/",
              tahajjud: "https://tahajjud.alhajda.com/",
              marketDesk: "https://market.alhajda.com/",
              agentStart: "https://alhajda.com/albidaya/",
              agentConstitution: "https://alhajda.com/albidaya/agent-constitution.md",
            },
            note: "موجز عام بلا أي بيانات شخصية. حالة المالك الخاصة (ماله ومواضع قراءته والتزاماته) لا تُقدَّم هنا أبدًا؛ مكانها جلسته الموثقة داخل واحة.",
          };
          return Response.json(body, {
            headers: { "Cache-Control": "public, max-age=60", "X-Content-Type-Options": "nosniff" },
          });
        } catch {
          return Response.json(
            { error: "تعذّر إعداد موجز اليوم" },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});
