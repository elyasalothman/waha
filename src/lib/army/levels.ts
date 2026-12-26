/**
 * جيش الواحة — level data. Pure data + a seeded generator for endless stages.
 * Distances are metres along the bridge (army runs toward +dist).
 */

/** Hard cap on the army size (keeps numbers readable and endless sane). */
export const ARMY_CAP = 999;

export type OpKind = "add" | "sub" | "mul" | "div";
export type GateOp = { kind: OpKind; v: number };
export type Side = -1 | 0 | 1;

/**
 * Enemy behaviours:
 * - mob: the classic raider — marches straight at the army.
 * - swift: fast raider — closes the gap quickly, little time to shoot it down.
 * - shield: armoured — arrows and volleys do reduced damage; clash or grind it.
 * - hunter: tracker — drifts sideways toward wherever the army stands.
 */
export type EnemyKind = "mob" | "swift" | "shield" | "hunter";

export type EntitySpec =
  | { type: "gates"; at: number; left: GateOp; right: GateOp; shift?: number }
  | { type: "gate"; at: number; side: -1 | 1; op: GateOp }
  | { type: "grow"; at: number; side: -1 | 1; start: number; hp: number; max: number }
  | { type: "enemy"; at: number; count: number; x: number; kind?: EnemyKind }
  | { type: "bow"; at: number; side: Side }
  | { type: "fire"; at: number; side: Side; len: number }
  | { type: "blade"; at: number; side: Side }
  | { type: "wall"; at: number; side: -1 | 1 }
  | { type: "pit"; at: number; side: -1 | 1 };

export type BossSpec = { hp: number; slam: number; every: number; kind: "chief" | "fort" };

export type LevelSpec = {
  id: number;
  name: string;
  length: number;
  boss: BossSpec;
  entities: EntitySpec[];
  pace?: number;
};

export function op(s: string): GateOp {
  const m = /^([+\-−x×/÷])\s*(\d+)$/.exec(s.trim());
  if (!m) throw new Error(`bad op ${s}`);
  const v = Number(m[2]);
  const c = m[1];
  if (c === "+") return { kind: "add", v };
  if (c === "-" || c === "−") return { kind: "sub", v };
  if (c === "x" || c === "×") return { kind: "mul", v };
  return { kind: "div", v };
}

export function opLabel(o: GateOp): string {
  if (o.kind === "add") return `+${o.v}`;
  if (o.kind === "sub") return `−${o.v}`;
  if (o.kind === "mul") return `×${o.v}`;
  return `÷${o.v}`;
}

export function applyOp(n: number, o: GateOp): number {
  let r = n;
  if (o.kind === "add") r = n + o.v;
  else if (o.kind === "sub") r = n - o.v;
  else if (o.kind === "mul") r = n * o.v;
  else r = Math.ceil(n / o.v);
  return Math.max(0, Math.min(ARMY_CAP, Math.round(r)));
}

export const isGood = (o: GateOp) => o.kind === "add" || o.kind === "mul";

const G = (at: number, l: string, r: string): EntitySpec => ({
  type: "gates",
  at,
  left: op(l),
  right: op(r),
});
/** A gate pair whose two sides swap places every `shift` seconds — a timing decision. */
const GS = (at: number, l: string, r: string, shift: number): EntitySpec => ({
  type: "gates",
  at,
  left: op(l),
  right: op(r),
  shift,
});
const E = (at: number, count: number, x = 0): EntitySpec => ({ type: "enemy", at, count, x });
const EK = (at: number, count: number, x: number, kind: EnemyKind): EntitySpec => ({ type: "enemy", at, count, x, kind });
const BL = (at: number, side: Side): EntitySpec => ({ type: "blade", at, side });
const WL = (at: number, side: -1 | 1): EntitySpec => ({ type: "wall", at, side });
const PT = (at: number, side: -1 | 1): EntitySpec => ({ type: "pit", at, side });
const B = (at: number, side: Side): EntitySpec => ({ type: "bow", at, side });
const F = (at: number, side: Side, len = 10): EntitySpec => ({ type: "fire", at, side, len });
const W = (at: number, side: -1 | 1, start: number, hp: number, max = 99): EntitySpec => ({
  type: "grow",
  at,
  side,
  start,
  hp,
  max,
});
const S = (at: number, side: -1 | 1, o: string): EntitySpec => ({
  type: "gate",
  at,
  side,
  op: op(o),
});

