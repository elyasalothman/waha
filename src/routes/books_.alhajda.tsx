import { createFileRoute, redirect } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const AlhajdaReader = lazy(() => import("@/apps/books/alhajda-reader"));

/**
 * كتاب الهجدة الجديد هو وجهة كل روابط الكتاب (قرار إلياس 2026-12-21):
 * هذا المسار يحوّل مباشرة إلى الطبعة الجديدة الثابتة، والطبعة الأولى
 * تبقى محفوظة في مسارها الصريح /books/alhajda-legacy.
 */
export const Route = createFileRoute("/books_/alhajda")({
  beforeLoad: () => {
    throw redirect({ href: "/books/alhajda-v2/index.html", replace: true });
  },
  component: BookRoute,
  head: () => ({
    links: [
      {
        rel: "preload",
        as: "image",
        href: "/books/alhajda/assets/front-earth.webp",
        fetchPriority: "high",
      },
      {
        rel: "preload",
        href: "/books/alhajda/assets/fonts/NotoNaskhArabic-Regular.woff2",
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
    ],
    meta: [
      { title: "كتاب الهجدة · قراءة داخل واحة" },
      {
        name: "description",
        content:
          "الهجدة: أسئلة تغيّر ما نراه. قراءة بخط ومسافة وخلفية فاتحة أو سيبيا أو داكنة، تمرير أو صفحات، واستئناف للموضع، مع تحميل PDF.",
      },
    ],
  }),
});
function BookRoute() {
  return (
    <Suspense
      fallback={
        <div className="reader-layout min-h-screen" role="status">
          تحميل كتاب الهجدة…
        </div>
      }
    >
      <AlhajdaReader />
    </Suspense>
  );
}
