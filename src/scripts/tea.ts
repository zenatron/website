/**
 * Tea: a tray on the table, a glass kettle on its warmer, and the six teas
 * on the shelf beside it, each brewed its own way.
 *
 * The oolongs and the jasmine go in a glass gaiwan, gongfu style: many
 * short steeps of the same leaves, which unfurl a little more each time,
 * with the colour peaking around the third and fading after. The first
 * steep of an oolong is a rinse, and it goes over the tea pet. Assam and
 * Earl Grey steep in a glass mug, a bag or a basket you lift out; matcha
 * is whisked in a bowl.
 *
 * The kettle tells its heat the old way, by its bubbles: shrimp eyes, crab
 * eyes, fish eyes, then a rolling boil. Cups left standing go cold, and
 * what's cold goes over the tea pet, a little clay toad that darkens with
 * every pour, visit after visit.
 */
import {
  Field,
  clamp,
  counts,
  drag,
  fmtAway,
  hash,
  logger,
  onTheme,
  run,
  store,
  type Tone,
} from "./exhibit";

type Vessel = "gaiwan" | "mug" | "bowl";
type Tea = {
  id: string;
  name: string;
  vessel: Vessel;
  /** °C the kettle warms to for it. */
  temp: number;
  /** The liquor's hue, and how deep it gets at full strength. */
  tone: Tone;
  deep: number;
  /** The tin: its body and the band on its label. */
  tin: [number, Tone];
  /** Gaiwan: seconds per steep, from the first (a rinse, if 0). */
  steeps?: number[];
  /** Mug: seconds for a good cup; past twice that, stewed. */
  ideal?: number;
  /** How the leaves look dry: rolled, pearls, flat; flowers among them. */
  leaf: "rolled" | "pearl" | "bag" | "loose";
  flower?: Tone;
  notes: string[];
};

const TEAS: Tea[] = [
  {
    id: "tieguanyin",
    name: "Tieguanyin",
    vessel: "gaiwan",
    temp: 95,
    tone: "gold",
    deep: 0.5,
    tin: [0.62, "green"],
    steeps: [0, 20, 25, 30, 40, 50, 65, 80, 100],
    leaf: "rolled",
    notes: [
      "orchid, and something buttery",
      "orchid, a mineral finish",
      "creamy, floral",
      "softer now, sweet",
      "thin and sweet, nearly spent",
    ],
  },
  {
    id: "osmanthus",
    name: "Osmanthus oolong",
    vessel: "gaiwan",
    temp: 95,
    tone: "gold",
    deep: 0.72,
    tin: [0.4, "orange"],
    steeps: [0, 20, 25, 30, 40, 55, 70, 90],
    leaf: "rolled",
    flower: "orange",
    notes: [
      "apricot and honey",
      "osmanthus, ripe apricot",
      "honeyed, roasty underneath",
      "the flowers fading, still sweet",
      "mostly the roast now",
    ],
  },
  {
    id: "jasmine",
    name: "Jasmine pearls",
    vessel: "gaiwan",
    temp: 80,
    tone: "gold",
    deep: 0.32,
    tin: [0.5, "violet"],
    steeps: [30, 40, 50, 65, 85],
    leaf: "pearl",
    notes: [
      "jasmine, all of it at once",
      "jasmine and a green sweetness",
      "lighter, still fragrant",
      "a ghost of jasmine",
    ],
  },
  {
    id: "assam",
    name: "Assam",
    vessel: "mug",
    temp: 100,
    tone: "ember",
    deep: 0.92,
    tin: [0.28, "orange"],
    ideal: 45,
    leaf: "bag",
    notes: ["malty, full, a builder's tea"],
  },
  {
    id: "earlgrey",
    name: "Earl Grey",
    vessel: "mug",
    temp: 96,
    tone: "orange",
    deep: 0.8,
    tin: [0.34, "blue"],
    ideal: 35,
    leaf: "loose",
    flower: "blue",
    notes: ["bergamot, bright and citrusy"],
  },
  {
    id: "matcha",
    name: "Matcha",
    vessel: "bowl",
    temp: 80,
    tone: "green",
    deep: 0.85,
    tin: [0.56, "green"],
    leaf: "loose",
    notes: ["grassy, sweet, a little umami"],
  },
];
const TEA = (id: string) => TEAS.find((t) => t.id === id) ?? TEAS[0];

/** The kettle's heat by its bubbles. */
const STAGES: [number, string][] = [
  [70, "shrimp eyes"],
  [80, "crab eyes"],
  [88, "fish eyes"],
  [97, "a rolling boil"],
];
const stageOf = (T: number) =>
  STAGES.reduce((s, [t, name], k) => (T >= t ? k : s), -1);

const COLD = 40; // °C a cup's gone cold at
const ROOM = 22;

// ── The scene, in cells ──
const SW = 74;
const SH = 30;
const FLOOR = 28; // the table
const TRAY = 24; // the tray's top
const SHELF = 6; // a shelf on the wall above the tray
const TINX = (k: number) => 5 + k * 5;
const TINY = (_k: number) => SHELF - 5;
const HOME = { x: 3, y: TRAY - 2 }; // the kettle's warmer
const VX = 28; // the vessel's middle
const PITCHER = { x: 42, y: TRAY - 1 };
const CUPX = [50, 55, 60];
const PET = { x: 67, y: TRAY - 1 };

type Liquid = { level: number; strength: number; temp: number };
type Saved = {
  v: 1;
  tea: string;
  steep: number;
  unfurl: number;
  vessel: Liquid & {
    since: number;
    bag: boolean;
    milk: boolean;
    foam: number;
    powder: boolean;
  };
  pitcher: Liquid;
  cups: Liquid[];
  kettle: { temp: number; water: number };
  patina: number;
  pours: number;
  cupsDrunk: number;
  seen: number;
};