/**
 * Ten handcrafted levels, each with its own rhythm and signature threat.
 * Hard from the first stage: standing still (x = 0 takes the right-hand gate
 * and never dodges) loses immediately — every stage demands steering.
 * Left = −1 (screen left), right = +1.
 */
const RAW_LEVELS: LevelSpec[] = [
  {
    // 1 — the caravan gate: a punishing first choice, then a swift ambush.
    id: 1,
    name: "بوابة القافلة",
    length: 300,
    boss: { hp: 110, slam: 2, every: 3.2, kind: "chief" },
    entities: [
      G(40, "+6", "−2"),
      EK(95, 11, 0, "swift"),
      W(140, 1, 2, 3, 14),
      G(180, "+4", "×2"),
      E(225, 34),
      G(265, "−4", "+8"),
    ],
  },
  {
    // 2 — palm bridge: armoured shield wall; the bow matters.
    id: 2,
    name: "جسر النخيل",
    length: 360,
    pace: 1.02,
    boss: { hp: 170, slam: 3, every: 3, kind: "chief" },
    entities: [
      G(40, "×2", "+3"),
      B(80, -1),
      EK(120, 22, 0.8, "shield"),
      G(165, "+10", "−5"),
      W(205, -1, 2, 4, 20),
      EK(250, 28, 1.2, "swift"),
      G(295, "÷2", "×2"),
      E(330, 38),
    ],
  },
  {
    // 3 — the spring: first shifting gates; time the swap or eat the loss.
    id: 3,
    name: "عين الماء",
    length: 400,
    boss: { hp: 260, slam: 4, every: 2.9, kind: "chief" },
    entities: [
      G(40, "+6", "×2"),
      E(85, 20),
      GS(130, "×3", "+10", 1.3),
      B(170, 1),
      F(205, -1, 10),
      EK(245, 26, 0, "shield"),
      G(290, "×2", "−12"),
      W(325, 1, 3, 5, 26),
      EK(365, 30, -1, "swift"),
    ],
  },
  {
    // 4 — mirage market: hunters track you, and a multiply sits on a blade.
    id: 4,
    name: "سوق السراب",
    length: 440,
    pace: 1.05,
    boss: { hp: 420, slam: 5, every: 2.8, kind: "fort" },
    entities: [
      G(40, "×2", "÷2"),
      EK(85, 18, -2, "hunter"),
      G(125, "+8", "−6"),
      F(160, 0, 10),
      BL(213, 1),
      G(213, "+8", "×3"),
      E(255, 55, -1.5),
      B(290, 0),
      GS(325, "−20", "×2", 1.2),
      W(360, -1, 5, 6, 36),
      EK(400, 34, 1.5, "hunter"),
    ],
  },
  {
    // 5 — storm dunes: the fast level (pace 1.14), swift squads everywhere.
    id: 5,
    name: "كثبان العاصفة",
    length: 480,
    pace: 1.14,
    boss: { hp: 650, slam: 7, every: 2.7, kind: "chief" },
    entities: [
      G(40, "+10", "×2"),
      EK(80, 26, 0, "swift"),
      F(115, 1, 12),
      G(150, "×3", "−15"),
      EK(190, 40, -1, "swift"),
      B(225, -1),
      G(260, "÷2", "+25"),
      F(295, -1, 12),
      E(330, 95, 1),
      GS(375, "×2", "−30", 1.1),
      W(410, 1, 4, 8, 42),
      EK(450, 44, 0, "hunter"),
    ],
  },
  {
    // 6 — sand fort: shield grind, a wall guards the tempting multiply.
    id: 6,
    name: "حصن الرمال",
    length: 520,
    boss: { hp: 1150, slam: 9, every: 2.6, kind: "fort" },
    entities: [
      G(40, "×2", "+8"),
      G(80, "−10", "+15"),
      EK(120, 34, 0, "shield"),
      F(155, 0, 12),
      B(190, 1),
      G(225, "×3", "÷2"),
      E(265, 120),
      WL(318, -1),
      G(318, "×3", "+25"),
      F(350, 1, 12),
      EK(385, 85, -1, "shield"),
      GS(425, "÷3", "×2", 1.3),
      W(460, -1, 6, 8, 55),
      EK(495, 60, 0, "swift"),
    ],
  },
  {
    // 7 — ember pass: dense fire, every kind mixed, a pit under the prize.
    id: 7,
    name: "ممر الجمر",
    length: 560,
    pace: 1.08,
    boss: { hp: 1350, slam: 12, every: 2.5, kind: "chief" },
    entities: [
      G(40, "+12", "×3"),
      F(75, -1, 12),
      EK(110, 30, 0, "swift"),
      G(150, "×2", "−20"),
      F(185, 1, 12),
      B(215, 0),
      EK(250, 60, 0, "shield"),
      GS(295, "−40", "×3", 1.15),
      F(330, 0, 12),
      EK(365, 70, 1, "hunter"),
      PT(423, 1),
      G(423, "+30", "×3"),
      E(465, 150, -1.5),
      W(500, 1, 8, 9, 65),
      EK(535, 60, 0, "swift"),
    ],
  },
  {
    // 8 — rock castle: slow grind (pace 1.04) of shields and hunters.
    id: 8,
    name: "قلعة الصخر",
    length: 600,
    pace: 1.04,
    boss: { hp: 2400, slam: 15, every: 2.4, kind: "fort" },
    entities: [
      G(40, "×2", "+10"),
      G(78, "+20", "−15"),
      EK(115, 55, 0, "hunter"),
      B(150, -1),
      F(180, 1, 14),
      GS(215, "×3", "÷2", 1.2),
      EK(255, 110, 0, "shield"),
      F(295, -1, 14),
      G(330, "÷3", "×2"),
      E(370, 340, 1.5),
      B(405, 1),
      G(440, "−60", "+50"),
      BL(493, -1),
      G(493, "×3", "+35"),
      EK(530, 130, 0, "hunter"),
      EK(565, 110, 0, "swift"),
    ],
  },
  {
    // 9 — wolf plain: hunters in packs; standing anywhere is being tracked.
    id: 9,
    name: "سهل الذئاب",
    length: 640,
    pace: 1.1,
    boss: { hp: 2700, slam: 19, every: 2.3, kind: "chief" },
    entities: [
      G(40, "+15", "×3"),
      EK(78, 20, 0, "hunter"),
      G(115, "×2", "−25"),
      F(150, 0, 14),
      EK(185, 65, 1, "hunter"),
      B(220, 1),
      GS(255, "÷2", "×3", 1.1),
      EK(295, 150, -1, "hunter"),
      F(335, 1, 14),
      G(370, "+60", "−50"),
      EK(410, 120, 1, "shield"),
      W(450, -1, 10, 10, 85),
      G(490, "×2", "÷3"),
      E(525, 300),
      F(560, -1, 14),
      G(590, "−80", "+60"),
      EK(618, 120, 0, "swift"),
    ],
  },
  {
    // 10 — the desert throne: everything at once, at pace.
    id: 10,
    name: "عرش الصحراء",
    length: 700,
    pace: 1.12,
    boss: { hp: 3000, slam: 24, every: 2.2, kind: "fort" },
    entities: [
      G(40, "×2", "+20"),
      G(78, "−20", "+25"),
      EK(115, 60, 0, "swift"),
      F(150, 1, 14),
      B(180, -1),
      GS(215, "×3", "÷2", 1.05),
      EK(255, 130, 0, "shield"),
      F(295, 0, 14),
      G(330, "÷2", "×2"),
      EK(370, 170, 1.5, "hunter"),
      S(405, -1, "+80"),
      F(405, 1, 14),
      WL(458, -1),
      G(458, "×3", "+45"),
      E(495, 330, -1),
      B(530, 0),
      EK(565, 185, 0, "shield"),
      F(600, -1, 14),
      G(630, "+100", "÷3"),
      EK(665, 200, 0, "swift"),
    ],
  },
];

