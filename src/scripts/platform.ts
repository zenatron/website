/**
 * The platform: a lifter, a barbell, and the plates on a tree beside them,
 * seen from the front so the load reads on the bar. Bumper plates wear the
 * competition colours (red 25, blue 20, yellow 15, green 10, then the white
 * 5 and the small change), and every one of them is the same height, as
 * real bumpers are; only how thick they are differs.
 *
 * The lifter pulls whatever's loaded, set after set, chalking up between.
 * Easy weight flies; near their max the bar slows at the knees and grinds;
 * past it, it stalls there and drops. Hard sets bank something, and it's
 * paid out in rest: between sets a little, and while the page is closed
 * all of it. So you come back stronger. Train without letting them rest
 * and they get tired, slow, and start missing.
 */
import {
  Field,
  clamp,
  counts,
  currentMode,
  drag,
  fmtAway,
  goals,
  hash,
  introRect,
  logger,
  onMode,
  onTheme,
  run,
  store,
  type Tone,
} from "./exhibit";

type Plate = { kg: number; tone: Tone; h: number; v: number };
const PLATES: Plate[] = [
  { kg: 25, tone: "ember", h: 9, v: 0.85 },
  { kg: 20, tone: "blue", h: 9, v: 0.85 },
  { kg: 15, tone: "gold", h: 9, v: 0.85 },
  { kg: 10, tone: "green", h: 9, v: 0.85 },
  { kg: 5, tone: "fg", h: 6, v: 0.75 },
  { kg: 2.5, tone: "ember", h: 5, v: 0.6 },
  { kg: 1.25, tone: "fg", h: 3, v: 0.5 },
];
const plateOf = (kg: number) => PLATES.find((p) => p.kg === kg)!;
const BAR = 20;
const PER_SIDE = 7; // what fits on a sleeve

// ── The scene, in cells ──
// About 17 cells a metre: the lifter's 1.8 m, the bar's 2.2, a bumper's 45 cm.
const SW = 76;
const SH = 38;
const FLOOR = 34; // the platform's top
const CX = 27; // the lifter's middle
const SLEEVE = 13; // where the sleeves start, each side of the middle
const BAR_END = 19;
/** The rack the plates stand in, on edge, two of each, heaviest first. */
const RACK = { x: 52, gap: 3 };
const SLOT = (k: number) => RACK.x + k * RACK.gap;
const BOWL = { x: 3, y: FLOOR - 1 };

const REST = 6; // s between sets
const REST_TIRED = 13;
/** Where the bar sticks on a heavy pull, in p: around the knees. */
const STICK = [0.26, 0.52];
/** How much a well-timed "drive!" is worth, in difficulty. */
const DRIVE = 0.07;

type Saved = {
  v: 1;
  plates: number[]; // one side, inside out
  e1rm: number; // what they could pull once, fresh
  fatigue: number; // 0..1
  bank: number; // earned in hard sets, paid out in rest
  best: number;
  prs: number;
  sets: number;
  chalk: number; // on the platform
  grip: number; // chalk on their hands, 0..1
  seen: number;
};

