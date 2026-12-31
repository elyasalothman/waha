// إعدادات قياس الزوار المركزية — واحة (waha.hajdah.com)
// المواصفة: visitor-tracking-system-2026-12-30 (نظام التتبع الثلاثي: Cloudflare + Google + Microsoft/Bing)
// كل معرّفات القياس تعيش هنا فقط؛ لا تُنسخ في القوالب.

/**
 * Cloudflare Web Analytics — موقع hajdah.com الموحّد
 * site_tag: 59f48e35055b479d8d81fddffe81c2bc (أُنشئ 2026-12-30)
 * التوكن عام بطبيعته (يظهر في HTML الصفحات) وليس سرًّا.
 * ملاحظة تحقق بعد النشر: تأكد من لوحة Cloudflare أن بيانات waha.hajdah.com
 * تهبط في هذا الموقع؛ إن رفضها لأن الموقع مسجّل للنطاق الأب hajdah.com فقط،
 * أنشئ موقعًا مخصصًا لـ waha.hajdah.com وبدّل هذا التوكن وحده.
 */
export const CF_WA_TOKEN = "56bad05f57494135bfab1c54cd742102";

/** النطاق الإنتاجي الوحيد الذي يُفعَّل عليه القياس. */
export const ANALYTICS_HOSTNAME = "waha.hajdah.com";

/**
 * GA4 — يُلصق هنا معرّف القياس (G-XXXXXXXXXX) فور إنشائه من حساب Google.
 * ما دام فارغًا لا يُبنى وسم gtag ولا يُرسل أي شيء إلى Google.
 */
export const GA4_MEASUREMENT_ID = "G-QY2XE62H6K";

/**
 * سكربت إشارة Cloudflare Web Analytics.
 * التقارير تُرسل عبر alhajda.com/cdn-cgi/rum (نقطة RUM على نطاق مُمرَّر عبر
 * Cloudflare) لأن الإرسال المباشر إلى cloudflareinsights.com حُجب بـ CORS
 * من متصفحات الزوار — حل مُثبت منذ 5db01fe، أبقيناه كما هو وبدّلنا التوكن فقط.
 */
export function cfWebAnalyticsScript(): string {
  const beacon = JSON.stringify({
    token: CF_WA_TOKEN,
    spa: true,
    send: { to: "https://alhajda.com/cdn-cgi/rum" },
  });
  return (
    "(function(){if(location.hostname!==" +
    JSON.stringify(ANALYTICS_HOSTNAME) +
    ")return;var s=document.createElement(\"script\");s.defer=true;" +
    "s.src=\"https://static.cloudflareinsights.com/beacon.min.js\";" +
    "s.setAttribute(\"data-cf-beacon\",'" +
    beacon +
    "');document.head.appendChild(s);})();"
  );
}

/**
 * سكربت GA4 (gtag.js) — يرجع سلسلة فارغة ما دام GA4_MEASUREMENT_ID فارغًا،
 * فيُركَّب الوسم تلقائيًا في كل الصفحات بمجرد لصق المعرّف أعلاه.
 */
export function ga4Script(): string {
  if (!GA4_MEASUREMENT_ID) return "";
  const id = JSON.stringify(GA4_MEASUREMENT_ID);
  return (
    "(function(){if(location.hostname!==" +
    JSON.stringify(ANALYTICS_HOSTNAME) +
    ")return;var s=document.createElement(\"script\");s.async=true;" +
    "s.src=\"https://www.googletagmanager.com/gtag/js?id=\"+" +
    id +
    ";document.head.appendChild(s);window.dataLayer=window.dataLayer||[];" +
    "window.gtag=function(){window.dataLayer.push(arguments)};" +
    "window.gtag(\"js\",new Date());window.gtag(\"config\"," +
    id +
    ");})();"
  );
}