/** Boss health is tuned so the final fight lasts a few tense seconds (Codex review, Oct 30 2026). */
const BOSS_HP_SCALE = 4;

const LATER_NAMES = [
  "مضيق الرمال",
  "سوق القوافل",
  "بئر الظل",
  "جسر الحراسة",
  "واحة الشوك",
  "باب القلعة",
  "ميدان الخيالة",
  "سور النخيل",
  "عقبة الريح",
  "خندق الذهب",
  "برج المراقبة",
  "ساحة البيعة",
  "نفق القوافل",
  "حصن الطرف",
  "وادي الشفرات",
  "باب السلطان",
  "قلعة الواحة",
  "عرش الرمال",
  "الحصن الأخير",
  "قلعة الثلاثين",
];

/** Pick an enemy behaviour for generated stages, weighted toward classic mobs. */
function genKind(r: () => number): EnemyKind {
  const k = r();
  if (k < 0.28) return "swift";
  if (k < 0.48) return "shield";
  if (k < 0.63) return "hunter";
  return "mob";
}

/**
 * How many enemies of `kind` an army of n can shoot down before a clash at
 * the given pace: shots-per-second over the real in-range window (30 m closed
 * at run speed plus the kind's march). Shields also soak arrow damage.
 * Generated fights are sized against this so every fight costs something real.
 */
