import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const AlhajdaReader = lazy(() => import("@/apps/books/alhajda-reader"));

/**
 * الطبعة الأولى من كتاب الهجدة، محفوظة كما هي لمن أرادها صراحة.
 * وجهة الكتاب الافتراضية في واحة هي الطبعة الجديدة (/books/alhajda
 * يحوّل إليها)، وهذا المسار لا يظهر في روابط التصفح العادية.
 */
export const Route = createFileRoute("/books_/alhajda-legacy")({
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
      { title: "كتاب الهجدة · الطبعة السابقة داخل واحة" },
      {
        name: "description",
        content:
          "الطبعة الأولى من الهجدة: أسئلة تغيّر ما نراه. محفوظة داخل واحة؛ الطبعة الجديدة هي وجهة الكتاب الحالية.",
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
