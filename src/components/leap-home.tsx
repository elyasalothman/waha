import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useSettings } from "@/store/settings-store";
import { HomeNews } from "./home-news";
import { HomeWeather } from "./home-weather";
import { DisplayBroadcast, DisplayDate, DisplayPrayer, DisplayReading, DisplayResearch } from "./home-display";
import { Analysts } from "./analysts";
import { MarketBrief } from "./market-brief";
import { HomeSpend } from "./home-spend";
import type { HomeWidgetId } from "@/lib/home-widgets";
import { homeShelfPlan, type MidadCard } from "@/lib/home-steady";
import type { ContinueHit } from "@/lib/books/continue-reading";
import { HomeContinue, HomePicks, HomeSaved } from "./home-steady";
import { subscribeHomeRefresh } from "@/lib/home-refresh";

type Plan = {
  resume: ContinueHit[];
  saved: ContinueHit[];
  daily: MidadCard | null;
  picks: MidadCard[];
};

function readPlan(widgets: readonly HomeWidgetId[]): Plan | null {
  if (typeof localStorage === "undefined") return null;
  return homeShelfPlan(localStorage, {
    continue: widgets.includes("continue"),
    saved: widgets.includes("saved"),
    reading: widgets.includes("reading"),
    picks: widgets.includes("picks"),
  });
}

function HomeSlot({
  id,
  plan,
  lang,
  segment,
}: {
  id: HomeWidgetId;
  plan: Plan | null;
  lang: "ar" | "en";
  segment: unknown;
}) {
  if (id === "weather") return <HomeWeather plain />;
  if (id === "headlines") return <HomeNews plain />;
  if (id === "broadcast") return <DisplayBroadcast />;
  if (id === "reading") return <DisplayReading book={plan ? plan.daily : undefined} />;
  if (id === "continue") return <HomeContinue items={plan?.resume ?? []} />;
  if (id === "saved") return <HomeSaved items={plan?.saved ?? []} />;
  if (id === "picks") return <HomePicks books={plan?.picks ?? []} />;
  if (id === "research") return <DisplayResearch />;
  if (id === "analysts") return <Analysts compact />;
  if (id === "prayer") return <DisplayPrayer />;
  if (id === "market") return <MarketBrief />;
  if (id === "money") return <HomeSpend lang={lang} segment={segment} />;
  return <DisplayDate />;
}

/** Display, plus one customization entry. Other controls live in settings and the app bar. */
export function LeapHome() {
  const widgets = useSettings((s) => s.settings.homeWidgets);
  const lang = useSettings((s) => s.settings.language);
  const segment = useSettings((s) => (s.settings.childMode ? "child" : "all"));
  const size = useSettings((s) => s.settings.homeSize);
  const ready = useSettings((s) => s.ready);
  const [plan, setPlan] = useState<Plan | null>(null);
  useEffect(() => {
    const read = () => setPlan(readPlan(widgets));
    read();
    return subscribeHomeRefresh(read);
  }, [widgets]);
  return (
    <div
      className={size === "compact" ? "mx-auto max-w-3xl space-y-3" : "mx-auto max-w-3xl space-y-5"}
      dir="rtl"
      data-home-display="only"
      data-home-size={size}
    >
      <header className="flex items-end justify-between gap-3 pt-2">
        <div>
          <p className="text-sm text-muted">🌿</p>
          <h1 className="font-display text-4xl tracking-tight text-fg">اليوم</h1>
        </div>
        <Link
          to="/settings"
          hash="home-display"
          className="inline-flex min-h-11 items-center rounded-full px-3 text-sm text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          تخصيص
        </Link>
      </header>
      {!ready ? (
        <p role="status" className="text-muted">
          جارٍ تحضير العرض…
        </p>
      ) : widgets.length === 0 ? (
        <p className="leading-8 text-muted">لا ودجات في هذا العرض.</p>
      ) : (
        widgets.map((id) => <HomeSlot key={id} id={id} plan={plan} lang={lang} segment={segment} />)
      )}
    </div>
  );
}