const MARCH_EST: Record<EnemyKind, number> = { mob: 3.2, swift: 6.8, shield: 2.6, hunter: 3.8 };
function kindCap(kind: EnemyKind, n: number, pace: number): number {
  const eff = Math.min(n, 110) + 0.35 * Math.max(0, n - 110);
  const window = 30 / (13 * pace * 1.11 + MARCH_EST[kind]);
  return 1.35 * eff * window * (kind === "shield" ? 0.45 : 1);
}

/** Expected army size after fighting `foes` of `kind`: the clash remnant
 * trades 1:1, and chained fights bleed a little beyond the model. */
function afterFight(est: number, foes: number, kind: EnemyKind, pace: number): number {
  const remnant = Math.max(0, foes - Math.round(kindCap(kind, est, pace)));
  return Math.max(4, est - remnant - Math.round(est * 0.08));
}

/**
 * Levels 11–30. A tempting multiply sits on a blade, wall, or pit; the modest
 * gate is clear. Between traps: mixed enemy kinds, shifting gates, bows and
 * grows, at uneven spacing so no two stages share a rhythm.
 */
function laterLevel(id: number): LevelSpec {
  const lateRamp = 1 + Math.max(0, id - 18) * 0.022;
  const r = rng(12000 + id * 131);
  const length = 760 + (id - 10) * 32;
  const pace = 0.98 + ((id * 37) % 10) * 0.02;
  const entities: EntitySpec[] = [];
  let at = 56;
  let est = 4;
  let traps = 0;
  const trapGoal = id >= 16 ? 2 + Math.floor((id - 16) / 4) : 0;
  while (at < length - 100) {
    const trap = traps < trapGoal && r() < 0.7;
    if (trap) {
      traps++;
      const add = 8 + Math.round(id * 0.6);
      const mul = id >= 26 && r() < 0.4 ? 3 : 2;
      const prize = est > 140 ? `+${add * 2}` : `×${mul}`;
      const kind = traps % 3;
      const side: -1 | 1 = 1;
      // the hazard sits ON the gate line: taking the multiply means paying
      // its toll in the same step — no free side-switch in between
      if (kind === 0) entities.push({ type: "blade", at: at + 18, side });
      else if (kind === 1) entities.push({ type: "wall", at: at + 18, side });
      else entities.push({ type: "pit", at: at + 18, side });
      entities.push(G(at + 18, `+${add}`, prize));
      // model the good player's real choice: the safe add, or the prize net
      // of the hazard guarding it — whichever leaves the bigger army
      if (est > 140) est += Math.round(add * 2 * 0.85);
      else est = Math.max(est + add, Math.round(est * mul * 0.7));
      const ekind = genKind(r);
      const foes = Math.max(4, Math.round(kindCap(ekind, est, pace) * (0.68 + r() * 0.28) * lateRamp));
      entities.push(EK(at + 64, foes, r() < 0.5 ? -1.2 : 1.2, ekind));
      est = afterFight(est, foes, ekind, pace);
      at += 118;
    } else {
      const good = 3 + Math.round(id * 0.28);
      const goodOp = `+${good}`;
      // Often the other side is a real loss, not a smaller gain — standing
      // still (always the right side) bleeds the army over a whole stage.
      const badOp =
        r() < 0.68 ? (r() < 0.5 ? `−${Math.max(2, Math.round(est * 0.25))}` : "÷2") : `+${Math.max(1, good - 4)}`;
      const flip = r() < 0.45;
      const pair = flip ? ([badOp, goodOp] as const) : ([goodOp, badOp] as const);
      const gate =
        id >= 14 && r() < 0.3 ? GS(at, pair[0], pair[1], 1.1 + r() * 0.5) : G(at, pair[0], pair[1]);
      entities.push(gate);
      est += good;
      const roll = r();
      let segGap = 84;
      if (roll < 0.52) {
        const kind = genKind(r);
        const foes = Math.max(3, Math.round(kindCap(kind, est, pace) * (0.72 + r() * 0.3) * lateRamp));
        entities.push(EK(at + 46, foes, r() < 0.5 ? -1.2 : 1.2, kind));
        est = afterFight(est, foes, kind, pace);
        // late stages send a second wave right behind the first — chained
        // fights are what actually bleed an oversized army
        if (id >= 26 && r() < 0.65) {
          const kind2 = genKind(r);
          const foes2 = Math.max(3, Math.round(kindCap(kind2, est, pace) * 0.55 * lateRamp));
          entities.push(EK(at + 76, foes2, r() < 0.5 ? -1.2 : 1.2, kind2));
          est = afterFight(est, foes2, kind2, pace);
          segGap = 118;
        }
      } else if (roll < 0.66) {
        entities.push(B(at + 46, pick3(r)));
      } else if (roll < 0.8) {
        const side: -1 | 1 = r() < 0.5 ? -1 : 1;
        entities.push(W(at + 46, side, 3 + Math.round(id * 0.2), 8 + Math.round(id * 0.3), 26 + id));
        est += 22;
      } else if (r() < 0.35) {
        // side hazards only: a wide late-game army cannot fully leave the
        // centre band, so a centre hazard would be an unavoidable ~50% tax
        entities.push({ type: "blade", at: at + 46, side: r() < 0.5 ? -1 : 1 });
      } else {
        entities.push(F(at + 46, r() < 0.5 ? -1 : 1, 12));
      }
      at += segGap + Math.round(r() * 36);
    }
  }
  entities.push(G(length - 72, "+10", "−8"));
  est += 10;
  return {
    id,
    name: LATER_NAMES[id - 11] ?? `المرحلة ${id}`,
    length,
    pace,
    boss: {
      hp: Math.round(Math.max(90, est * (5.2 + id * 0.1))),
      slam: Math.max(2, Math.round(est * (id >= 24 ? 0.06 : 0.05))),
      every: Math.max(2.05, 3.05 - id * 0.025),
      kind: id % 2 ? "fort" : "chief",
    },
    entities,
  };
}