export function mountTea(root: HTMLElement, opts: { preview?: boolean } = {}) {
  const preview = !!opts.preview;
  const f = new Field(root);
  const log = logger(
    root.querySelector<HTMLElement>("[data-ex-log]"),
    root.querySelector<HTMLElement>("[data-ex-announce]")
  );
  const setCounts = counts(root.querySelector<HTMLElement>("[data-ex-stats]"));
  const kept = store<Saved>("pvish:tea");
  const saved = preview ? null : kept.load();
  const fresh = !saved || saved.v !== 1;
  const nowS = () => Date.now() / 1000;
  const start = nowS();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const empty = (): Liquid => ({ level: 0, strength: 0, temp: ROOM });

  let tea = TEA(fresh ? "tieguanyin" : saved.tea);
  let steep = fresh ? 0 : saved.steep;
  let unfurl = fresh ? 0 : saved.unfurl;
  const vessel = fresh
    ? { ...empty(), since: 0, bag: true, milk: false, foam: 0, powder: true }
    : saved.vessel;
  let pitcher: Liquid = fresh ? empty() : saved.pitcher;
  let cups: Liquid[] = fresh ? [0, 1, 2].map(empty) : saved.cups;
  // On a first visit the kettle's already warming, a few seconds off.
  const kettle = fresh ? { temp: 64, water: 1 } : saved.kettle;
  let patina = fresh ? 0.08 : saved.patina;
  let pours = fresh ? 0 : saved.pours;
  let cupsDrunk = fresh ? 0 : saved.cupsDrunk;
  let stage = stageOf(kettle.temp);

  // ── Layout: the whole tray, beside the card or above it ──

  let baseCol = 0,
    baseRow = 0;
  const col = (x: number) => baseCol + x;
  const row = (y: number) => baseRow + y;

  function layout() {
    const w = root.clientWidth,
      h = root.clientHeight;
    const needW = SW + 4,
      needH = SH + 4;
    if (preview) {
      f.size(
        clamp(Math.floor(Math.min(w / (needW + 2), h / (needH + 2))), 3, 6)
      );
      baseCol = Math.round((f.cols - SW) / 2);
      baseRow = Math.round((f.rows - SH) / 2);
      return;
    }
    const base = root.getBoundingClientRect();
    const intro = root
      .querySelector<HTMLElement>("[data-ex-intro]")!
      .getBoundingClientRect();
    const introRight = intro.right - base.left,
      introTop = intro.top - base.top;
    const sidePitch = Math.min(
      12,
      Math.floor(Math.min((w - introRight - 24) / needW, (h - 110) / needH))
    );
    const stackPitch = Math.min(
      12,
      Math.floor(Math.min((w - 8) / needW, (introTop - 80) / needH))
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
      baseRow = Math.max(Math.ceil(90 / p), Math.round((f.rows - SH) / 2) + 2);
    } else {
      baseCol = Math.round((f.cols - SW) / 2);
      const bottomRow = Math.floor((introTop - f.oy) / p) - 2;
      baseRow = Math.max(Math.ceil(70 / p), bottomRow - SH);
    }
  }

  // ── Moving parts ──

  /** The kettle: where it is, where it rests, how far it's tipped. */
  const kp = { x: HOME.x, y: HOME.y, held: false, tilt: 0 };
  /** The whisk, for matcha. */
  const whisk = { x: VX + 11, y: TRAY - 1, held: false, lastX: 0, dir: 0 };
  type Pour = {
    from: { x: number; y: number };
    to: Liquid | "pet" | "tray";
    tx: number;
    ty: number;
    left: number;
    amt: number;
    strength: number;
    temp: number;
    tone: Tone;
  };
  let pours_: Pour[] = [];
  const steam: { x: number; y: number; life: number; drift: number }[] = [];
  const drips: { x: number; y: number; vy: number; tone: Tone; v: number }[] =
    [];
  let bagUp = 0; // 0..1 lifting the bag/basket out
  let decanting = 0; // s left tipping the gaiwan
  let pitcherPour = -1; // which cup the pitcher is filling, -1 none
  let pitcherWait = 0;
  let lidOn = false;
  let held: "kettle" | "whisk" | null = null;
  let grab = { dx: 0, dy: 0 };
  let pointer = { x: -99, y: -99 };

  const steeping = () =>
    tea.vessel !== "bowl" &&
    vessel.level > 0.2 &&
    (tea.vessel === "gaiwan" ? decanting <= 0 : vessel.bag);
  const steepTime = () => (vessel.since ? nowS() - vessel.since : 0);
  /** What this steep wants, in s. */
  const want = () =>
    tea.vessel === "gaiwan"
      ? tea.steeps![Math.min(steep, tea.steeps!.length - 1)] || 6
      : (tea.ideal ?? 40);
  /** How much the leaves have left to give this steep: peaking at the third, fading after. */
  const giveOf = (k: number) => {
    if (tea.vessel !== "gaiwan") return 1;
    const n = tea.steeps!.length;
    const rinse = tea.steeps![0] === 0 ? 1 : 0;
    const j = k - rinse;
    if (j < 0) return 0.25;
    return clamp(
      0.75 +
        0.25 * Math.sin(Math.min(j, 2) * 0.8) -
        Math.max(0, j - 2) * (0.75 / (n - rinse - 2)),
      0.08,
      1
    );
  };

  function setTea(t: Tea, quiet = false) {
    if (t.id === tea.id) return;
    tea = t;
    steep = 0;
    unfurl = 0;
    Object.assign(vessel, {
      ...empty(),
      since: 0,
      bag: true,
      milk: false,
      foam: 0,
      powder: true,
    });
    lidOn = false;
    if (!quiet) {
      const how =
        t.vessel === "gaiwan"
          ? `in the gaiwan, at ${t.temp}°C`
          : t.vessel === "mug"
            ? `in the mug, at ${t.temp}°C`
            : `two scoops, sifted. water at ${t.temp}°C`;
      log(`${t.name}: ${how}`, true);
    }
  }

  // ── Pouring ──

  /** Mix an amount of liquid into another. */
  function into(dst: Liquid, amt: number, strength: number, temp: number) {
    const n = dst.level + amt;
    if (n <= 0) return;
    dst.strength = (dst.strength * dst.level + strength * amt) / n;
    dst.temp = (dst.temp * dst.level + temp * amt) / n;
    dst.level = Math.min(1, n);
  }

  /** Tea soaking into the pet: it darkens by how much. A whole pour counts once. */
  function toPet(amt: number) {
    patina = Math.min(1, patina + amt * 0.012);
  }

  /** Cold leftovers in the cups go over the tea pet. */
  function clearCold(quietly = false) {
    let any = false;
    cups.forEach((c, k) => {
      if (c.level > 0.05 && c.temp < COLD) {
        any = true;
        if (quietly) {
          toPet(c.level);
          pours++;
        } else
          pours_.push({
            from: { x: CUPX[k] + 1, y: TRAY - 4 },
            to: "pet",
            tx: PET.x + 2,
            ty: PET.y - 2,
            left: 0.8,
            amt: c.level,
            strength: c.strength,
            temp: c.temp,
            tone: tea.tone,
          });
        Object.assign(c, empty());
      }
    });
    return any;
  }

  /** Tip the gaiwan into the pitcher: this steep's tea. */
  function decant() {
    if (tea.vessel !== "gaiwan" || vessel.level < 0.2 || decanting > 0)
      return false;
    const t = steepTime();
    decanting = 1.4;
    lidOn = true;
    const amt = vessel.level;
    const s = vessel.strength;
    pours_.push({
      from: { x: VX + 5, y: TRAY - 9 },
      to: pitcher,
      tx: PITCHER.x,
      ty: PITCHER.y - 6,
      left: 1.2,
      amt: amt * 0.9,
      strength: s,
      temp: vessel.temp - 4,
      tone: tea.tone,
    });
    const rinse = tea.steeps![steep] === 0;
    const w = want();
    if (!preview) {
      if (rinse)
        log("a quick rinse to wake the leaves: over the tea pet", true);
      else {
        const k = steep - (tea.steeps![0] === 0 ? 1 : 0);
        const note = tea.notes[Math.min(k, tea.notes.length - 1)];
        const how =
          t > w * 1.8
            ? ", and bitter: it sat too long"
            : t < w * 0.4
              ? ", thin: too quick"
              : "";
        log(`steep ${k + 1}, ${Math.round(t)}s: ${note}${how}`, true);
      }
    }
    vessel.level = 0;
    vessel.strength = 0;
    vessel.since = 0;
    pitcherWait = 1.5;
    pitcherPour = rinse ? 99 : 0;
    steep++;
    if (steep >= tea.steeps!.length && !preview)
      log(`the ${tea.name.toLowerCase()} is spent after ${steep} steeps`, true);
    return true;
  }

  /** Lift the bag or basket out of the mug. */
  function liftBag() {
    if (tea.vessel !== "mug" || !vessel.bag || vessel.level < 0.2) return false;
    vessel.bag = false;
    bagUp = 0.001;
    const t = steepTime(),
      w = want();
    if (!preview)
      log(
        t > w * 2
          ? `${Math.round(t)}s: stewed, it's gone bitter`
          : t < w * 0.5
            ? `${Math.round(t)}s: weak, but it's tea`
            : `${Math.round(t)}s: ${tea.notes[0]}`,
        true
      );
    return true;
  }

  function addMilk() {
    if (tea.vessel !== "mug" || vessel.level < 0.2 || vessel.milk) return false;
    vessel.milk = true;
    into(vessel, 0.08, vessel.strength * 0.85, 8);
    if (!preview) log("a splash of milk", true);
    return true;
  }

  function sip(target: Liquid, name: string) {
    if (target.level < 0.05) return false;
    if (target.temp > 85) {
      if (!preview) log(`${name || "it"}: too hot to sip yet`);
      return true;
    }
    // Gone cold: nobody drinks that. It goes over the tea pet.
    if (target.temp < COLD) {
      toPet(target.level);
      pours++;
      Object.assign(target, empty());
      if (!preview) log(`${name}: gone cold, so over the tea pet`, true);
      return true;
    }
    target.level = Math.max(0, target.level - 0.34);
    if (target.level < 0.05) {
      cupsDrunk++;
      Object.assign(target, empty());
    }
    if (!preview) log(target.level < 0.05 ? `${name}: finished` : "a sip");
    return true;
  }

  // ── Over time, watched or not ──

  function heat(dt: number) {
    const on =
      !kp.held && Math.abs(kp.x - HOME.x) < 1 && Math.abs(kp.y - HOME.y) < 1;
    const goal = on ? tea.temp : ROOM;
    // Over the tea's heat, the lid's open: it comes down in seconds.
    const k = on ? (kettle.temp < goal ? 0.075 : 0.09) : 0.006;
    kettle.temp += (goal - kettle.temp) * Math.min(1, dt * k);
    if (on && kettle.temp < goal)
      kettle.temp = Math.min(goal, kettle.temp + dt * 0.4);
    const s = stageOf(kettle.temp);
    if (s > stage && on && !preview) log(`the kettle: ${STAGES[s][1]}`, s >= 2);
    stage = s;
    if (kettle.water < 0.15 && on) {
      kettle.water = 1;
      kettle.temp = Math.min(kettle.temp, 55);
      if (!preview) log("refilled the kettle");
    }
  }

  function cool(l: Liquid, dt: number, tau: number) {
    l.temp = ROOM + (l.temp - ROOM) * Math.exp(-dt / tau);
  }

  function brew(dt: number) {
    if (steeping()) {
      if (!vessel.since) vessel.since = nowS();
      const t = steepTime();
      const goal =
        (tea.vessel === "gaiwan" ? giveOf(steep) : 1) *
        (tea.temp > 0 ? clamp(vessel.temp / tea.temp, 0.5, 1.05) : 1);
      const tau = want() * 0.7;
      vessel.strength +=
        (goal * (t > want() * 1.6 ? 1.15 : 1) - vessel.strength) *
        Math.min(1, dt / tau);
      unfurl = Math.min(1, unfurl + dt * (vessel.temp / 100) * 0.018);
    }
    cool(vessel, dt, tea.vessel === "gaiwan" ? 200 : 260);
    cool(pitcher, dt, 160);
    cups.forEach((c) => cool(c, dt, 70));
    if (tea.vessel === "bowl" && vessel.foam > 0 && !whisk.held)
      vessel.foam = Math.max(0, vessel.foam - dt * 0.004);
  }

  function catchUp(sec: number) {
    const bits: string[] = [];
    const warm = cups.filter((c) => c.level > 0.05).length;
    for (let s = sec; s > 0; s -= 5) {
      const d = Math.min(5, s);
      cool(vessel, d, 220);
      cool(pitcher, d, 160);
      cups.forEach((c) => cool(c, d, 70));
    }
    kettle.temp = tea.temp;
    if (warm && cups.some((c) => c.level > 0.05 && c.temp < COLD)) {
      clearCold(true);
      bits.push(`the cups went cold and went over the tea pet`);
    }
    if (pitcher.level > 0.05 && pitcher.temp < COLD) {
      toPet(pitcher.level);
      pours++;
      Object.assign(pitcher, empty());
    }
    if (tea.vessel === "mug" && vessel.bag && vessel.level > 0.2) {
      vessel.strength = 1.2;
      bits.push("the bag stayed in: it's stewed");
    }
    if (tea.vessel === "bowl" && vessel.foam > 0) {
      vessel.foam = 0;
      bits.push("the foam on the matcha settled");
    }
    if (sec > 45 && !preview)
      log(
        `away ${fmtAway(sec)}${bits.length ? `: ${bits.join("; ")}` : ""}`,
        true
      );
  }

  layout();
  if (!preview) {
    if (fresh) log("Tieguanyin in the gaiwan. the kettle's warming", true);
    else catchUp(start - (saved!.seen || start));
  }

  // ── The preview pours for itself ──

  let autoT = 1.5;
  function auto(dt: number) {
    autoT -= dt;
    if (autoT > 0 || held) return;
    autoT = 0.6;
    if (pours_.length || decanting > 0 || pitcherPour >= 0) return;
    if (cups.some((c) => c.level > 0.05)) {
      const k = cups.findIndex((c) => c.level > 0.05);
      sip(cups[k], "");
      autoT = 1.6;
      return;
    }
    if (tea.vessel === "gaiwan" && steep >= tea.steeps!.length) {
      const order = ["tieguanyin", "osmanthus", "jasmine"];
      setTea(TEA(order[(order.indexOf(tea.id) + 1) % order.length]), true);
      return;
    }
    if (vessel.level < 0.2) {
      if (kettle.temp < tea.temp - 3) return;
      // Carry the kettle over and pour.
      kp.held = true;
      kp.x = VX - 10;
      kp.y = TRAY - 9;
      autoPour = 1.6;
      return;
    }
    if (steepTime() > want()) decant();
  }
  let autoPour = 0;

  // ── The loop ──

  let countsTimer = 0;
  run(
    {
      step(dt) {
        heat(dt);
        brew(dt);
        if (preview) {
          auto(dt);
          if (autoPour > 0) {
            autoPour -= dt;
            if (autoPour <= 0) kp.held = false;
          }
        }

        // The kettle tips when its spout is over the vessel, and pours.
        const spout = { x: kp.x + 12, y: kp.y - 9 };
        const mouth =
          tea.vessel === "mug"
            ? [VX - 4, VX + 4]
            : tea.vessel === "bowl"
              ? [VX - 5, VX + 5]
              : [VX - 4, VX + 4];
        const rim =
          TRAY - (tea.vessel === "mug" ? 12 : tea.vessel === "bowl" ? 6 : 8);
        const over =
          kp.held &&
          spout.x >= mouth[0] - 1 &&
          spout.x <= mouth[1] + 2 &&
          spout.y <= rim - 1 &&
          spout.y >= rim - 16;
        kp.tilt += ((over ? 1 : 0) - kp.tilt) * Math.min(1, dt * 8);
        if (
          over &&
          kp.tilt > 0.6 &&
          kettle.water > 0.02 &&
          vessel.level < 1 &&
          decanting <= 0
        ) {
          const amt = dt * 0.45;
          if (vessel.level < 0.02) {
            vessel.temp = kettle.temp;
            if (!preview) {
              const d = kettle.temp - tea.temp;
              if (d < -12)
                log(`only ${Math.round(kettle.temp)}°C: it'll be thin`, true);
              else if (d > 8)
                log(
                  `${Math.round(kettle.temp)}°C is hot for ${tea.name.toLowerCase()}: it'll turn bitter`,
                  true
                );
            }
          }
          into(vessel, amt, vessel.strength * 0.6, kettle.temp);
          kettle.water = Math.max(0, kettle.water - amt * 0.18);
          lidOn = false;
          // Matcha is the powder itself: it's all in, once it's wet.
          if (tea.vessel === "bowl") {
            vessel.strength = vessel.powder || vessel.strength > 0 ? 0.9 : 0;
            vessel.powder = false;
          }
          if (vessel.level >= 1 && tea.vessel === "gaiwan") lidOn = true;
        }
        if (!kp.held) {
          const k = Math.min(1, dt * 7);
          kp.x += (HOME.x - kp.x) * k;
          kp.y += (HOME.y - kp.y) * k;
        }

        // The gaiwan tipping into the pitcher, then the pitcher into the cups.
        if (decanting > 0) {
          decanting -= dt;
          if (decanting <= 0) lidOn = false;
        }
        if (pitcherPour >= 0 && !pours_.some((p) => p.to === pitcher)) {
          pitcherWait -= dt;
          if (pitcherWait <= 0 && pitcher.level > 0.02) {
            if (pitcherPour === 99) {
              pours_.push({
                from: { x: PITCHER.x + 3, y: PITCHER.y - 7 },
                to: "pet",
                tx: PET.x + 2,
                ty: PET.y - 2,
                left: 1,
                amt: pitcher.level,
                strength: pitcher.strength,
                temp: pitcher.temp,
                tone: tea.tone,
              });
              Object.assign(pitcher, empty());
              pitcherPour = -1;
            } else {
              if (pitcherPour === 0) clearCold();
              const k = pitcherPour;
              const share = pitcher.level / (3 - k);
              pours_.push({
                from: { x: PITCHER.x + 3, y: PITCHER.y - 7 },
                to: cups[k],
                tx: CUPX[k] + 1,
                ty: TRAY - 4,
                left: 0.55,
                amt: share * 3,
                strength: pitcher.strength,
                temp: pitcher.temp,
                tone: tea.tone,
              });
              pitcher.level -= share;
              pitcherWait = 0.6;
              pitcherPour = k + 1 > 2 ? -1 : k + 1;
            }
          }
        }
        for (let k = pours_.length - 1; k >= 0; k--) {
          const p = pours_[k];
          const d = Math.min(dt, p.left);
          const amt = (p.amt * d) / Math.max(0.01, p.left);
          if (p.to === "pet") toPet(amt);
          else if (p.to !== "tray") into(p.to, amt, p.strength, p.temp);
          p.amt -= amt;
          p.left -= d;
          if (p.left <= 0) {
            if (p.to === "pet") pours++;
            pours_.splice(k, 1);
          }
        }

        // The bag or basket rising out, dripping.
        if (bagUp > 0) {
          bagUp = Math.min(1, bagUp + dt * 1.2);
          if (bagUp < 1 && Math.random() < dt * 14)
            drips.push({
              x: VX - 1 + Math.random() * 3,
              y: TRAY - 14,
              vy: 0,
              tone: tea.tone,
              v: 0.7,
            });
          if (bagUp >= 1) bagUp = 0;
        }
        for (let k = drips.length - 1; k >= 0; k--) {
          const d = drips[k];
          d.vy += 40 * dt;
          d.y += d.vy * dt;
          if (d.y > TRAY - 3) drips.splice(k, 1);
        }

        // Steam off anything hot.
        const hot: [number, number, number][] = [];
        if (kettle.temp > 70)
          hot.push([kp.x + 12, kp.y - 10, (kettle.temp - 70) / 30]);
        if (vessel.level > 0.1 && vessel.temp > 55)
          hot.push([
            VX,
            TRAY - (tea.vessel === "mug" ? 13 : 9),
            (vessel.temp - 55) / 40,
          ]);
        cups.forEach((c, k) => {
          if (c.level > 0.05 && c.temp > 50)
            hot.push([CUPX[k] + 1, TRAY - 5, (c.temp - 50) / 40]);
        });
        if (!still)
          for (const [x, y, s] of hot)
            if (Math.random() < dt * 5 * s)
              steam.push({
                x: x + (Math.random() - 0.5) * 2,
                y,
                life: 1.6 + Math.random(),
                drift: (Math.random() - 0.5) * 0.8,
              });
        for (let k = steam.length - 1; k >= 0; k--) {
          const s = steam[k];
          s.y -= dt * 2.2;
          s.x += Math.sin((s.y + s.drift * 10) * 0.7) * dt * 0.9 + s.drift * dt;
          s.life -= dt;
          if (s.life <= 0) steam.splice(k, 1);
        }

        countsTimer -= dt;
        if (countsTimer <= 0 && !preview) {
          countsTimer = 0.5;
          const st =
            tea.vessel === "gaiwan"
              ? steep >= tea.steeps!.length
                ? "spent"
                : tea.steeps![steep] === 0
                  ? "rinse next"
                  : `steep ${steep + (tea.steeps![0] === 0 ? 0 : 1)}`
              : tea.vessel === "mug"
                ? vessel.level < 0.2
                  ? "empty mug"
                  : vessel.bag
                    ? `${Math.round(steepTime())}s steeping`
                    : "ready"
                : vessel.level < 0.2
                  ? "dry bowl"
                  : `${Math.round(vessel.foam * 100)}% foam`;
          setCounts([
            [tea.name, ""],
            [st, ""],
            [`${Math.round(kettle.temp)}°C`, "kettle"],
            [pours, pours === 1 ? "pour on the pet" : "pours on the pet"],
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
        const liq = (l: Liquid, tone: Tone, deep: number) => ({
          v:
            l.strength < 0.02
              ? 0.14
              : clamp(0.16 + deep * l.strength, 0.16, 0.98),
          tone: l.strength < 0.02 ? ("blue" as Tone) : tone,
        });

        // The table and the tray: slats, the drain line, little feet.
        for (let x = -20; x <= SW + 16; x++)
          if (x % 2 === 0)
            put(x, FLOOR, 0.14 * (1 - Math.abs(x - SW / 2) / (SW / 2 + 24)));
        for (let x = 0; x <= SW - 1; x++) {
          put(x, TRAY, x === 0 || x === SW - 1 ? 0.55 : 0.42, "orange");
          put(x, TRAY + 1, x % 3 === 0 ? 0.12 : 0.3, "orange");
          put(x, TRAY + 2, 0.38, "orange");
        }
        for (const x of [2, SW - 3]) put(x, TRAY + 3, 0.4, "orange");
        // What's spilled and drained shows on the slats near the pet.
        for (let x = PET.x - 6; x < SW - 1; x++)
          if (hash(x, 1, 5) < patina * 0.8)
            put(x, TRAY, 0.4 + patina * 0.3, "ember");

        // The shelf of tins on the wall, on two brackets.
        for (let x = 2; x <= 37; x++) put(x, SHELF, 0.5, "orange");
        for (const x of [4, 35])
          for (let k = 1; k <= 3; k++)
            put(x + (x < 20 ? k - 1 : 1 - k), SHELF + k, 0.4, "orange");
        TEAS.forEach((tt, k) => {
          const x = TINX(k),
            y = TINY(k);
          const on = tt.id === tea.id;
          const lift = on ? -1 : 0;
          const hover =
            pointer.x >= x &&
            pointer.x <= x + 2 &&
            pointer.y >= y &&
            pointer.y <= y + 4;
          for (let j = 0; j < 5; j++)
            for (let i = 0; i < 3; i++) {
              const band = j === 2 || (j === 3 && tt.id === "assam");
              const v = band
                ? 0.85
                : j === 0
                  ? tt.tin[0] + 0.12
                  : tt.tin[0] * (i === 0 ? 1.15 : 0.9);
              put(
                x + i,
                y + j + lift,
                v * (hover || on ? 1 : 0.85),
                band ? tt.tin[1] : "fg"
              );
            }
          if (on) put(x + 1, y + 6, 0.9, "teal");
        });

        // The kettle's warmer.
        for (let x = HOME.x - 1; x <= HOME.x + 9; x++) {
          put(x, TRAY - 1, 0.5);
          put(x, TRAY - 2, x === HOME.x - 1 || x === HOME.x + 9 ? 0.4 : 0.3);
        }
        const on = !kp.held && Math.abs(kp.x - HOME.x) < 1;
        put(
          HOME.x + 8,
          TRAY - 1,
          on ? (kettle.temp < tea.temp - 1 ? 0.95 : 0.55) : 0.15,
          on && kettle.temp < tea.temp - 1 ? "ember" : "teal"
        );

        // The kettle: glass, the water in it, its bubbles.
        drawKettle(put, top, t);

        // The vessel.
        if (tea.vessel === "gaiwan") drawGaiwan(put, top, liq, t);
        else if (tea.vessel === "mug") drawMug(put, top, liq, t);
        else drawBowl(put, top, t);

        // Pitcher and cups (the gaiwan's), or the milk jug (Assam's).
        if (tea.vessel === "gaiwan") {
          glassShape(
            PITCHER.x - 3,
            PITCHER.y - 6,
            [6, 6, 6, 6, 6, 5],
            put,
            pitcher,
            liq
          );
          put(PITCHER.x + 3, PITCHER.y - 6, 0.5); // the spout lip
          put(PITCHER.x + 4, PITCHER.y - 7, 0.4);
          cups.forEach((c, k) => {
            const x = CUPX[k];
            glassShape(x - 1, TRAY - 4, [4, 4, 3], put, c, liq);
            if (c.level > 0.05 && c.temp < COLD)
              put(x + 1, TRAY - 2, 0.2, "blue");
          });
        } else if (tea.vessel === "mug") {
          // A small milk jug.
          const x = VX + 11;
          for (let j = 0; j < 5; j++)
            for (let i = 0; i < 4; i++)
              put(x + i, TRAY - 5 + j, j === 0 ? 0.5 : 0.75 - i * 0.05);
          put(x + 4, TRAY - 4, 0.55);
          put(x + 4, TRAY - 2, 0.55);
          put(x - 1, TRAY - 5, 0.6);
        }

        // The tea pet: a clay toad, darkening with every pour.
        drawPet(put);

        // Pours in the air: a stream from lip to surface.
        for (const p of pours_) {
          const tx = p.tx,
            ty = p.ty;
          const n = Math.max(
            2,
            Math.ceil(Math.hypot(tx - p.from.x, ty - p.from.y))
          );
          for (let k = 0; k <= n; k++) {
            const u = k / n;
            const x = p.from.x + (tx - p.from.x) * u,
              y = p.from.y + (ty - p.from.y) * u + Math.sin(u * Math.PI) * -1.5;
            const l = liq(
              { level: 1, strength: p.strength, temp: p.temp },
              p.tone,
              TEA(tea.id).deep
            );
            top(x, y, l.v * 0.9, l.tone);
          }
        }
        for (const d of drips) top(d.x, d.y, d.v, d.tone);
        for (const s of steam) top(s.x, s.y, Math.min(0.28, s.life * 0.14));

        // Hover: what a click would do.
        f.render();
      },

      catchUp,

      save() {
        if (preview) return;
        kept.save({
          v: 1,
          tea: tea.id,
          steep,
          unfurl,
          vessel,
          pitcher,
          cups,
          kettle,
          patina,
          pours,
          cupsDrunk,
          seen: nowS(),
        });
      },
    },
    { preview, el: root }
  );

  type Put = (x: number, y: number, v: number, tone?: Tone) => void;
  type Liq = (l: Liquid, tone: Tone, deep: number) => { v: number; tone: Tone };

  /** A glass vessel: rows of inner widths from the top, walls a cell each side, liquid from the bottom up. */
  function glassShape(
    x0: number,
    y0: number,
    widths: number[],
    put: Put,
    l: Liquid,
    liq: Liq
  ) {
    const n = widths.length;
    const fill = Math.round(l.level * (n - 1));
    const max = Math.max(...widths);
    widths.forEach((w, j) => {
      const left = x0 + Math.floor((max - w) / 2);
      put(left - 1, y0 + j, 0.5);
      put(left + w, y0 + j, j === 0 ? 0.5 : 0.36);
      const wet = n - 1 - j < fill;
      for (let i = 0; i < w; i++) {
        if (wet) {
          const c = liq(l, tea.tone, tea.deep);
          put(
            left + i,
            y0 + j,
            c.v * (n - 1 - j === fill - 1 ? 1.08 : 1),
            c.tone
          );
        } else put(left + i, y0 + j, i === 0 ? 0.2 : 0.09); // glass, a highlight down its side
      }
    });
    for (let i = -1; i <= max; i++) put(x0 + i, y0 + n, 0.5);
  }

  function drawKettle(put: Put, top: Put, t: number) {
    const X = Math.round(kp.x),
      B = Math.round(kp.y);
    const tilt = kp.tilt;
    // Tipped: everything rotates a little about the base's right corner.
    const rot = (x: number, y: number) => {
      const a = -tilt * 0.55;
      const ox = X + 9,
        oy = B;
      const dx = x - ox,
        dy = y - oy;
      return [
        ox + dx * Math.cos(a) - dy * Math.sin(a),
        oy + dx * Math.sin(a) + dy * Math.cos(a),
      ] as const;
    };
    const P = (x: number, y: number, v: number, tone: Tone = "fg") => {
      const [rx, ry] = rot(x, y);
      (kp.held ? top : put)(rx, ry, v, tone);
    };
    const H = 10,
      W = 9;
    const level = Math.round(kettle.water * (H - 3));
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const y = B - j,
          x = X + i;
        const wall = i === 0 || i === W - 1 || j === 0;
        const lidRow = j === H - 1;
        if (lidRow) {
          if (i > 1 && i < W - 2) P(x, y, 0.55);
          continue;
        }
        if (wall) {
          P(x, y, j === 0 ? 0.6 : 0.42);
          continue;
        }
        const wet = j <= level;
        if (wet) {
          // Bubbles by stage: tiny ones on the bottom, then strings, then big.
          const s = stageOf(kettle.temp);
          let b = 0;
          if (
            s >= 0 &&
            j === 1 &&
            hash(i, Math.floor(t * 3), 11) < 0.25 + s * 0.15
          )
            b = 0.5;
          if (
            s >= 1 &&
            hash(i, j + Math.floor(t * (4 + s * 3)), 12) < 0.1 + s * 0.08
          )
            b = 0.55;
          if (
            s >= 2 &&
            j > 2 &&
            hash(i + Math.floor(t * 5), j - Math.floor(t * 6), 13) <
              0.05 + (s - 2) * 0.1
          )
            b = 0.75;
          P(x, y, b || 0.16 + (kettle.temp / 100) * 0.08, b ? "fg" : "blue");
        } else P(x, y, 0.04);
      }
    // Handle on the left, spout on the right, the knob on the lid.
    for (let j = 2; j < H - 1; j++) P(X - 2, B - j, 0.5);
    P(X - 1, B - 2, 0.5);
    P(X - 1, B - (H - 2), 0.5);
    for (let k = 0; k < 4; k++) P(X + W + k, B - 4 - k, 0.5);
    P(X + 4, B - H, 0.6);
    P(X + 4, B - H - 1, 0.5);
    // Pouring: a thin stream from the spout down.
    if (tilt > 0.6 && kp.held) {
      const [sx, sy] = rot(X + W + 4, B - 8);
      const floor =
        TRAY -
        (tea.vessel === "mug" ? 4 + vessel.level * 8 : 3 + vessel.level * 4);
      for (let y = sy + 1; y < floor; y++)
        top(sx + (y - sy) * 0.15, y, 0.5, "blue");
    }
  }

  function drawGaiwan(put: Put, top: Put, liq: Liq, t: number) {
    const rows = [9, 9, 9, 7, 7, 5]; // inner widths, top down
    const y0 = TRAY - 8;
    const tip =
      decanting > 0 ? Math.sin(clamp(1 - decanting / 1.4, 0, 1) * Math.PI) : 0;
    const P = (x: number, y: number, v: number, tone: Tone = "fg") => {
      // Tipping toward the pitcher, about the foot.
      const a = tip * 0.9;
      const ox = VX + 2,
        oy = TRAY - 2;
      const dx = x - ox,
        dy = y - oy;
      (tip ? top : put)(
        ox + dx * Math.cos(a) - dy * Math.sin(a),
        oy + dx * Math.sin(a) + dy * Math.cos(a),
        v,
        tone
      );
    };
    const n = rows.length;
    const fill = vessel.level * (n - 0.4);
    rows.forEach((w, j) => {
      const left = VX - Math.floor(w / 2);
      P(left - 1, y0 + j, j === 0 ? 0.6 : 0.4);
      P(left + w, y0 + j, j === 0 ? 0.6 : 0.4);
      for (let i = 0; i < w; i++) {
        const wet = n - j <= fill + 0.01;
        const c = liq(vessel, tea.tone, tea.deep);
        P(
          left + i,
          y0 + j,
          wet ? c.v : i === 0 ? 0.2 : 0.09,
          wet ? c.tone : "fg"
        );
      }
    });
    // The leaves: balls that open out into leaves, sitting low, rising in water.
    const N = tea.leaf === "pearl" ? 6 : 8;
    for (let k = 0; k < N; k++) {
      const u = unfurl;
      const sz = u < 0.2 ? 1 : u < 0.55 ? 2 : 3;
      const wetLift = vessel.level > 0.2 ? Math.floor(hash(k, 2, 21) * 3) : 0;
      const w = rows[n - 1 - Math.min(n - 1, wetLift)];
      const x =
        VX -
        Math.floor(w / 2) +
        Math.floor(hash(k, 1, 20) * Math.max(1, w - sz + 1));
      const y =
        y0 +
        n -
        1 -
        wetLift -
        (still
          ? 0
          : Math.round(
              Math.sin(t * 0.8 + k) * 0.4 * (vessel.level > 0.2 ? 1 : 0)
            ));
      for (let i = 0; i < sz; i++) {
        P(
          x + i,
          y,
          0.55 + hash(k, i, 22) * 0.2 - (u > 0.55 && i === 1 ? 0.15 : 0),
          "green"
        );
        if (sz === 3 && hash(k, i, 23) < 0.5) P(x + i, y - 1, 0.45, "green");
      }
      if (tea.flower && hash(k, 3, 24) < 0.6) P(x + sz, y, 0.85, tea.flower);
    }
    // The foot and saucer, the lid on top or resting against the saucer.
    for (let i = -2; i <= 2; i++) P(VX + i, y0 + n, 0.5);
    for (let i = -6; i <= 6; i++)
      P(VX + i, y0 + n + 1, i === -6 || i === 6 ? 0.45 : 0.58);
    if (lidOn || tip) {
      for (let i = -5; i <= 5; i++) P(VX + i, y0 - 1, 0.58);
      P(VX, y0 - 2, 0.6);
    } else {
      // Off, it sits upside down on the tray beside the saucer.
      for (let i = -2; i <= 2; i++) put(VX - 10 + i, TRAY - 1, 0.55);
      for (let i = -1; i <= 1; i++) put(VX - 10 + i, TRAY - 2, 0.45);
    }
  }

  function drawMug(put: Put, top: Put, liq: Liq, t: number) {
    const y0 = TRAY - 12;
    const W = 8;
    const left = VX - 4;
    const fill = Math.round(vessel.level * 10);
    for (let j = 0; j < 11; j++) {
      put(left - 1, y0 + j, j === 0 ? 0.6 : 0.42);
      put(left + W, y0 + j, j === 0 ? 0.6 : 0.42);
      const wet = 10 - j < fill;
      for (let i = 0; i < W; i++) {
        if (!wet) {
          put(left + i, y0 + j, i === 0 ? 0.2 : 0.09);
          continue;
        }
        const c = liq(vessel, tea.tone, tea.deep);
        // Milk: pale clouds through it, settling to an even tan.
        const cloud =
          vessel.milk && hash(i + Math.floor(t * 0.5), j, 30) < 0.35;
        put(
          left + i,
          y0 + j,
          cloud ? c.v * 0.7 + 0.15 : vessel.milk ? c.v * 0.85 : c.v,
          cloud ? "fg" : c.tone
        );
      }
    }
    for (let i = -1; i <= W; i++) put(left + i, y0 + 11, 0.6);
    // The handle.
    for (let j = 2; j <= 7; j++) put(left + W + 2, y0 + j, 0.45);
    put(left + W + 1, y0 + 2, 0.45);
    put(left + W + 1, y0 + 7, 0.45);
    // The bag (with Taylors' orange tag) or the basket of leaves.
    const lift = bagUp > 0 ? bagUp : vessel.bag ? 0 : -1;
    if (lift >= 0) {
      const dy = -Math.round(lift * 12);
      if (tea.leaf === "bag") {
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 3; i++)
            top(
              VX - 1 + i,
              y0 + 6 + j + dy,
              0.5 + hash(i, j, 31) * 0.15,
              "orange"
            );
        for (let y = y0 - 1 + dy; y < y0 + 6 + dy; y++) top(VX, y, 0.3);
        if (!bagUp) for (let y = y0 - 1; y < y0 + 2; y++) top(left - 2, y, 0.3);
        top(left - 3, y0 + 2 + (bagUp ? dy : 0), 0.85, "orange");
        top(left - 2, y0 + 2 + (bagUp ? dy : 0), 0.85, "orange");
        top(left - 3, y0 + 3 + (bagUp ? dy : 0), 0.85, "orange");
        top(left - 2, y0 + 3 + (bagUp ? dy : 0), 0.85, "orange");
      } else {
        for (let j = 0; j < 7; j++)
          for (let i = 0; i < 5; i++) {
            const mesh = i === 0 || i === 4 || j === 6 || (i + j) % 2 === 0;
            const leaf = j > 2 && i > 0 && i < 4 && hash(i, j, 32) < 0.7;
            if (leaf)
              top(
                VX - 2 + i,
                y0 + j + dy,
                hash(i, j, 33) < 0.25 ? 0.85 : 0.5,
                hash(i, j, 33) < 0.25 ? "blue" : "ember"
              );
            else if (mesh) top(VX - 2 + i, y0 + j + dy, 0.35);
          }
        for (let i = -3; i <= 3; i++) top(VX + i, y0 - 1 + dy, 0.55);
      }
    }
  }

  function drawBowl(put: Put, top: Put, t: number) {
    // The chawan: a low, wide bowl, its glaze dark, the tea shown at its rim.
    const rows = [13, 13, 12, 11, 9];
    const y0 = TRAY - 6;
    rows.forEach((w, j) => {
      const left = VX - Math.floor(w / 2);
      for (let i = 0; i < w; i++) {
        const edge = i === 0 || i === w - 1;
        put(
          left + i,
          y0 + j,
          edge ? 0.6 : 0.42 + hash(i, j, 40) * 0.1,
          j < 2 && hash(i, 0, 41) < 0.6 ? "ember" : "fg"
        );
      }
    });
    for (let i = -3; i <= 3; i++) put(VX + i, y0 + rows.length, 0.5);
    // The surface, just over the rim: powder, then tea, then foam.
    const w = 11;
    const left = VX - Math.floor(w / 2);
    if (vessel.level > 0.1) {
      for (let i = 0; i < w; i++) {
        const foam = hash(i, Math.floor(t * 2), 42) < vessel.foam;
        put(
          left + i,
          y0 - 1,
          foam
            ? 0.5 + vessel.foam * 0.3
            : clamp(0.4 + vessel.strength * 0.5, 0, 0.9),
          "green"
        );
        if (foam && hash(i, 7, 43) < vessel.foam * 0.5)
          top(left + i, y0 - 2, 0.35 + vessel.foam * 0.2, "green");
      }
    } else if (vessel.powder)
      for (let i = 3; i < w - 3; i++) put(left + i, y0 - 1, 0.75, "green");
    // The whisk: bamboo, tines down, standing to the right until it's picked up.
    const X = Math.round(whisk.x),
      B = Math.round(whisk.y);
    const P = whisk.held ? top : put;
    for (let j = 0; j < 5; j++) P(X, B - 6 - j, 0.55, "gold");
    for (let j = 0; j < 5; j++)
      for (let i = -1; i <= 1; i++)
        P(X + i, B - j - 1, (i === 0 ? 0.5 : 0.4) - j * 0.03, "gold");
  }

  function drawPet(put: Put) {
    // Raw clay at first; each pour soaks in and darkens it, and it takes a shine.
    const v = 0.4 + patina * 0.45;
    const tone: Tone = patina > 0.35 ? "ember" : "orange";
    const shape = ["..##.##..", ".#######.", "#########"];
    shape.forEach((r, j) =>
      [...r].forEach((c, i) => {
        if (c !== "#") return;
        const shine = patina > 0.5 && j === 1 && i === 3;
        put(
          PET.x - 2 + i,
          PET.y - 2 + j,
          shine ? 0.8 : v - (j === 2 ? 0.1 : 0),
          shine ? "fg" : tone
        );
      })
    );
    put(PET.x, PET.y - 3, 0.9, "gold"); // its eyes, and a coin in its mouth
    put(PET.x + 3, PET.y - 3, 0.9, "gold");
  }

  const toScene = (px: number, py: number) => {
    const { i, j } = f.cellAt(px, py);
    return { x: i - baseCol, y: j - baseRow };
  };
  const tinUnder = (x: number, y: number) =>
    TEAS.findIndex(
      (_, k) =>
        x >= TINX(k) && x <= TINX(k) + 2 && y >= TINY(k) - 1 && y <= TINY(k) + 4
    );
  const onKettle = (x: number, y: number) =>
    x >= kp.x - 2 && x <= kp.x + 12 && y >= kp.y - 11 && y <= kp.y;
  const onVessel = (x: number, y: number) =>
    Math.abs(x - VX) <= 6 && y >= TRAY - 14 && y <= TRAY;
  const onBag = (x: number, y: number) =>
    tea.vessel === "mug" &&
    vessel.bag &&
    ((Math.abs(x - VX) <= 3 && y >= TRAY - 13 && y <= TRAY - 2) ||
      (x >= VX - 8 && x <= VX - 5 && y >= TRAY - 13 && y <= TRAY - 8));
  const cupUnder = (x: number, y: number) =>
    CUPX.findIndex(
      (cx) =>
        tea.vessel === "gaiwan" &&
        x >= cx - 1 &&
        x <= cx + 3 &&
        y >= TRAY - 5 &&
        y <= TRAY
    );
  const onJug = (x: number, y: number) =>
    tea.vessel === "mug" &&
    x >= VX + 10 &&
    x <= VX + 16 &&
    y >= TRAY - 6 &&
    y <= TRAY;
  const onWhisk = (x: number, y: number) =>
    tea.vessel === "bowl" &&
    Math.abs(x - whisk.x) <= 2 &&
    y >= whisk.y - 11 &&
    y <= whisk.y;
  const onPet = (x: number, y: number) =>
    x >= PET.x - 3 && x <= PET.x + 7 && y >= PET.y - 4 && y <= PET.y;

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
      const p = toScene(px, py);
      pointer = p;
      if (onKettle(p.x, p.y)) {
        held = "kettle";
        kp.held = true;
        grab = { dx: kp.x - p.x, dy: kp.y - p.y };
        return;
      }
      if (onWhisk(p.x, p.y)) {
        if (vessel.level < 0.2) {
          log("water first: then whisk", true);
          return;
        }
        held = "whisk";
        whisk.held = true;
        whisk.lastX = p.x;
        grab = { dx: whisk.x - p.x, dy: whisk.y - p.y };
      }
    },
    move(px, py) {
      const p = toScene(px, py);
      pointer = p;
      if (held === "kettle") {
        kp.x = clamp(p.x + grab.dx, -10, SW);
        kp.y = clamp(p.y + grab.dy, 4, HOME.y);
      } else if (held === "whisk") {
        whisk.x = clamp(p.x + grab.dx, VX - 5, VX + 5);
        whisk.y = clamp(p.y + grab.dy, TRAY - 4, TRAY - 1);
        // Whisking is quick strokes back and forth: each turn adds foam.
        const dx = whisk.x - whisk.lastX;
        const dir = Math.sign(dx);
        if (dir && dir !== whisk.dir && Math.abs(dx) > 0.3) {
          whisk.dir = dir;
          const was = vessel.foam;
          vessel.foam = Math.min(1, vessel.foam + 0.035);
          if (was < 1 && vessel.foam >= 1)
            log("a fine foam, no big bubbles: ready", true);
          else if (was < 0.5 && vessel.foam >= 0.5)
            log("froth coming up: keep going, quick and light");
        }
        whisk.lastX = whisk.x;
      }
      const c = f.canvas.style;
      c.cursor = held
        ? "grabbing"
        : onKettle(p.x, p.y) || onWhisk(p.x, p.y)
          ? "grab"
          : tinUnder(p.x, p.y) >= 0 ||
              onVessel(p.x, p.y) ||
              cupUnder(p.x, p.y) >= 0 ||
              onJug(p.x, p.y) ||
              onPet(p.x, p.y)
            ? "pointer"
            : "default";
    },
    up(px, py, moved) {
      const p = toScene(px, py);
      if (held === "kettle") {
        kp.held = false;
        if (!moved)
          log(
            `the kettle: ${Math.round(kettle.temp)}°C, ${stage >= 0 ? STAGES[stage][1] : "not yet simmering"}`,
            true
          );
        held = null;
        return;
      }
      if (held === "whisk") {
        whisk.held = false;
        whisk.x = VX + 11;
        whisk.y = TRAY - 1;
        held = null;
        return;
      }
      if (moved) return;
      const k = tinUnder(p.x, p.y);
      if (k >= 0) {
        if (TEAS[k].id === tea.id) log(`${tea.name}: ${tea.notes[0]}`, true);
        else setTea(TEAS[k]);
        return;
      }
      if (onBag(p.x, p.y) && liftBag()) return;
      if (onJug(p.x, p.y)) {
        if (!addMilk())
          log(vessel.milk ? "milk's in" : "tea first, then milk", true);
        return;
      }
      const c = cupUnder(p.x, p.y);
      if (c >= 0) {
        if (!sip(cups[c], `cup ${c + 1}`))
          log("empty: pour another steep", true);
        return;
      }
      if (onPet(p.x, p.y)) {
        log(
          `the tea pet: ${pours} ${pours === 1 ? "pour" : "pours"} soaked in${patina > 0.5 ? ", and it's taken a shine" : ""}`,
          true
        );
        return;
      }
      if (onVessel(p.x, p.y)) {
        if (tea.vessel === "gaiwan") {
          if (vessel.level < 0.2)
            log(
              steep >= tea.steeps!.length
                ? "spent: pick a tin for fresh leaves"
                : "pour water from the kettle first",
              true
            );
          else decant();
        } else if (tea.vessel === "mug") {
          if (vessel.level < 0.2) log("pour water from the kettle first", true);
          else if (vessel.bag) liftBag();
          else if (sip(vessel, tea.name) && vessel.level < 0.05) {
            vessel.bag = true;
            vessel.milk = false;
            vessel.since = 0;
            log(`another ${tea.name}? the kettle's on`);
          }
        } else {
          if (vessel.level < 0.2)
            log("pour water from the kettle, then whisk", true);
          else if (vessel.foam < 0.6)
            log("whisk it first: grab the whisk, quick strokes", true);
          else if (sip(vessel, "the matcha") && vessel.level < 0.05) {
            Object.assign(vessel, { foam: 0, powder: true, strength: 0 });
            log("two more scoops, sifted", true);
          }
        }
      }
    },
  });

  new ResizeObserver(() => layout()).observe(root);
  document.fonts?.ready.then(() => layout());
  onTheme(() => {
    f.readColors();
    f.paintGround();
  });
}
