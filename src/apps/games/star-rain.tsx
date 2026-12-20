import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Pause, Play, Star, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Stat } from "@/components/app-stage";
import { t } from "@/lib/i18n";
import { readScore, writeScore } from "@/lib/storage";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/cn";
import {
  CATCHER_W,
  FIELD_W,
  ROUND_SECONDS,
  TARGET_SCORE,
  createGame,
  moveCatcher,
  startGame,
  step,
  type StarRainState,
} from "@/lib/star-rain";

const GAME_ID = "star-rain";
const KEY_SPEED = 65; // field units per second

export function StarRainApp() {
  const lang = useAppStore((s) => s.lang);
  const L = (ar: string, en: string) => (lang === "ar" ? ar : en);

  const [game, setGame] = useState<StarRainState>(() => createGame());
  const [best, setBest] = useState(0);
  const [paused, setPaused] = useState(false);
  const [banner, setBanner] = useState(0); // level number to celebrate, 0 = none

  const gameRef = useRef(game);
  const pausedRef = useRef(false);
  const keysRef = useRef({ left: false, right: false });
  const fieldRef = useRef<HTMLDivElement>(null);
  const lastLevelRef = useRef(1);
  const bannerTimerRef = useRef(0);

  useEffect(() => {
    gameRef.current = game;
  }, [game]);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => {
    setBest(readScore(GAME_ID));
  }, []);
  useEffect(() => () => window.clearTimeout(bannerTimerRef.current), []);

  const start = useCallback(() => {
    const fresh = startGame(gameRef.current);
    gameRef.current = fresh;
    lastLevelRef.current = 1;
    setBanner(0);
    setPaused(false);
    setGame(fresh);
  }, []);

  // Main loop: advance the pure engine, apply held keys, watch level/best.
  useEffect(() => {
    if (game.status !== "playing") return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!pausedRef.current && gameRef.current.status === "playing") {
        let s = gameRef.current;
        const dir = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
        if (dir !== 0) s = moveCatcher(s, s.catcherX + dir * KEY_SPEED * dt);
        s = step(s, dt);
        if (s !== gameRef.current) {
          if (s.level > lastLevelRef.current) {
            lastLevelRef.current = s.level;
            setBanner(s.level);
            window.clearTimeout(bannerTimerRef.current);
            bannerTimerRef.current = window.setTimeout(() => setBanner(0), 1400);
          }
          if (s.status === "over") {
            setBest(writeScore(GAME_ID, s.score));
          }
          gameRef.current = s;
          setGame(s);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [game.status]);

  // Keyboard: arrows / A,D move, Space pauses.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") {
        keysRef.current.left = true;
        e.preventDefault();
      } else if (e.code === "ArrowRight" || e.code === "KeyD") {
        keysRef.current.right = true;
        e.preventDefault();
      } else if (e.code === "Space" && gameRef.current.status === "playing") {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") keysRef.current.left = false;
      if (e.code === "ArrowRight" || e.code === "KeyD") keysRef.current.right = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const pointToCatcher = useCallback((clientX: number) => {
    const el = fieldRef.current;
    if (!el || gameRef.current.status !== "playing" || pausedRef.current) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = ((clientX - rect.left) / rect.width) * FIELD_W;
    const next = moveCatcher(gameRef.current, x);
    if (next !== gameRef.current) {
      gameRef.current = next;
      setGame(next);
    }
  }, []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointToCatcher(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.buttons > 0 || e.pointerType === "touch") pointToCatcher(e.clientX);
  };

  const playing = game.status === "playing";
  const secondsLeft = Math.max(0, Math.ceil(game.timeLeft));

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={t(lang, "score")} value={game.score} />
        <Stat label={t(lang, "lives")} value={"♥".repeat(game.lives) + "♡".repeat(Math.max(0, 3 - game.lives))} />
        <Stat label={t(lang, "level")} value={game.level} />
        <Stat label={L("الوقت", "Time")} value={`${secondsLeft} ${L("ث", "s")}`} />
      </div>

      <div className="flex items-center gap-2 text-xs text-muted">
        <Trophy className="size-4 shrink-0" />
        <span>
          {L(`الهدف ${TARGET_SCORE} نقطة في ${ROUND_SECONDS} ثانية`, `Target ${TARGET_SCORE} points in ${ROUND_SECONDS} seconds`)}
          {" · "}
          {t(lang, "best")} {Math.max(best, game.status === "over" ? game.score : 0)}
        </span>
        <span
          className="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuenow={Math.min(game.score, TARGET_SCORE)}
          aria-valuemax={TARGET_SCORE}
        >
          <span
            className="block h-full rounded-full bg-primary transition-[width] duration-200"
            style={{ width: `${Math.min(100, (game.score / TARGET_SCORE) * 100)}%` }}
          />
        </span>
      </div>

      <Card className="relative overflow-hidden p-2">
        <div
          ref={fieldRef}
          dir="ltr"
          className="relative mx-auto aspect-[4/5] w-full max-w-md touch-none overflow-hidden rounded-lg bg-gradient-to-b from-indigo-950 via-slate-900 to-amber-950/40 select-none sm:aspect-square"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
        >
          {/* falling items */}
          {game.items.map((item) =>
            item.kind === "rock" ? (
              <div
                key={item.id}
                aria-hidden
                className="absolute rounded-[38%] border border-stone-400/60 bg-stone-500 shadow-inner"
                style={{
                  left: `${item.x - item.r}%`,
                  top: `${item.y - item.r}%`,
                  width: `${item.r * 2}%`,
                  aspectRatio: "1",
                  height: "auto",
                }}
              />
            ) : (
              <Star
                key={item.id}
                aria-hidden
                className={cn(
                  "absolute",
                  item.kind === "golden"
                    ? "fill-yellow-300 text-yellow-100 drop-shadow-[0_0_6px_rgba(253,224,71,0.9)]"
                    : "fill-amber-200 text-amber-100",
                )}
                style={{
                  left: `${item.x - item.r}%`,
                  top: `${item.y - item.r}%`,
                  width: `${item.r * 2}%`,
                  height: "auto",
                  aspectRatio: "1",
                }}
              />
            ),
          )}

          {/* catcher: a woven oasis basket */}
          <div
            aria-hidden
            className="absolute bottom-[4%] -translate-x-1/2"
            style={{ left: `${game.catcherX}%`, width: `${CATCHER_W}%` }}
          >
            <div className="mx-auto h-1.5 w-[86%] rounded-full bg-amber-200/90" />
            <div
              className="mx-auto h-6 w-full rounded-b-2xl rounded-t-sm border border-amber-900/70 shadow-md sm:h-7"
              style={{
                background:
                  "repeating-linear-gradient(45deg, #b45309 0 6px, #92400e 6px 12px), repeating-linear-gradient(-45deg, rgba(0,0,0,0.12) 0 6px, transparent 6px 12px)",
                backgroundBlendMode: "multiply",
              }}
            />
            <p className="mt-0.5 text-center text-[10px] font-medium text-amber-100/90">
              {L("سلّة الواحة", "Oasis basket")}
            </p>
          </div>

          {banner > 0 && playing && !paused && (
            <div className="pointer-events-none absolute inset-x-0 top-[16%] flex justify-center">
              <p className="rounded-full bg-primary px-4 py-2 text-base font-bold text-primary-foreground shadow-lg">
                {L(`المستوى ${banner} — أسرع!`, `Level ${banner} — faster!`)}
              </p>
            </div>
          )}

          {game.status !== "playing" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 p-4 text-center">
              {game.status === "over" && game.won ? (
                <Trophy className="size-10 fill-yellow-300 text-yellow-200" />
              ) : (
                <Star className="size-10 fill-amber-200 text-amber-100" />
              )}
              <p className="text-xl font-bold text-white">
                {game.status === "ready"
                  ? L("مطر النجوم", "Star Rain")
                  : game.won
                    ? L("فوز! بلغت الهدف", "You win! Target reached")
                    : game.endReason === "time"
                      ? L("انتهى الوقت", "Time is up")
                      : t(lang, "gameOver")}
              </p>
              <p className="max-w-xs text-sm leading-relaxed text-white/80">
                {game.status === "ready"
                  ? L(
                      "حرّك السلّة بالسحب أو الأسهم والتقط النجوم. النجمة الذهبية أغلى، والصخرة تُفقد قلباً. ثلاث قلوب فقط!",
                      "Drag or use the arrows to move the basket and catch the stars. Golden stars pay more; a rock costs a heart. Only three hearts!",
                    )
                  : `${t(lang, "score")} ${game.score} · ${t(lang, "best")} ${best} · ${t(lang, "level")} ${game.level}`}
              </p>
              <Button size="lg" className="min-h-11" onClick={start}>
                {game.status === "ready" ? t(lang, "start") : t(lang, "restart")}
              </Button>
            </div>
          )}

          {playing && paused && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60">
              <Pause className="size-12 fill-white text-white" />
              <p className="text-lg font-bold text-white">{t(lang, "pause")}</p>
              <Button size="lg" className="min-h-11" onClick={() => setPaused(false)}>
                {t(lang, "resume")}
              </Button>
            </div>
          )}
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-center gap-2">
        {playing && (
          <Button
            variant="secondary"
            className="min-h-11 min-w-28"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? t(lang, "resume") : t(lang, "pause")}
          >
            {paused ? (
              <Play className="size-5 fill-current" />
            ) : (
              <Pause className="size-5 fill-current" />
            )}
            {paused ? t(lang, "resume") : t(lang, "pause")}
          </Button>
        )}
        {game.status !== "ready" && (
          <Button variant="outline" className="min-h-11 min-w-28" onClick={start}>
            {t(lang, "newGame")}
          </Button>
        )}
      </div>
      <p className="text-center text-xs text-muted">
        {L("اسحب على السماء أو استخدم الأسهم ◀ ▶ — مسافة للإيقاف المؤقت", "Drag on the sky or use ◀ ▶ arrows — Space to pause")}
      </p>
    </div>
  );
}