export function mountPlatform(
  root: HTMLElement,
  opts: { preview?: boolean } = {}
) {
  const preview = !!opts.preview;
  const f = new Field(root);
  const log = logger(
    root.querySelector<HTMLElement>("[data-ex-log]"),
    root.querySelector<HTMLElement>("[data-ex-announce]")
  );
  const setCounts = counts(root.querySelector<HTMLElement>("[data-ex-stats]"));
  const goal = goals(
    root,
    "platform",
    [
      { on: "chalk", text: "chalk their hands: click the bowl" },
      { on: "load", text: "load 120 kg on the bar" },
      { on: "pr", text: "set a PR" },
      { on: "drive", text: "on a heavy pull, cue them at the knees" },
      { on: "stronger", text: "rest them till they're stronger" },
    ],
    log
  );
  /** The preview, or someone watching: it loads itself. */
  const autoplay = () => preview || currentMode() === "watch";
  const kept = store<Saved>("pvish:platform");
  const saved = preview ? null : kept.load();
  const fresh = !saved || saved.v !== 1;
  const nowS = () => Date.now() / 1000;
  const start = nowS();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let plates: number[] = fresh ? [25, 15] : saved.plates;
  let e1rm = fresh ? 142 : saved.e1rm;
  let fatigue = fresh ? 0 : saved.fatigue;
  let bank = fresh ? 0 : saved.bank;
  let best = fresh ? 0 : saved.best;
  let prs = fresh ? 0 : saved.prs;
  let sets = fresh ? 0 : saved.sets;
  let chalk = fresh ? 0.15 : saved.chalk;
  let grip = fresh ? 0.6 : (saved.grip ?? 0.6);
  const load = () => BAR + 2 * plates.reduce((a, b) => a + b, 0);
  const fmtKg = (kg: number) => `${+kg.toFixed(2)} kg`;

  // ── Layout ──

  let baseCol = 0,
    baseRow = 0;
  const col = (x: number) => baseCol + x;
  const row = (y: number) => baseRow + y;

  function layout() {
    const w = root.clientWidth,
      h = root.clientHeight;
    const needW = SW + 4,
      needH = SH + 3;
    if (preview) {
      f.size(
        clamp(Math.floor(Math.min(w / (needW + 2), h / (needH + 2))), 3, 6)
      );
      baseCol = Math.round((f.cols - SW) / 2);
      baseRow = Math.round((f.rows - SH) / 2);
      return;
    }
    const base = root.getBoundingClientRect();
    const intro = introRect(root);
    const introRight = intro.right - base.left,
      introTop = intro.top - base.top;
    const sidePitch = Math.min(
      12,
      Math.floor(Math.min((w - introRight - 24) / needW, (h - 100) / needH))
    );
    const stackPitch = Math.min(
      12,
      Math.floor(Math.min((w - 8) / needW, (introTop - 76) / needH))
    );
    const side = sidePitch >= stackPitch;
    f.size(Math.max(3, side ? sidePitch : stackPitch));
    const p = f.pitch;
    if (side) {
      const cx = clamp(
        w / 2 + introRight / 4,
        introRight + (needW / 2) * p,
        w - (needW / 2) * p
      );
      baseCol = Math.round((cx - f.ox) / p - SW / 2);
      baseRow = Math.max(Math.ceil(80 / p), Math.round((f.rows - SH) / 2));
    } else {
      baseCol = Math.round((f.cols - SW) / 2);
      const bottomRow = Math.floor((introTop - f.oy) / p) - 1;
      baseRow = Math.max(Math.ceil(64 / p), bottomRow - SH);
    }
  }

  // ── The lifter ──

  type Phase = "rest" | "chalk" | "setup" | "pull" | "top" | "lower" | "drop";
  let phase: Phase = "rest";
  let phaseT = 0;
  let restFor = fresh ? 2.5 : 4; // the first set comes quickly
  let p = 0; // 0: bar on the floor, 1: locked out
  let repsPlanned = 0,
    repsDone = 0;
  let stall = 0;
  let setLoad = 0;
  let setSlow = false;
  let flash = 0; // a PR's glow on the plates
  let barDrop = 0; // a missed rep's bounce
  let drive = 0; // this rep's boost from a well-timed cue
  let cued = false; // cued this rep already
  let shout = 0; // "drive!" over their head
  let slip = false; // this rep's grip gives out near the top
  let slipped = false; // and this set ended that way
  const dust: { x: number; y: number; vx: number; vy: number; life: number }[] =
    [];

  /** How hard this weight is right now: 1 is all they have. */
  const difficulty = () => load() / (e1rm * (1 - fatigue * 0.45));
  const repsFor = (d: number) =>
    d >= 0.95 ? 1 : d >= 0.9 ? 2 : d >= 0.85 ? 3 : d >= 0.78 ? 4 : 5;

  function puff(x: number, y: number, n: number, spread = 1) {
    if (still) return;
    for (let k = 0; k < n; k++)
      dust.push({
        x: x + (Math.random() - 0.5) * 2,
        y: y + (Math.random() - 0.5) * 2,
        vx: (Math.random() - 0.5) * 9 * spread,
        vy: -1 - Math.random() * 4 * spread,
        life: 1.2 + Math.random() * 1.4,
      });
  }

  function startSet() {
    const d = difficulty();
    drive = 0;
    cued = false;
    repsPlanned = repsFor(d);
    repsDone = 0;
    setLoad = load();
    setSlow = false;
    phase = "chalk";
    phaseT = 0;
  }

  /** A rep done: what it cost, and what it earned. */
  function finishRep(d: number) {
    repsDone++;
    if (drive > 0 && d > 0.9) goal.hit("drive");
    grip = Math.max(0, grip - 0.06 - 0.12 * Math.max(0, d - 0.6));
    drive = 0;
    cued = false;
    fatigue = Math.min(1, fatigue + 0.035 * d * d * d);
    bank += Math.max(0, d - 0.7) * 0.5;
    if (setLoad > best) {
      const first = best === 0;
      best = setLoad;
      if (!first) {
        prs++;
        flash = 1.6;
        puff(CX, FLOOR - 18, 26, 1.6);
        if (!preview) log(`PR: ${fmtKg(setLoad)}`, true);
        goal.hit("pr");
      }
    }
  }

  function endSet(missed: boolean) {
    sets++;
    // A heavy miss still teaches the body something: enough, visit after
    // visit, to make it eventually.
    if (missed) bank += 0.12;
    chalk = Math.min(1, chalk + 0.02);
    const tired = fatigue > 0.55;
    restFor = tired ? REST_TIRED : REST;
    if (!preview) {
      if (slipped) slipped = false;
      else if (missed && repsDone === 0)
        log(`missed ${fmtKg(setLoad)} at the knees`, true);
      else
        log(
          `set ${sets}: ${fmtKg(setLoad)} × ${repsDone}${missed ? ", missed the next" : setSlow ? ", the last one slow" : ""}${tired ? ". tired: resting longer" : ""}`,
          true
        );
    }
    // The preview loads itself: more when it's easy, less after a miss.
    if (autoplay()) {
      grip = 1;
      if (missed) plates.pop();
      else if (difficulty() < 0.86 && plates.length < PER_SIDE)
        plates.push(plates.length < 3 ? 10 : 5);
      plates.sort((a, b) => b - a);
    }
    phase = "rest";
    phaseT = 0;
  }

  /** Banked work turns into strength while resting; less so when worn out. */
  function recover(dt: number, away = false) {
    const pay = away ? bank : Math.min(bank, bank * dt * (1 - fatigue) * 0.02);
    const gain = pay * 6 * Math.pow(180 / e1rm, 2);
    bank -= pay;
    const was = Math.floor(e1rm / 2.5);
    e1rm += gain;
    fatigue = away ? 0 : Math.max(0, fatigue - dt * 0.012);
    if (!away && Math.floor(e1rm / 2.5) > was && !preview) {
      log(`stronger: they could pull ${Math.round(e1rm)} kg now`, true);
      goal.hit("stronger");
    }
    return gain;
  }

  function catchUp(sec: number) {
    if (sec < 30) {
      recover(sec);
      return;
    }
    const was = e1rm;
    const tired = fatigue;
    recover(sec, true);
    const gained = e1rm - was;
    if (!preview && sec > 45)
      log(
        `away ${fmtAway(sec)}: ${tired > 0.2 ? "rested and " : ""}recovered${gained > 0.4 ? `, +${gained.toFixed(1)} kg stronger` : ""}`,
        true
      );
    restFor = 3;
  }

  layout();
  if (!preview) {
    if (fresh) log(`${fmtKg(load())} on the bar. first set coming up`, true);
    else catchUp(start - (saved!.seen || start));
  }

  // ── Plates in hand ──

  let carry: { kg: number; x: number; y: number } | null = null;
  let pointer = { x: -99, y: -99 };
  let tug = 0; // a "can't, mid-set" shake

  // ── The loop ──

  let countsTimer = 0;
  run(
    {
      step(dt) {
        phaseT += dt;
        if (flash > 0) flash -= dt;
        if (tug > 0) tug -= dt;
        if (shout > 0) shout -= dt;
        const d = difficulty();
        switch (phase) {
          case "rest":
            p += (0 - p) * Math.min(1, dt * 6);
            recover(dt);
            if (phaseT >= restFor && !carry && plates.length >= 0) startSet();
            break;
          case "chalk":
            // A clap of chalk at the chest.
            if (phaseT > 0.5 && phaseT - dt <= 0.5 && grip > 0.2)
              puff(CX, FLOOR - 22, 6);
            if (phaseT > 1.1) {
              phase = "setup";
              phaseT = 0;
            }
            break;
          case "setup":
            if (phaseT > 0.7) {
              phase = "pull";
              phaseT = 0;
              stall = 0;
            }
            break;
          case "pull": {
            // Quick off the floor, slowest at the knees, quick again to lockout.
            const dd = d - drive;
            const stick = clamp((dd - 0.78) * 4, 0, 0.97);
            const v =
              1.25 *
              (1 - stick * Math.exp(-(((p - 0.36) / 0.13) ** 2))) *
              (1 - fatigue * 0.3);
            const fails = dd > 1.0;
            // Bare hands on a heavy bar: it rolls out of their fingers near the top.
            if (!slip && p > 0.7 && grip < 0.15 && d > 0.85) {
              slip = true;
              slipped = true;
              phase = "drop";
              phaseT = 0;
              barDrop = 1;
              if (!preview)
                log("it slipped out of their hands: chalk up", true);
              break;
            }
            if (fails && p > 0.3) {
              stall += dt;
              p += Math.sin(stall * 18) * 0.002;
              if (stall > 2.2) {
                phase = "drop";
                phaseT = 0;
                barDrop = 1;
                fatigue = Math.min(1, fatigue + 0.05);
              }
            } else {
              p = Math.min(1, p + v * dt);
              if (phaseT > 2.2) setSlow = true;
            }
            if (p >= 1) {
              phase = "top";
              phaseT = 0;
              finishRep(d);
            }
            break;
          }
          case "top":
            if (phaseT > 0.55) {
              phase = "lower";
              phaseT = 0;
            }
            break;
          case "lower":
            p = Math.max(0, p - dt * 1.3);
            if (p <= 0) {
              puff(CX - BAR_END + 2, FLOOR - 1, 3, 0.4);
              puff(CX + BAR_END - 2, FLOOR - 1, 3, 0.4);
              if (repsDone >= repsPlanned) endSet(false);
              else if (difficulty() > 1.0) endSet(true);
              else {
                phase = "setup";
                phaseT = 0.3;
              }
            }
            break;
          case "drop":
            slip = false;
            p = Math.max(0, p - dt * 4);
            if (p <= 0 && barDrop > 0) {
              barDrop = 0;
              puff(CX - BAR_END + 2, FLOOR - 1, 8, 0.7);
              puff(CX + BAR_END - 2, FLOOR - 1, 8, 0.7);
            }
            if (phaseT > 1) endSet(true);
            break;
        }
        for (let k = dust.length - 1; k >= 0; k--) {
          const c = dust[k];
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          c.vx *= 1 - dt * 1.5;
          c.vy = c.vy * (1 - dt * 1.2) + dt * 0.6;
          c.life -= dt;
          if (c.life <= 0) dust.splice(k, 1);
        }

        countsTimer -= dt;
        if (countsTimer <= 0 && !preview) {
          countsTimer = 0.5;
          setCounts([
            [fmtKg(load()), "on the bar"],
            [`${Math.round(e1rm)} kg`, "max, fresh"],
            [`${Math.round(fatigue * 100)}%`, "tired"],
            [prs, prs === 1 ? "PR" : "PRs"],
          ]);
        }
      },

      render(t) {
        const put = (
          x: number,
          y: number,
          v: number,
          tone: Tone = "fg",
          layer = 0
        ) => f.put(col(Math.round(x)), row(Math.round(y)), v, tone, layer);
        const top = (x: number, y: number, v: number, tone: Tone = "fg") =>
          put(x, y, v, tone, 1);
        /** A thick line between two points. */
        const limb = (
          x0: number,
          y0: number,
          x1: number,
          y1: number,
          w: number,
          v: number,
          tone: Tone = "fg",
          layer = 0
        ) => {
          const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
          for (let k = 0; k <= n; k++) {
            const u = k / n;
            const x = x0 + (x1 - x0) * u,
              y = y0 + (y1 - y0) * u;
            for (let i = 0; i < w; i++)
              put(x + i - (w - 1) / 2, y, v, tone, layer);
          }
        };

        // The platform: wood in the middle, rubber either side, and chalk on it.
        for (let x = -2; x <= SW - 14; x++) {
          const wood = x >= CX - 8 && x <= CX + 8;
          put(x, FLOOR, wood ? 0.5 : 0.28, wood ? "orange" : "fg");
          put(
            x,
            FLOOR + 1,
            wood ? (x % 4 === 0 ? 0.22 : 0.36) : 0.2,
            wood ? "orange" : "fg"
          );
          put(x, FLOOR + 2, 0.12);
          if (hash(x, 0, 50) < chalk * 0.6 && Math.abs(x - CX) < 18)
            put(x, FLOOR, 0.65 + hash(x, 1, 51) * 0.2);
        }
        for (let x = -12; x <= SW + 8; x++)
          if (x % 2 === 0)
            put(
              x,
              FLOOR + 3,
              0.12 * (1 - Math.abs(x - SW / 2) / (SW / 2 + 16))
            );

        // The chalk bowl.
        for (let i = -3; i <= 3; i++) put(BOWL.x + i, BOWL.y, 0.5);
        for (let i = -4; i <= 4; i++)
          put(BOWL.x + i, BOWL.y - 1, i === -4 || i === 4 ? 0.5 : 0.85);
        for (let i = -2; i <= 2; i++)
          put(BOWL.x + i, BOWL.y - 2, hash(i, 2, 52) < 0.7 ? 0.9 : 0.6);

        // The plate rack: a base rail and dividers, the plates on edge in it.
        for (let x = RACK.x - 2; x <= SLOT(PLATES.length - 1) + 3; x++) {
          put(x, FLOOR - 1, 0.5);
          if ((x - RACK.x + 2) % RACK.gap === 0) put(x, FLOOR - 2, 0.42);
        }
        PLATES.forEach((pl, k) => {
          const hover = slotUnder(pointer.x, pointer.y) === k && !carry;
          for (let n = 0; n < 2; n++)
            for (let j = 0; j < pl.h; j++) {
              const rim = j === 0 || j === pl.h - 1;
              put(
                SLOT(k) + n,
                FLOOR - 2 - j,
                (pl.v - (rim ? 0.15 : 0) - n * 0.12) * (hover ? 1.12 : 1),
                pl.tone
              );
            }
        });

        // The lifter, bar and plates, posed by p.
        const e = p * p * (3 - 2 * p);
        const shake =
          phase === "pull" && stall > 0 ? Math.sin(t * 40) * 0.3 : 0;
        // Heights over the floor: from the start position to lockout. From
        // the front the back's lean reads as a shorter torso, the knees as
        // pushed out over the feet.
        const barY = FLOOR - 5 - e * 11;
        const shY = FLOOR - 19 - e * 8.5;
        const hipY = FLOOR - 12 - e * 6;
        const kneeY = FLOOR - 8 - e * 1.5;
        const kneeX = 4.6 - e * 1.6;
        const skin = 0.62;
        // Legs: shoes, shins out to the knees, thighs in to the hips.
        for (const s of [-1, 1]) {
          for (let i = 0; i < 3; i++) put(CX + s * (2.5 + i), FLOOR - 1, 0.85);
          limb(CX + s * 3, FLOOR - 2, CX + s * kneeX, kneeY, 2, skin);
          limb(CX + s * kneeX, kneeY, CX + s * 2.6, hipY + 1, 2, 0.36);
        }
        // Torso: shorts at the hips, then the shirt out to the shoulders.
        for (let y = Math.round(shY); y <= Math.round(hipY); y++) {
          const u = (y - shY) / Math.max(1, hipY - shY);
          const half = 4.5 - u * 1.5;
          const shorts = y >= hipY - 1.5;
          for (let x = -Math.round(half); x <= Math.round(half); x++)
            put(
              CX + x,
              y,
              shorts ? 0.32 : 0.5 + (Math.abs(x) <= 1 && u < 0.4 ? 0.06 : 0),
              shorts ? "fg" : "ember"
            );
        }
        // Neck and head, hair on top; looking down the bar on the way up.
        for (const x of [0, 1]) put(CX - 0.5 + x, shY - 1, skin * 0.9);
        for (let y = 0; y < 5; y++)
          for (let x = -2; x <= 1; x++) {
            const corner = (y === 0 || y === 4) && (x === -2 || x === 1);
            if (corner) continue;
            put(CX + x + 0.5 + shake, shY - 2 - y, y >= 3 ? 0.3 : skin);
          }
        // Arms, straight, from the shoulders to the hands on the bar.
        for (const s of [-1, 1])
          limb(CX + s * 4.5, shY + 1, CX + s * 6, barY - 0.5, 2, skin, "fg", 1);
        // Hands: white with chalk, skin when it's worn off.
        const hand = grip > 0.15 ? 0.95 : skin;
        for (const s of [-1, 1]) {
          top(CX + s * 6, barY - 1, hand);
          top(CX + s * 6, barY, hand);
          top(CX + s * 7, barY, hand * 0.95);
        }
        // On a heavy pull, the moment to cue them: a mark over the head at
        // the sticking point. Then the shout itself.
        const inStick = phase === "pull" && p >= STICK[0] && p <= STICK[1];
        if (inStick && !cued && difficulty() > 0.88 && !preview)
          for (const s of [-1, 1])
            top(
              CX + s * 2 + 0.5,
              shY - 9,
              0.55 + 0.4 * Math.abs(Math.sin(t * 9)),
              "gold"
            );
        if (shout > 0)
          for (let k = 0; k < 3; k++)
            top(
              CX - 1 + k + 0.5,
              shY - 9 - Math.round((1 - shout) * 2),
              Math.min(1, shout * 1.4),
              "gold"
            );

        // The bar: knurled in the middle, whipping at the ends under a heavy load.
        const whip =
          e > 0.95 && load() > 160 ? Math.min(1.5, (load() - 160) / 80) : 0;
        for (let x = -BAR_END; x <= BAR_END; x++) {
          const bend = whip * Math.pow(Math.abs(x) / BAR_END, 2);
          const sleeve = Math.abs(x) >= SLEEVE;
          const knurl = !sleeve && Math.abs(x) < 10 && x % 2 === 0;
          top(CX + x, barY + bend, sleeve ? 0.85 : knurl ? 0.6 : 0.75);
        }
        for (const s of [-1, 1]) {
          top(CX + s * (SLEEVE - 1), barY - 1, 0.8);
          top(CX + s * (SLEEVE - 1), barY + 1, 0.8);
        }
        // The plates, inside out, each a cell thick (the 25s two), edge-on.
        for (const s of [-1, 1]) {
          let x = SLEEVE;
          for (const kg of plates) {
            const pl = plateOf(kg);
            const w = kg === 25 ? 2 : 1;
            for (let i = 0; i < w; i++) {
              const bend = whip * Math.pow((x + i) / BAR_END, 2);
              const glow = flash > 0 ? 0.15 * Math.sin(flash * 10) : 0;
              for (
                let j = -Math.floor(pl.h / 2);
                j <= Math.floor(pl.h / 2);
                j++
              ) {
                const rim = Math.abs(j) === Math.floor(pl.h / 2);
                top(
                  CX + s * (x + i),
                  barY + bend + j,
                  clamp(pl.v + glow - (rim ? 0.15 : 0), 0, 1),
                  pl.tone
                );
              }
            }
            x += w;
          }
          // The collar, outside the last plate.
          if (plates.length)
            for (let j = -1; j <= 1; j++)
              top(CX + s * x, barY + whip * Math.pow(x / BAR_END, 2) + j, 0.55);
        }

        // While carrying a plate: it in hand, and where it'd go.
        if (carry) {
          const pl = plateOf(carry.kg);
          disc(carry.x, carry.y, pl.h / 2, pl, 1, top);
          if (nearBar(carry.x, carry.y))
            for (const s of [-1, 1]) {
              const x =
                SLEEVE + plates.reduce((a, kg) => a + (kg === 25 ? 2 : 1), 0);
              for (let j = -3; j <= 3; j++)
                put(CX + s * x, barY + j, 0.35, pl.tone);
            }
        }
        for (const c of dust) top(c.x, c.y, Math.min(0.6, c.life * 0.35));
        f.render();
      },

      catchUp,

      save() {
        if (preview) return;
        kept.save({
          v: 1,
          plates,
          e1rm,
          fatigue,
          bank,
          best,
          prs,
          sets,
          chalk,
          grip,
          seen: nowS(),
        });
      },
    },
    { preview, el: root }
  );

  type Put = (x: number, y: number, v: number, tone?: Tone) => void;
  /** A plate face-on: a disc in its colour, a rim, the hub in the middle. */
  function disc(
    cx: number,
    cy: number,
    r: number,
    pl: Plate,
    k: number,
    put: Put
  ) {
    const R = Math.ceil(r);
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const d = Math.hypot(x, y);
        if (d > r + 0.2) continue;
        const hub = d < 1;
        put(
          cx + x,
          cy + y,
          (hub ? 0.85 : d > r - 0.8 ? pl.v * 0.75 : pl.v * 0.9) * k,
          hub ? "fg" : pl.tone
        );
      }
  }

  const toScene = (px: number, py: number) => {
    const { i, j } = f.cellAt(px, py);
    return { x: i - baseCol, y: j - baseRow };
  };
  // Declared as functions, so the first render (inside run) can use them.
  function slotUnder(x: number, y: number) {
    return PLATES.findIndex(
      (pl, k) =>
        x >= SLOT(k) - 1 &&
        x <= SLOT(k) + 2 &&
        y <= FLOOR &&
        y >= FLOOR - 2 - pl.h
    );
  }
  function barY0() {
    return FLOOR - 5;
  }
  function nearBar(x: number, y: number) {
    return (
      Math.abs(Math.abs(x - CX) - (SLEEVE + 3)) <= 6 &&
      Math.abs(y - barY0()) <= 6
    );
  }
  const onOuterPlate = (x: number, y: number) => {
    if (!plates.length) return false;
    const w = plates.reduce((a, kg) => a + (kg === 25 ? 2 : 1), 0);
    const dx = Math.abs(x - CX);
    return (
      dx >= SLEEVE + w - 2 && dx <= SLEEVE + w + 1 && Math.abs(y - barY0()) <= 4
    );
  };
  const onBowl = (x: number, y: number) =>
    Math.abs(x - BOWL.x) <= 5 && y >= BOWL.y - 4 && y <= BOWL.y + 1;
  const onLifter = (x: number, y: number) =>
    Math.abs(x - CX) <= 6 && y >= FLOOR - 32 && y < FLOOR;
  const busy = () => phase !== "rest";

  if (preview) {
    new ResizeObserver(() => layout()).observe(root);
    onTheme(() => {
      f.readColors();
      f.paintGround();
    });
    return;
  }

  // ── Input ──

  drag(f, {
    down(px, py) {
      const q = toScene(px, py);
      pointer = q;
      const k = slotUnder(q.x, q.y);
      if (k >= 0) {
        carry = { kg: PLATES[k].kg, x: q.x, y: q.y };
        return;
      }
      if (onOuterPlate(q.x, q.y)) {
        if (busy() && p > 0.02) {
          tug = 0.4;
          log("not mid-set", true);
          return;
        }
        const kg = plates.pop()!;
        carry = { kg, x: q.x, y: q.y };
        log(`off: a pair of ${kg}s. ${fmtKg(load())} on the bar`);
      }
    },
    move(px, py) {
      const q = toScene(px, py);
      pointer = q;
      if (carry) {
        carry.x = q.x;
        carry.y = q.y;
      }
      f.canvas.style.cursor = carry
        ? "grabbing"
        : slotUnder(q.x, q.y) >= 0 || onOuterPlate(q.x, q.y)
          ? "grab"
          : onLifter(q.x, q.y) || onBowl(q.x, q.y)
            ? "pointer"
            : "default";
    },
    up(px, py, moved) {
      const q = toScene(px, py);
      if (carry) {
        const kg = carry.kg;
        carry = null;
        if (nearBar(q.x, q.y)) {
          const w =
            plates.reduce((a, k) => a + (k === 25 ? 2 : 1), 0) +
            (kg === 25 ? 2 : 1);
          if (busy() && p > 0.02) log("not mid-set: after this one", true);
          else if (w > PER_SIDE + 1) log("the sleeves are full", true);
          else {
            plates.push(kg);
            plates.sort((a, b) => b - a);
            const d = difficulty();
            log(
              `${fmtKg(load())}${d > 1 ? ": more than they've got, today" : d > 0.93 ? ": near their max" : d < 0.6 ? ": a warm-up" : ""}`,
              true
            );
            if (phase === "rest") restFor = Math.min(restFor, phaseT + 2);
            if (load() >= 120) goal.hit("load");
          }
        }
        return;
      }
      if (!moved && onBowl(q.x, q.y)) {
        if (grip > 0.9) log("their hands are already white", true);
        else {
          grip = 1;
          chalk = Math.min(1, chalk + 0.01);
          puff(BOWL.x, BOWL.y - 3, 10);
          puff(CX, FLOOR - 22, 12);
          log("chalked up", true);
          goal.hit("chalk");
        }
        return;
      }
      if (!moved && onLifter(q.x, q.y)) {
        if (phase === "rest") {
          startSet();
          log("next set now");
        } else if (phase === "pull" && !cued) {
          // The cue: only at the sticking point does it help.
          cued = true;
          shout = 1;
          if (p >= STICK[0] && p <= STICK[1]) {
            drive = DRIVE;
            log(
              difficulty() > 0.95 ? "drive! they grind through" : "drive!",
              true
            );
          } else
            log(
              p < STICK[0]
                ? "too soon: wait for the knees"
                : "too late: it's past the hard part",
              true
            );
        } else log(`${fmtKg(setLoad)}, rep ${repsDone + 1} of ${repsPlanned}`);
      }
    },
  });

  new ResizeObserver(() => layout()).observe(root);
  onMode(() => layout());
  document.fonts?.ready.then(() => layout());
  onTheme(() => {
    f.readColors();
    f.paintGround();
  });
}
