import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { Coins, FastForward, Heart, Pause, Play, Swords, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Stat } from "@/components/app-stage";
import { t } from "@/lib/i18n";
import { useAppStore } from "@/store/app-store";
import {
  CASTLE,
  COLS,
  DIFFICULTIES,
  INTERMISSION,
  MAX_LEVEL,
  ROWS,
  SPAWN,
  TOWERS,
  canPlace,
  createGame,
  currentPath,
  enemiesLeft,
  placeTower,
  scoreOf,
  sellTower,
  sellValue,
  setTargetMode,
  startWave,
  step,
  towerAt,
  towerStats,
  upgradeCost,
  upgradeTower,
  type BastionState,
  type Difficulty,
  type Phase,
  type TargetMode,
  type TowerKind,
} from "@/lib/bastion/engine";
import { FINAL_WAVE } from "@/lib/bastion/waves";
import { loadSave, recordRun, writeSave, type BastionSave } from "@/lib/bastion/save";

const CELL = 60;
const W = COLS * CELL;
const H = ROWS * CELL;

const TOWER_INFO: Record<TowerKind, { ar: string; en: string; roleAr: string; roleEn: string; color: string }> = {
  arrow: { ar: "برج السهام", en: "Arrow tower", roleAr: "سريع الرمي ويصيب الطائرين", roleEn: "Fast shots, hits flyers", color: "#4ade80" },
  cannon: { ar: "المدفع", en: "Cannon", roleAr: "انفجار جماعي ضد الأرضيين", roleEn: "Splash damage vs ground", color: "#f97316" },
  frost: { ar: "برج الصقيع", en: "Frost tower", roleAr: "يبطئ الأعداء الأرضيين", roleEn: "Slows ground enemies", color: "#7dd3fc" },
  marksman: { ar: "القنّاص", en: "Marksman", roleAr: "بعيد المدى، يخترق الدروع ويصيب الطائرين", roleEn: "Long range, pierces armor, hits flyers", color: "#c084fc" },
};
const TOWER_KINDS: TowerKind[] = ["arrow", "cannon", "frost", "marksman"];

const MODES: { id: TargetMode; ar: string; en: string }[] = [
  { id: "first", ar: "الأول", en: "First" },
  { id: "last", ar: "الأخير", en: "Last" },
  { id: "strongest", ar: "الأقوى", en: "Strongest" },
  { id: "weakest", ar: "الأضعف", en: "Weakest" },
];

const DIFFS: { id: Difficulty; ar: string; en: string }[] = [
  { id: "easy", ar: "سهلة", en: "Easy" },
  { id: "normal", ar: "عادية", en: "Normal" },
  { id: "hard", ar: "صعبة", en: "Hard" },
];

const ENEMY_COLORS: Record<string, string> = {
  runner: "#fb923c",
  soldier: "#a3e635",
  shielded: "#2dd4bf",
  armored: "#94a3b8",
  flyer: "#f472b6",
  boss: "#ef4444",
};