function pick3(r: () => number): Side {
  const v = r();
  return v < 0.36 ? -1 : v < 0.68 ? 0 : 1;
}

export const LEVELS: LevelSpec[] = [
  ...RAW_LEVELS.map((L) => ({ ...L, boss: { ...L.boss, hp: Math.round(L.boss.hp * BOSS_HP_SCALE) } })),
  ...Array.from({ length: 20 }, (_, i) => laterLevel(i + 11)),
];

/** Mulberry32 — tiny seeded RNG so an endless stage is the same every time. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Endless stage k (1-based). The army carries over between stages, so enemies
 * scale with the stage and with the army the player brings in.
 */
export function endlessStage(k: number, armyIn: number): LevelSpec {
  const r = rng(9001 + k * 7919);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const d = 1 + k * 0.3;
  let est = Math.max(15, armyIn); // what a good player would have at this point
  const length = Math.min(560, 340 + k * 20);
  const entities: EntitySpec[] = [];
  let at = 40;
  let i = 0;
  let muls = 0;
  while (at < length - 35) {
    const kind = i % 3 === 0 ? "gates" : pick(["enemy", "enemy", "enemy", "fire", "bow", "gates", "grow"]);
    if (kind === "gates") {
      const useMul = muls < 2 && est < 300 && r() < 0.45;
      const g = useMul ? `x${est < 80 ? pick([2, 3]) : 2}` : `+${Math.round(6 + r() * 10 * d)}`;
      if (useMul) muls++;
      const bad = r() < 0.5 ? `-${Math.round(est * (0.2 + r() * 0.25) + 5)}` : `/${pick([2, 2, 3])}`;
      const pair = r() < 0.5 ? ([g, bad] as const) : ([bad, g] as const);
      entities.push(k >= 2 && r() < 0.25 ? GS(at, pair[0], pair[1], 1.1 + r() * 0.5) : G(at, pair[0], pair[1]));
      est = applyOp(est, op(g));
    } else if (kind === "enemy") {
      const c = Math.round(est * (0.42 + r() * 0.22 + Math.min(0.3, k * 0.02)) + 6 * d);
      entities.push(EK(at, c, pick([-1.5, 0, 0, 1.5]), genKind(r)));
      est = Math.max(10, est - Math.round(c * 0.8));
    } else if (kind === "fire") {
      entities.push(F(at, pick([-1, 0, 1] as Side[]), 12));
    } else if (kind === "bow") {
      entities.push(B(at, pick([-1, 0, 1] as Side[])));
    } else {
      const start = Math.round(3 + d * 2);
      entities.push(W(at, pick([-1, 1] as const), start, Math.round(6 + d), 99));
      est += start + 4;
    }
    at += 32 + Math.round(r() * 10);
    i++;
  }
  return {
    id: 100 + k,
    name: `المرحلة ${k}`,
    length,
    pace: 1 + Math.min(0.3, k * 0.025),
    boss: {
      // priced off the army actually carried in: ~13 s of its own arrow DPS,
      // compounding 12% per stage, with slams costing ~5% of it each —
      // endless death arrives late and honestly, not at a stage-4 wall
      hp: Math.round(1.35 * (Math.min(armyIn, 110) + 0.35 * Math.max(0, armyIn - 110)) * 13 * (1 + 0.12 * (k - 1))),
      slam: Math.round(armyIn * 0.05) + k,
      every: Math.max(1.9, 2.7 - k * 0.05),
      kind: k % 2 ? "chief" : "fort",
    },
    entities,
  };
}