function draw(ctx: CanvasRenderingContext2D, s: BastionState, selected: { x: number; y: number } | null) {
  ctx.clearRect(0, 0, W, H);
  // ground
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? "#23351f" : "#1d2d1a";
      ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  }
  // path
  const path = currentPath(s);
  if (path.length) {
    ctx.strokeStyle = "rgba(214, 178, 106, 0.55)";
    ctx.lineWidth = CELL * 0.52;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo((SPAWN.x + 0.5) * CELL, (SPAWN.y + 0.5) * CELL);
    for (const c of path) ctx.lineTo((c.x + 0.5) * CELL, (c.y + 0.5) * CELL);
    ctx.stroke();
    ctx.strokeStyle = "rgba(120, 84, 40, 0.35)";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.moveTo((SPAWN.x + 0.5) * CELL, (SPAWN.y + 0.5) * CELL);
    for (const c of path) ctx.lineTo((c.x + 0.5) * CELL, (c.y + 0.5) * CELL);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // grid lines
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath();
    ctx.moveTo(x * CELL, 0);
    ctx.lineTo(x * CELL, H);
    ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * CELL);
    ctx.lineTo(W, y * CELL);
    ctx.stroke();
  }
  // spawn portal
  const sx = (SPAWN.x + 0.5) * CELL;
  const sy = (SPAWN.y + 0.5) * CELL;
  ctx.fillStyle = "#7f1d1d";
  ctx.beginPath();
  ctx.arc(sx, sy, CELL * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#fca5a5";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#fecaca";
  ctx.font = `bold ${CELL * 0.34}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("✦", sx, sy + 1);
  // castle
  const cx = CASTLE.x * CELL;
  const cy = CASTLE.y * CELL;
  ctx.fillStyle = "#78716c";
  ctx.fillRect(cx + 8, cy + 16, CELL - 16, CELL - 20);
  ctx.fillStyle = "#57534e";
  for (let i = 0; i < 3; i++) ctx.fillRect(cx + 8 + i * 16, cy + 6, 10, 14);
  ctx.fillStyle = "#44403c";
  ctx.fillRect(cx + CELL / 2 - 6, cy + CELL - 22, 12, 18);
  ctx.strokeStyle = "#fbbf24";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx + CELL / 2, cy + 6);
  ctx.lineTo(cx + CELL / 2, cy - 4);
  ctx.stroke();
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.moveTo(cx + CELL / 2, cy - 4);
  ctx.lineTo(cx + CELL / 2 + 12, cy + 1);
  ctx.lineTo(cx + CELL / 2, cy + 6);
  ctx.fill();

  // range ring for the selected tower
  const selTower = selected ? towerAt(s, selected.x, selected.y) : undefined;
  if (selTower) {
    const st = towerStats(selTower.kind, selTower.level);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc((selTower.x + 0.5) * CELL, (selTower.y + 0.5) * CELL, st.range * CELL, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (selected) {
    ctx.strokeStyle = "#facc15";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(selected.x * CELL + 2, selected.y * CELL + 2, CELL - 4, CELL - 4);
  }

  // towers
  for (const tw of s.towers) {
    const info = TOWER_INFO[tw.kind];
    const px = (tw.x + 0.5) * CELL;
    const py = (tw.y + 0.5) * CELL;
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(px, py + CELL * 0.3, CELL * 0.3, CELL * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#44403c";
    ctx.fillRect(px - 15, py - 6, 30, 20);
    ctx.fillStyle = info.color;
    if (tw.kind === "arrow") {
      ctx.beginPath();
      ctx.moveTo(px, py - 24);
      ctx.lineTo(px + 13, py - 4);
      ctx.lineTo(px - 13, py - 4);
      ctx.closePath();
      ctx.fill();
    } else if (tw.kind === "cannon") {
      ctx.beginPath();
      ctx.arc(px, py - 8, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1c1917";
      ctx.fillRect(px + 4, py - 12, 16, 7);
    } else if (tw.kind === "frost") {
      ctx.beginPath();
      ctx.moveTo(px, py - 25);
      ctx.lineTo(px + 11, py - 6);
      ctx.lineTo(px, py + 2);
      ctx.lineTo(px - 11, py - 6);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillRect(px - 5, py - 26, 10, 22);
      ctx.beginPath();
      ctx.arc(px, py - 26, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // level pips
    ctx.fillStyle = "#fde68a";
    for (let i = 0; i < tw.level; i++) {
      ctx.beginPath();
      ctx.arc(px - 8 + i * 8, py + 19, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // shot tracers
  for (const fx of s.effects) {
    const a = Math.max(0, Math.min(1, fx.ttl / fx.max));
    ctx.strokeStyle = TOWER_INFO[fx.kind].color;
    ctx.globalAlpha = a;
    ctx.lineWidth = fx.kind === "cannon" ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo((fx.x1 + 0.5) * CELL, (fx.y1 + 0.5) * CELL);
    ctx.lineTo((fx.x2 + 0.5) * CELL, (fx.y2 + 0.5) * CELL);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // enemies
  for (const e of s.enemies) {
    if (!e.alive) continue;
    const px = (e.x + 0.5) * CELL;
    const py = (e.y + 0.5) * CELL;
    const boss = e.kind === "boss";
    const r = boss ? CELL * 0.42 : e.kind === "armored" ? CELL * 0.3 : CELL * 0.26;
    const lift = e.flying ? 12 : 0;
    if (e.flying) {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(px, py + 14, r * 0.8, r * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const ey = py - lift;
    // wings for flyers
    if (e.flying) {
      ctx.fillStyle = "rgba(249,168,212,0.85)";
      ctx.beginPath();
      ctx.moveTo(px - 4, ey - 2);
      ctx.lineTo(px - r - 10, ey - 12);
      ctx.lineTo(px - r - 4, ey + 4);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(px + 4, ey - 2);
      ctx.lineTo(px + r + 10, ey - 12);
      ctx.lineTo(px + r + 4, ey + 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = ENEMY_COLORS[e.kind] ?? "#e5e7eb";
    if (e.kind === "armored") {
      ctx.fillRect(px - r, ey - r, r * 2, r * 2);
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 2;
      ctx.strokeRect(px - r, ey - r, r * 2, r * 2);
      ctx.beginPath();
      ctx.moveTo(px - r, ey);
      ctx.lineTo(px + r, ey);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(px, ey, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (e.kind === "runner") {
      ctx.strokeStyle = "#ffedd5";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px - r - 8, ey - 4);
      ctx.lineTo(px - r - 1, ey - 4);
      ctx.moveTo(px - r - 10, ey + 3);
      ctx.lineTo(px - r - 2, ey + 3);
      ctx.stroke();
    }
    if (e.kind === "soldier" || boss) {
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.beginPath();
      ctx.arc(px, ey - 2, r, Math.PI * 1.05, Math.PI * 1.95);
      ctx.fill();
    }
    if (boss) {
      ctx.fillStyle = "#fbbf24";
      ctx.beginPath();
      ctx.moveTo(px - r * 0.7, ey - r * 0.8);
      ctx.lineTo(px - r * 0.35, ey - r * 1.25);
      ctx.lineTo(px, ey - r * 0.85);
      ctx.lineTo(px + r * 0.35, ey - r * 1.25);
      ctx.lineTo(px + r * 0.7, ey - r * 0.8);
      ctx.closePath();
      ctx.fill();
    }
    // shield ring
    if (e.maxShield > 0 && e.shield > 0) {
      ctx.strokeStyle = "rgba(125,211,252,0.9)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, ey, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    // slowed tint
    if (s.time < e.slowUntil) {
      ctx.fillStyle = "rgba(125,211,252,0.35)";
      ctx.beginPath();
      ctx.arc(px, ey, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // hp bar (hp green, remaining shield as light segment)
    const total = e.maxHp + e.maxShield;
    const bw = Math.max(30, r * 2);
    const bx = px - bw / 2;
    const by = ey - r - 12;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(bx, by, bw, 5);
    if (total > 0) {
      ctx.fillStyle = "#4ade80";
      ctx.fillRect(bx, by, (bw * Math.max(0, e.hp)) / total, 5);
      if (e.shield > 0) {
        ctx.fillStyle = "#bae6fd";
        ctx.fillRect(bx + (bw * Math.max(0, e.hp)) / total, by, (bw * e.shield) / total, 5);
      }
    }
  }
}

export function BastionApp() {
  const lang = useAppStore((s) => s.lang);
  const L = (ar: string, en: string) => (lang === "ar" ? ar : en);

  const [screen, setScreen] = useState<"menu" | "playing">("menu");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [save, setSave] = useState<BastionSave>(() => loadSave());
  const [, setFrame] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selected, setSelected] = useState<{ x: number; y: number } | null>(null);
  const [status, setStatus] = useState("");

  const gameRef = useRef<BastionState | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(false);
  const speedRef = useRef(1);
  const selectedRef = useRef<{ x: number; y: number } | null>(null);
  const recordedRef = useRef(false);
  const saveRef = useRef(save);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => {
    setDifficulty(save.lastDifficulty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = useCallback((diff: Difficulty) => {
    const fresh = createGame(diff, Date.now() % 100000);
    gameRef.current = fresh;
    recordedRef.current = false;
    setSelected(null);
    setPaused(false);
    setSpeed(1);
    setStatus("");
    setDifficulty(diff);
    setScreen("playing");
  }, []);

  // Main loop: sub-step the engine (it clamps dt at 0.05), drain events, draw.
  useEffect(() => {
    if (screen !== "playing") return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const rawDt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const s = gameRef.current;
      if (s) {
        if (!pausedRef.current && s.phase !== "won" && s.phase !== "lost") {
          let remaining = rawDt * speedRef.current;
          while (remaining > 0) {
            const dt = Math.min(0.05, remaining);
            step(s, dt);
            remaining -= dt;
            const phaseNow = s.phase as Phase;
            if (phaseNow === "won" || phaseNow === "lost") break;
          }
          for (const ev of s.events) {
            if (ev.t === "waveClear") {
              setStatus(L(`صُدّت الموجة ${ev.wave}! مكافأة ${ev.bonus} ذهب`, `Wave ${ev.wave} cleared! +${ev.bonus} gold bonus`));
            } else if (ev.t === "leak") {
              setStatus(L(`تسرّب عدو إلى القلعة! -${ev.damage}`, `An enemy leaked into the castle! -${ev.damage}`));
            } else if (ev.t === "waveStart" && ev.earlyBonus > 0) {
              setStatus(L(`بدأت الموجة ${ev.wave} مبكراً: +${ev.earlyBonus} ذهب`, `Wave ${ev.wave} started early: +${ev.earlyBonus} gold`));
            }
          }
          s.events.length = 0;
          const endPhase = s.phase as Phase;
          if ((endPhase === "won" || endPhase === "lost") && !recordedRef.current) {
            recordedRef.current = true;
            const next = recordRun(saveRef.current, s.difficulty, scoreOf(s), endPhase === "won");
            writeSave(next);
            saveRef.current = next;
            setSave(next);
          }
        }
        const ctx = canvasRef.current?.getContext("2d");
        if (ctx) draw(ctx, s, selectedRef.current);
        setFrame((f) => f + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // L is stable enough for this loop; status text uses the current language at event time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  const onCanvasPointer = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const s = gameRef.current;
    if (!canvas || !s || paused) return;
    if (s.phase === "won" || s.phase === "lost") return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = Math.floor((e.nativeEvent.offsetX / rect.width) * COLS);
    const y = Math.floor((e.nativeEvent.offsetY / rect.height) * ROWS);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return;
    setSelected({ x, y });
  };

  const game = gameRef.current;
  const selTower = game && selected ? towerAt(game, selected.x, selected.y) : undefined;
  const selStats = selTower ? towerStats(selTower.kind, selTower.level) : null;
  const selUpgradeCost = selTower ? upgradeCost(selTower.kind, selTower.level) : 0;

  if (screen === "menu" || !game) {
    return (
      <div className="flex flex-col gap-3">
        <Card className="flex flex-col items-center gap-3 p-5 text-center">
          <span className="text-4xl" aria-hidden>
            🏰
          </span>
          <h2 className="text-2xl font-bold">{L("حصون الواحة", "Bastion")}</h2>
          <p className="max-w-md text-sm leading-relaxed text-muted">
            {L(
              "دفاع أبراج تكتيكي: ابنِ أبراجك لتلوي طريق الأعداء نحو قلعتك، وطوّرها، واصمد عشرين موجة — زعيم كل خمس موجات.",
              "Tactical tower defense: build towers to bend the enemy path to your castle, upgrade them, and survive twenty waves — a boss every five.",
            )}
          </p>
          <div className="flex flex-wrap justify-center gap-2" role="group" aria-label={L("الصعوبة", "Difficulty")}>
            {DIFFS.map((d) => (
              <Button
                key={d.id}
                variant={difficulty === d.id ? "default" : "outline"}
                className="min-h-11 min-w-24"
                onClick={() => setDifficulty(d.id)}
              >
                {L(d.ar, d.en)}
              </Button>
            ))}
          </div>
          <div className="grid w-full max-w-md grid-cols-3 gap-2 text-center text-xs text-muted">
            {DIFFS.map((d) => (
              <div key={d.id} className="rounded-lg border border-border bg-surface px-2 py-2">
                <div className="font-medium text-fg">{L(d.ar, d.en)}</div>
                <div>
                  {t(lang, "best")} {save.best[d.id]} · {L(`فوز ${save.wins[d.id]}`, `${save.wins[d.id]} wins`)}
                </div>
                <div>
                  {L(`${DIFFICULTIES[d.id].startGold} ذهب · ${DIFFICULTIES[d.id].lives} حياة`, `${DIFFICULTIES[d.id].startGold} gold · ${DIFFICULTIES[d.id].lives} lives`)}
                </div>
              </div>
            ))}
          </div>
          <ul className="max-w-md list-inside list-disc space-y-1 text-start text-sm leading-relaxed text-muted">
            <li>{L("ضع الأبراج لتلوي مسار الأعداء وتطيل طريقهم — كل برج يعيد رسم المتاهة.", "Place towers to bend the enemy path and lengthen it — every tower redraws the maze.")}</li>
            <li>{L("المدرَّعون يحتاجون المدفع أو القنّاص، والطائرون لا يصيبهم إلا السهام والقنّاص.", "Armored foes need the cannon or marksman; flyers can only be hit by arrow and marksman towers.")}</li>
            <li>{L("بدء الموجة مبكراً يحوّل وقت الانتظار المتبقي إلى ذهب إضافي.", "Starting a wave early turns the remaining wait into bonus gold.")}</li>
          </ul>
          <Button size="lg" className="min-h-11 min-w-40" onClick={() => start(difficulty)}>
            {t(lang, "start")}
          </Button>
        </Card>
      </div>
    );
  }

  const over = game.phase === "won" || game.phase === "lost";
  const score = scoreOf(game);
  const earlyBonus = Math.min(INTERMISSION, Math.ceil(game.intermission));

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Stat label={L("الذهب", "Gold")} value={game.gold} />
        <Stat label={t(lang, "lives")} value={game.lives} />
        <Stat label={L("الموجة", "Wave")} value={`${Math.max(1, game.wave + (game.phase === "build" ? 1 : 0))}/${FINAL_WAVE}`} />
        <Stat label={t(lang, "score")} value={score} />
        <Stat label={L("الأعداء الباقون", "Enemies left")} value={game.phase === "combat" ? enemiesLeft(game) : "—"} />
      </div>

      <div className="flex items-center gap-2 text-xs text-muted" aria-live="polite">
        <Swords className="size-4 shrink-0" />
        <span className="min-h-4 flex-1">
          {status ||
            (game.phase === "build"
              ? L(`الموجة القادمة بعد ${Math.ceil(game.intermission)} ث — ابنِ وطوّر، أو ابدأ الآن وخذ المكافأة`, `Next wave in ${Math.ceil(game.intermission)}s — build and upgrade, or start now for the bonus`)
              : L("المعركة جارية…", "Battle in progress…"))}
        </span>
        <Coins className="size-4 shrink-0" />
        <Heart className="size-4 shrink-0" />
      </div>

      <Card className="relative overflow-hidden p-2">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          dir="ltr"
          className="mx-auto aspect-[3/2] w-full max-w-3xl touch-none rounded-lg select-none"
          onPointerDown={onCanvasPointer}
          aria-label={L("ميدان حصون الواحة", "Bastion battlefield")}
        />
        {paused && !over && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60">
            <Pause className="size-12 text-white" fill="currentColor" />
            <p className="text-lg font-bold text-white">{t(lang, "pause")}</p>
            <Button size="lg" className="min-h-11" onClick={() => setPaused(false)}>
              {t(lang, "resume")}
            </Button>
          </div>
        )}
        {over && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/65 p-4 text-center">
            {game.phase === "won" ? (
              <Trophy className="size-10 fill-yellow-300 text-yellow-200" />
            ) : (
              <Swords className="size-10 text-red-300" />
            )}
            <p className="text-xl font-bold text-white">
              {game.phase === "won" ? L("انتصرت الحصون! صمدت القلعة", "The bastions held! Victory") : L("سقطت القلعة…", "The castle has fallen…")}
            </p>
            <p className="text-sm text-white/85">
              {t(lang, "score")} {score} · {t(lang, "best")} {save.best[game.difficulty]} · {L(`الموجة ${game.wave}`, `Wave ${game.wave}`)} · {L(`قُتل ${game.kills}`, `${game.kills} kills`)}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="lg" className="min-h-11" onClick={() => start(game.difficulty)}>
                {t(lang, "restart")}
              </Button>
              <Button size="lg" variant="secondary" className="min-h-11" onClick={() => setScreen("menu")}>
                {L("تغيير الصعوبة", "Change difficulty")}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* controls */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {!over && (
          <Button
            variant="secondary"
            className="min-h-11 min-w-28"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? t(lang, "resume") : t(lang, "pause")}
          >
            {paused ? <Play className="size-5" fill="currentColor" /> : <Pause className="size-5" fill="currentColor" />}
            {paused ? t(lang, "resume") : t(lang, "pause")}
          </Button>
        )}
        <Button
          variant={speed === 2 ? "default" : "outline"}
          className="min-h-11 min-w-28"
          onClick={() => setSpeed((v) => (v === 1 ? 2 : 1))}
          aria-label={L("السرعة", "Speed")}
        >
          <FastForward className="size-5" />
          {speed === 2 ? "2×" : "1×"}
        </Button>
        {game.phase === "build" && !over && (
          <Button className="min-h-11 min-w-36" onClick={() => startWave(game)}>
            {L(`ابدأ الموجة (+${earlyBonus} ذهب)`, `Start wave (+${earlyBonus} gold)`)}
          </Button>
        )}
        {game.phase === "combat" && (
          <span className="text-sm text-muted">
            {L(`الأعداء الباقون: ${enemiesLeft(game)}`, `Enemies left: ${enemiesLeft(game)}`)}
          </span>
        )}
        <Button variant="outline" className="min-h-11 min-w-28" onClick={() => start(game.difficulty)}>
          {t(lang, "newGame")}
        </Button>
      </div>

      {/* selection panel */}
      {selected && !over && (
        <Card className="p-3">
          {selTower && selStats ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {L(TOWER_INFO[selTower.kind].ar, TOWER_INFO[selTower.kind].en)} · {L(`المستوى ${selTower.level}`, `Level ${selTower.level}`)}
                </p>
                <p className="text-xs text-muted">
                  {L(
                    `ضرر ${Math.round(selStats.damage)} · مدى ${selStats.range.toFixed(1)} · سرعة ${selStats.rate.toFixed(1)}/ث`,
                    `Damage ${Math.round(selStats.damage)} · Range ${selStats.range.toFixed(1)} · Rate ${selStats.rate.toFixed(1)}/s`,
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selTower.level >= MAX_LEVEL ? (
                  <span className="inline-flex min-h-11 items-center rounded-md bg-surface-2 px-3 text-sm font-medium">
                    {L("أقصى مستوى MAX", "MAX level")}
                  </span>
                ) : (
                  <Button
                    className="min-h-11"
                    disabled={game.gold < selUpgradeCost}
                    onClick={() => upgradeTower(game, selTower.id)}
                  >
                    {L(`طوّر (${selUpgradeCost} ذهب)`, `Upgrade (${selUpgradeCost} gold)`)}
                  </Button>
                )}
                <Button variant="outline" className="min-h-11" onClick={() => sellTower(game, selTower.id)}>
                  {L(`بِع (${sellValue(selTower)} ذهب)`, `Sell (${sellValue(selTower)} gold)`)}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label={L("نمط الاستهداف", "Targeting mode")}>
                <span className="text-xs text-muted">{L("الاستهداف:", "Targeting:")}</span>
                {MODES.map((m) => (
                  <Button
                    key={m.id}
                    size="sm"
                    variant={selTower.mode === m.id ? "default" : "outline"}
                    className="min-h-11 min-w-16"
                    onClick={() => setTargetMode(game, selTower.id, m.id)}
                  >
                    {L(m.ar, m.en)}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">
                {L(`ابنِ في (${selected.x + 1}، ${selected.y + 1})`, `Build at (${selected.x + 1}, ${selected.y + 1})`)}
                {canPlace(game, selected.x, selected.y) === "sealed" && (
                  <span className="text-destructive"> · {L("هذه الخلية تُغلق الطريق!", "This cell would seal the path!")}</span>
                )}
                {canPlace(game, selected.x, selected.y) === "reserved" && (
                  <span className="text-destructive"> · {L("خلية محجوزة", "Reserved cell")}</span>
                )}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {TOWER_KINDS.map((kind) => {
                  const spec = TOWERS[kind];
                  const check = canPlace(game, selected.x, selected.y);
                  const disabled = game.gold < spec.cost || check !== "ok";
                  return (
                    <Button
                      key={kind}
                      variant="outline"
                      disabled={disabled}
                      className="flex min-h-11 flex-col items-start gap-0.5 py-2 text-start"
                      onClick={() => {
                        if (placeTower(game, kind, selected.x, selected.y)) setFrame((f) => f + 1);
                      }}
                    >
                      <span className="font-medium">
                        <span aria-hidden style={{ color: TOWER_INFO[kind].color }}>
                          ●
                        </span>{" "}
                        {L(TOWER_INFO[kind].ar, TOWER_INFO[kind].en)} · {spec.cost}
                      </span>
                      <span className="text-xs font-normal text-muted">{L(TOWER_INFO[kind].roleAr, TOWER_INFO[kind].roleEn)}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </Card>
      )}
      <p className="text-center text-xs text-muted">
        {L("المس خلية فارغة للبناء، أو برجاً لتطويره وبيعه وضبط استهدافه", "Tap an empty cell to build, or a tower to upgrade, sell, and set its targeting")}
      </p>
    </div>
  );
}
