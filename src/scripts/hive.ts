/**
 * The hive: a wild comb hanging from a branch over a meadow, drawn in the
 * site's cells.
 *
 * Bees rest on the comb, fly out to whichever flower has the most nectar
 * for the trip, sip, and fly home with pollen in the flower's colour, each
 * leaving a faint trail. Every trip home adds a little honey to the comb,
 * which fills from the top, the way a real one stores it above the brood.
 * A full cell is capped. A full comb leaves the bees hanging under it,
 * waiting for a harvest.
 *
 * Clicking the meadow plants a flower: the higher the click, the taller it
 * grows. Clicking the comb (or "harvest") drains the honey into the jar
 * below; a full jar is sealed and set on the shelf beside it. Adding a bee
 * makes the colony build more comb.
 *
 * Everything is kept in this browser, and honey keeps coming in while the
 * page is closed, up to what the comb can hold.
 */
import {
  Field,
  clamp,
  counts,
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
  type Named,
} from "./exhibit";

const FLOWERS: { hue: Named; name: string }[] = [
  { hue: "violet", name: "lavender" },
  { hue: "rose", name: "clover" },
  { hue: "blue", name: "borage" },
  { hue: "ember", name: "poppy" },
  { hue: "teal", name: "catmint" },
];
const START_BEES = 6;
const MAX_BEES = 48;
const MAX_FLOWERS = 16;
/** Honey a trip brings home, in comb cells. */
const TRIP = 0.2;
/** About how long a trip takes, for the honey that comes in while the page is closed. */
const TRIP_SECONDS = 11;
/** Comb cells of honey a jar holds. */
const JAR = 6;
const SPEED = 95; // px per second
const MAX_TRAIL = 0.36;

type Flower = {
  fx: number;
  stem: number;
  kind: number;
  nectar: number;
  born: number;
  dying?: number;
  /** Honey spilled in the grass (kind -1): the bees forage it back. */
  spill?: number;
};
type State = "rest" | "out" | "sip" | "back" | "store" | "beard" | "held";
type Bee = {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  state: State;
  wait: number;
  carry: Named | null;
  phase: number;
  flower?: Flower;
  /** Honey it's bringing home, in comb cells. */
  load: number;
  /** The comb cell (by rank) it's sitting on or heading for. */
  hex: number;
};
type Drip = { x: number; y: number; vy: number; amt: number };
type Saved = {
  v: 1;
  bees: number;
  honey: number;
  jar: number;
  jars: number;
  planted: number;
  flowers: { fx: number; stem: number; kind: number }[];
  /** Where the jar was left, as a fraction of the width. */
  jx?: number;
  seen: number;
};
type Hex = { x: number; y: number; rank: number };
type CombCell = { i: number; j: number; a: number; b: number; gap: number };

export function mountHive(root: HTMLElement, { preview = false } = {}) {
  const f = new Field(root);
  const log = logger(
    root.querySelector<HTMLElement>("[data-ex-log]"),
    root.querySelector<HTMLElement>("[data-ex-announce]")
  );
  const setCounts = counts(root.querySelector<HTMLElement>("[data-ex-stats]"));
  const goal = goals(
    root,
    "bees",
    [
      { on: "plant", need: 3, text: "plant three flowers in the meadow" },
      { on: "bee", need: 2, text: "add two bees" },
      { on: "perch", text: "set a bee down on a flower" },
      { on: "harvest", text: "harvest honey from the comb" },
      { on: "jar", text: "fill a jar till it seals" },
    ],
    log
  );
  const kept = store<Saved>("pvish:bees");
  const saved = kept.load();
  const fresh = !saved || saved.v !== 1;

  let beeCount = fresh ? START_BEES : clamp(saved.bees | 0, 1, MAX_BEES);
  let honey = fresh ? 3 : Math.max(0, saved.honey || 0);
  // A new hive starts with the jar nearly full: the first harvest seals one.
  let jar = fresh ? JAR * 0.8 : clamp(saved.jar || 0, 0, JAR);
  let jars = fresh ? 0 : Math.max(0, saved.jars | 0);
  let planted = fresh ? 0 : Math.max(0, saved.planted | 0);
  let flowers: Flower[] = fresh
    ? []
    : (saved.flowers ?? [])
        .slice(0, MAX_FLOWERS)
        .map((s) => ({ ...s, nectar: 1, born: -10 }));
  let now = 0;
  /** The flower being carried, drawn over everything else. */
  let heldFlower: Flower | null = null;

  // ── Layout: where the branch, comb, meadow and jar sit, in cells ──

  let branch: { i: number; j: number; v: number; leaf?: boolean }[] = [];
  let hexes: Hex[] = []; // every lattice point near the comb; rank < built means built
  let byRank: Hex[] = []; // the comb's cells in the order they're built and filled
  let comb: CombCell[] = [];
  let spacing = 6;
  let groundRow = 0;
  let combCol = 0;
  // The jar sits under the comb until it's moved: jx is where, as a fraction
  // of the width; jy how far above the grass, while it's held or falling.
  let jarHome = 0;
  let jx = fresh ? NaN : (saved.jx ?? NaN);
  let jy = 0;
  let jvy = 0;
  let jarHeld = false;
  const jarL = () =>
    clamp(
      Math.round(Number.isFinite(jx) ? jx * f.cols : jarHome),
      1,
      f.cols - 8
    );
  const jarB = () => groundRow - 1 - Math.round(jy);
  const jarT = () => jarB() - 7;
  let shelfCol = 0;
  let shelfMax = 0;
  let built = 0;
  let builtAt: number[] = [];
  let bottom = { x: 0, y: 0 }; // the comb's lowest point, px, where honey drips from

  const capacity = () =>
    Math.min(byRank.length, Math.round(byRank.length * 0.35) + beeCount * 2);

  function layout() {
    // A preview has no card or nav to keep clear of: the comb in the middle,
    // the meadow along the bottom.
    f.size(preview ? clamp(Math.floor(root.clientWidth / 90), 4, 6) : 6);
    const { cols, rows } = f;
    const base = root.getBoundingClientRect();
    const intro = preview
      ? { top: base.bottom, right: base.left }
      : introRect(root);
    const stacked = preview || f.w < 760;
    const navRows = preview ? 2 : Math.ceil(72 / f.pitch);

    groundRow = stacked
      ? Math.min(
          rows - 3,
          Math.floor((intro.top - base.top - f.oy) / f.pitch) - 2
        )
      : rows - Math.max(4, Math.round(rows * 0.09));
    const introRight = (intro.right - base.left - f.ox) / f.pitch;
    combCol = stacked
      ? Math.round(cols / 2)
      : Math.round(Math.max(cols * 0.6, introRight + cols * 0.18));
    combCol = Math.min(combCol, cols - 12);

    // The branch: thick at the right edge, thinning to a tip past the comb,
    // rising a little to the right, with a few leaves.
    const rowAt = (i: number) =>
      Math.max(navRows, Math.round(rows * 0.15)) -
      Math.round((i - combCol) * 0.05) +
      Math.round(Math.sin(i * 0.13) * 0.8);
    const branchRow = rowAt(combCol);
    const tip = stacked ? 0 : Math.max(0, combCol - Math.round(cols * 0.22));
    branch = [];
    for (let i = tip; i < cols; i++) {
      const j = rowAt(i);
      const thick = i - tip > 6;
      branch.push({ i, j, v: 0.5 + hash(i, j, 1) * 0.18 });
      if (thick) branch.push({ i, j: j + 1, v: 0.3 + hash(i, j, 2) * 0.1 });
      if (hash(i, 0, 3) < 0.05 && i > tip + 3) {
        // A twig going up and a leaf at its end.
        branch.push(
          { i: i - 1, j: j - 1, v: 0.4 },
          { i: i - 2, j: j - 2, v: 0.5, leaf: true },
          { i: i - 1, j: j - 2, v: 0.4, leaf: true }
        );
      }
    }
    for (let k = 0; k < 4; k++)
      branch.push({
        i: tip - 1 - (k % 2),
        j: rowAt(tip) - (k >> 1),
        v: 0.55,
        leaf: true,
      });

    // The comb: a hex lattice inside a hanging ellipse, built from where it
    // meets the branch downward.
    const room = groundRow - branchRow - 13;
    const combH = Math.max(
      8,
      Math.min(room, Math.round(rows * (preview ? 0.52 : 0.36)), 64)
    );
    const combR = Math.max(
      5,
      Math.min(combH * 0.44, cols * 0.36, cols - combCol - 3, combCol - 3)
    );
    // Even, so the walls between neighbours land on whole cells and stay one
    // cell thick. Small, so the outline reads as a curve and not as steps.
    spacing = 6;
    const s = spacing;
    const top = branchRow + 1;
    const cy = top + combH / 2;
    hexes = [];
    const candidates: (Hex & { key: number })[] = [];
    const reach = Math.ceil(combR / s) + 2;
    for (let r = -1; ; r++) {
      const y = top + Math.ceil(s * 0.62) + r * Math.round(s * 0.866);
      if (y > top + combH + s * 1.5) break;
      for (let c = -reach; c <= reach; c++) {
        const x = combCol + c * s + (((r % 2) + 2) % 2) * (s / 2);
        const nx = (x - combCol) / combR,
          ny = (y - cy) / (combH / 2);
        const hex = { x, y, rank: Infinity, key: 0 };
        hexes.push(hex);
        if (r >= 0 && nx * nx + ny * ny <= 0.9) {
          // Built down from the branch, the way a hanging comb grows.
          hex.key =
            Math.hypot((x - combCol) * 1.5, y - top) + hash(r, c, 7) * s * 0.9;
          candidates.push(hex);
        }
      }
    }
    candidates.sort((a, b) => a.key - b.key);
    candidates.forEach((h, k) => (h.rank = k));
    byRank = candidates;

    // Each cell near the comb: its nearest two lattice points. Where the two
    // are about as near, it's a wall between them.
    comb = [];
    const i0 = Math.floor(combCol - combR - s),
      i1 = Math.ceil(combCol + combR + s);
    const j0 = top,
      j1 = Math.ceil(top + combH + s);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        let a = -1,
          b = -1,
          da = Infinity,
          db = Infinity;
        hexes.forEach((h, k) => {
          const d = Math.hypot(i - h.x, j - h.y);
          if (d < da) {
            b = a;
            db = da;
            a = k;
            da = d;
          } else if (d < db) {
            b = k;
            db = d;
          }
        });
        if (a < 0 || da > s) continue;
        if (hexes[a].rank === Infinity && hexes[b].rank === Infinity) continue;
        comb.push({ i, j, a, b, gap: db - da });
      }

    jarHome = combCol - 3;
    shelfCol = jarHome + 10;
    shelfMax = clamp(Math.floor((cols - 2 - shelfCol) / 5), 0, 6);

    const cap = capacity();
    builtAt = byRank.map((_, k) => (k < built ? (builtAt[k] ?? -10) : -10));
    built = cap;
    honey = Math.min(honey, built);
    measureBottom();

    if (!flowers.length) seedMeadow();
    if (jarHidden()) jx = NaN;
  }

  /** Whether the jar sits under text, where it can't be seen. */
  function jarHidden() {
    const L = jarL();
    for (let c = L; c <= L + 6; c++)
      if (f.isBlocked(c, jarB()) || f.isBlocked(c, jarT())) return true;
    return false;
  }

  function measureBottom() {
    let low: Hex | null = null;
    for (let k = 0; k < built; k++) {
      const h = byRank[k];
      if (
        !low ||
        h.y > low.y + 0.1 ||
        (Math.abs(h.y - low.y) < 0.1 &&
          Math.abs(h.x - combCol) < Math.abs(low.x - combCol))
      )
        low = h;
    }
    if (low) bottom = { x: f.px(low.x), y: f.py(low.y + spacing * 0.5) };
  }

  /**
   * Where honey leaves the comb: the lowest cell over the jar's mouth, so a
   * jar anywhere under the comb catches it; past the comb's edge it falls
   * from the bottom and misses.
   */
  function dripFrom() {
    const mid = jarL() + 3;
    let low: Hex | null = null;
    for (let k = 0; k < built; k++) {
      const h = byRank[k];
      if (Math.abs(h.x - mid) <= 2 && (!low || h.y > low.y)) low = h;
    }
    return low ? { x: f.px(low.x), y: f.py(low.y + spacing * 0.5) } : bottom;
  }

  /** Whether a column is clear of the jar, the shelf and the text. */
  function plantable(col: number) {
    if (col < 1 || col > f.cols - 2) return false;
    if (col >= jarL() - 2 && col <= jarL() + 8) return false;
    if (
      jars > 0 &&
      col >= shelfCol - 1 &&
      col <= shelfCol + Math.min(jars, shelfMax) * 5
    )
      return false;
    return !f.isBlocked(col, groundRow - 3) && !f.isBlocked(col, groundRow);
  }

  function seedMeadow() {
    const want = clamp(Math.round(f.cols / 12), 4, 10);
    for (let k = 0; k < 80 && flowers.length < want; k++) {
      const col = Math.round((0.04 + hash(k, 1, 3) * 0.92) * f.cols);
      if (
        !plantable(col) ||
        flowers.some((fl) => Math.abs(Math.round(fl.fx * f.cols) - col) < 5)
      )
        continue;
      flowers.push({
        fx: col / f.cols,
        stem: 3 + Math.floor(hash(k, 2, 3) * 9),
        kind: flowers.length % FLOWERS.length,
        nectar: 1,
        born: -10,
      });
    }
  }

  const flowerCol = (fl: Flower) => Math.round(fl.fx * f.cols);
  const flowerTop = (fl: Flower) => groundRow - fl.stem;
  const bloomed = (fl: Flower) => !fl.dying && now - fl.born > 1.6;
  const nameOf = (fl: Flower) =>
    fl.kind < 0 ? "spilled honey" : FLOWERS[fl.kind].name;
  const real = (fl: Flower) => fl.kind >= 0 && !fl.dying;

  // ── Bees ──

  const bees: Bee[] = [];
  let nextId = 1;
  function hexPx(rank: number) {
    const h = byRank[clamp(rank, 0, Math.max(0, built - 1))];
    return h ? { x: f.px(h.x), y: f.py(h.y) } : { x: f.w / 2, y: f.h / 3 };
  }
  function addBee(emerge: boolean) {
    const hex = Math.floor(Math.random() * Math.max(1, built));
    const at = hexPx(hex);
    bees.push({
      id: nextId++,
      x: at.x,
      y: at.y,
      vx: 0,
      vy: 0,
      load: 0,
      state: "rest",
      wait: emerge ? 0.4 : Math.random() * 4,
      carry: null,
      phase: Math.random() * Math.PI * 2,
      hex,
    });
  }

  function chooseFlower(b: Bee) {
    const open = flowers.filter(bloomed);
    if (!open.length) return undefined;
    const weights = open.map((fl) => {
      const d = Math.hypot(
        f.px(flowerCol(fl)) - b.x,
        f.py(flowerTop(fl)) - b.y
      );
      // Spilled honey beats any flower.
      return (fl.kind < 0 ? 12 : 0.15 + fl.nectar) / (1 + d / 320);
    });
    let r = Math.random() * weights.reduce((a, w) => a + w, 0);
    for (let k = 0; k < open.length; k++)
      if ((r -= weights[k]) <= 0) return open[k];
    return open[open.length - 1];
  }

  /** Steer toward a point with a little lateral wobble; true on arrival. */
  function fly(b: Bee, tx: number, ty: number, dt: number, t: number) {
    const dx = tx - b.x,
      dy = ty - b.y;
    const d = Math.hypot(dx, dy) || 1;
    const sp = SPEED * Math.min(1, 0.3 + d / 70);
    const wob = Math.sin(t * 2.3 + b.phase) * 0.7 * Math.min(1, d / 90);
    const ux = dx / d,
      uy = dy / d;
    const k = Math.min(1, dt * 3.5);
    b.vx += ((ux - uy * wob) * sp - b.vx) * k;
    b.vy += ((uy + ux * wob) * sp - b.vy) * k;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    return d < 5;
  }

  const full = () => honey >= built - 0.001;
  let warnedFull = false;

  function stepBee(b: Bee, dt: number, t: number) {
    switch (b.state) {
      case "rest": {
        // Crawling about its cell.
        const at = hexPx(b.hex);
        b.x +=
          (at.x + Math.sin(t * 1.3 + b.phase) * 4 - b.x) * Math.min(1, dt * 2);
        b.y +=
          (at.y + Math.cos(t * 1.1 + b.phase) * 3 - b.y) * Math.min(1, dt * 2);
        b.vx = b.vy = 0;
        b.wait -= dt;
        if (b.wait > 0 || draining) return;
        if (full()) {
          b.state = "beard";
          return;
        }
        const fl = chooseFlower(b);
        if (!fl) {
          b.wait = 2 + Math.random() * 3;
          return;
        }
        b.flower = fl;
        b.state = "out";
        log(`bee ${String(b.id).padStart(2, "0")} → ${nameOf(fl)}`);
        return;
      }
      case "out": {
        const fl = b.flower;
        if (!fl || !flowers.includes(fl) || fl.dying) {
          b.state = "back";
          return;
        }
        if (fly(b, f.px(flowerCol(fl)), f.py(flowerTop(fl) - 1), dt, t)) {
          b.state = "sip";
          b.wait = 1.2 + Math.random() * 1.6;
        }
        return;
      }
      case "sip": {
        const fl = b.flower;
        if (!fl || !flowers.includes(fl)) {
          b.state = "back";
          return;
        }
        b.x = f.px(flowerCol(fl)) + Math.sin(t * 7 + b.phase) * 2.5;
        b.y = f.py(flowerTop(fl) - 1) + Math.cos(t * 5 + b.phase) * 1.5;
        b.wait -= dt;
        if (b.wait <= 0) {
          if (fl.kind < 0) {
            b.load = Math.min(fl.spill ?? 0, TRIP * 2);
            fl.spill = (fl.spill ?? 0) - b.load;
            if (fl.spill <= 0.01) fl.dying = now;
            b.carry = b.load > 0 ? "gold" : null;
          } else {
            const got = Math.min(fl.nectar, 0.3);
            fl.nectar -= got;
            b.carry = got > 0.05 ? FLOWERS[fl.kind].hue : null;
            b.load = b.carry ? TRIP : 0;
          }
          b.flower = undefined;
          // Home to the cell being filled, or near it.
          b.hex = clamp(
            Math.floor(honey) + Math.floor((Math.random() - 0.5) * 6),
            0,
            built - 1
          );
          b.state = "back";
        }
        return;
      }
      case "back": {
        const at = hexPx(b.hex);
        if (fly(b, at.x, at.y, dt, t)) {
          b.state = "store";
          b.wait = 0.6 + Math.random() * 0.5;
        }
        return;
      }
      case "store": {
        b.wait -= dt;
        if (b.wait > 0) return;
        if (b.carry) {
          if (full()) {
            b.state = "beard";
            return;
          }
          const before = Math.floor(honey);
          honey = Math.min(built, honey + b.load);
          if (Math.floor(honey) > before)
            log(`cell ${before + 1} capped`, before + 1 === built);
          log(
            `bee ${String(b.id).padStart(2, "0")} ← ${b.carry === "gold" ? "honey, reclaimed" : `${b.carry} pollen`}`
          );
          b.carry = null;
          b.load = 0;
        }
        b.state = "rest";
        b.wait = 1 + Math.random() * 3;
        if (full() && !warnedFull) {
          warnedFull = true;
          log("comb full: the bees hang under it. harvest?", true);
        }
        return;
      }
      case "held":
        b.vx = b.vy = 0;
        return;
      case "beard": {
        // Hanging in a loose cluster under the comb until there's room.
        const tx = bottom.x + Math.sin(b.phase * 3.1) * spacing * f.pitch * 0.9;
        const ty = bottom.y + f.pitch * (1.5 + ((b.phase * 7) % 3));
        if (fly(b, tx + Math.sin(t * 3 + b.phase) * 3, ty, dt, t))
          b.vx = b.vy = 0;
        if (!full()) {
          b.state = b.carry ? "back" : "rest";
          b.wait = Math.random() * 2;
        }
        return;
      }
    }
  }

  // ── Harvest ──

  let draining = false;
  let drainRate = 0;
  let drained = 0;
  let dripAcc = 0;
  let dripTimer = 0;
  const drips: Drip[] = [];

  // A full jar's moment: the lid seals with a flash, the jar wobbles and
  // hops, then pops in a burst of sparks (and a small sealed jar lands on the
  // shelf), and a new, empty one builds itself in its place, row by row, lid
  // last. Seconds from the start of each step:
  const SEAL = { wobble: 0.45, pop: 0.9, spawn: 1.15, lid: 1.75, done: 2.1 };
  let sealing: { t: number; popped: boolean } | null = null;
  let shelfFlash = 0;
  const sparks: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    max: number;
    tone: Named | "fg";
  }[] = [];

  function pop() {
    const cx = jarL() + 3,
      cy = jarB() - 4;
    for (let k = 0; k < 34; k++) {
      const a = Math.random() * Math.PI * 2;
      const v = 7 + Math.random() * 16;
      const life = 0.55 + Math.random() * 0.6;
      sparks.push({
        x: cx + Math.cos(a) * 1.5,
        y: cy + Math.sin(a) * 2,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 6,
        life,
        max: life,
        tone: Math.random() < 0.7 ? "gold" : "fg",
      });
    }
  }

  function harvest() {
    if (draining) return;
    if (honey < 0.5) {
      log("not enough honey yet", true);
      return;
    }
    draining = true;
    drained = 0;
    warnedSpill = false;
    drainRate = Math.max(1.5, honey / 2.6);
    warnedFull = false;
    log(`harvesting ${honey.toFixed(1)} cells of honey`, true);
  }

  function stepHoney(dt: number) {
    if (draining) {
      const amt = Math.min(honey, drainRate * dt);
      honey -= amt;
      drained += amt;
      dripAcc += amt;
      dripTimer -= dt;
      if (dripAcc > 0 && (dripTimer <= 0 || honey <= 0.0001)) {
        const from = dripFrom();
        drips.push({
          x: from.x + (Math.random() - 0.5) * f.pitch * 0.6,
          y: from.y,
          vy: 30,
          amt: dripAcc,
        });
        dripAcc = 0;
        dripTimer = 0.035;
      }
      if (honey <= 0.0001) {
        honey = 0;
        draining = false;
      }
    }
    const L = jarL();
    const mouthL = f.px(L + 1) - f.pitch * 0.6,
      mouthR = f.px(L + 5) + f.pitch * 0.6;
    const lid = f.py(jarT() + 1),
      floor = f.py(jarB());
    for (let k = drips.length - 1; k >= 0; k--) {
      const d = drips[k];
      d.vy += 700 * dt;
      d.y += d.vy * dt;
      const into =
        d.x >= mouthL && d.x <= mouthR && d.y >= lid && d.y <= floor + f.pitch;
      if (!into && d.y >= f.py(groundRow)) {
        // Missed the jar: into the grass, where the bees will find it.
        spill(f.cellAt(d.x, d.y).i, d.amt);
        drips.splice(k, 1);
        continue;
      }
      if (into) {
        jar += d.amt;
        drips.splice(k, 1);
        if (!draining && !drips.length) {
          log(`harvest done: ${drained.toFixed(1)} cells into the jar`, true);
          goal.hit("harvest");
        }
      }
    }
    // One jar at a time: a big harvest fills them in turn, the overflow
    // going on into the next.
    if (!sealing && jar >= JAR) sealing = { t: 0, popped: false };
    if (sealing) {
      sealing.t += dt;
      if (!sealing.popped && sealing.t >= SEAL.pop) {
        sealing.popped = true;
        jar -= JAR;
        jars++;
        shelfFlash = 1;
        pop();
        log(`jar ${jars} sealed`, true);
        goal.hit("jar");
      }
      if (sealing.t >= SEAL.done) sealing = null;
    }
    shelfFlash = Math.max(0, shelfFlash - dt * 0.8);
    for (let k = sparks.length - 1; k >= 0; k--) {
      const p = sparks[k];
      p.vy += 34 * dt;
      p.vx *= Math.exp(-dt * 1.5);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) sparks.splice(k, 1);
    }

    // A jar let go falls back to the grass.
    if (!jarHeld && jy > 0) {
      jvy += 90 * dt;
      jy = Math.max(0, jy - jvy * dt);
      if (jy === 0) jvy = 0;
    }
  }

  let warnedSpill = false;
  function spill(col: number, amt: number) {
    const near = flowers.find(
      (fl) => fl.kind < 0 && !fl.dying && Math.abs(flowerCol(fl) - col) <= 3
    );
    if (near) near.spill = (near.spill ?? 0) + amt;
    else
      flowers.push({
        fx: col / f.cols,
        stem: 1,
        kind: -1,
        nectar: 1,
        born: now - 2,
        spill: amt,
      });
    if (!warnedSpill) {
      warnedSpill = true;
      log("honey in the grass! the bees will carry it back", true);
    }
  }

  // ── Trails ──

  let trail = new Float32Array(0);
  const sizeTrail = () => (trail = new Float32Array(f.cols * f.rows));

  // ── The loop ──

  layout();
  // And the comb two-thirds full, so there's honey to harvest straight away.
  if (fresh) honey = Math.round(built * 0.67);
  sizeTrail();
  for (let k = 0; k < beeCount; k++) addBee(false);

  function catchUp(sec: number) {
    const before = honey;
    honey = Math.min(built, honey + (beeCount * TRIP * sec) / TRIP_SECONDS);
    flowers.forEach((fl) => (fl.nectar = 1));
    const gained = honey - before;
    if (sec > 45) {
      if (full() && gained > 0)
        log(`away ${fmtAway(sec)}: the comb filled up`, true);
      else if (gained > 0.05)
        log(`away ${fmtAway(sec)}: +${gained.toFixed(1)} cells of honey`, true);
    }
  }

  if (fresh) log(`a small colony moves in: ${beeCount} bees`, true);
  else catchUp((Date.now() - (saved.seen || Date.now())) / 1000);

  let countsTimer = 0;
  run({
    preview,
    el: root,
    step(dt, t) {
      now = t;
      for (const fl of flowers) fl.nectar = Math.min(1, fl.nectar + dt * 0.035);
      flowers = flowers.filter((fl) => !fl.dying || t - fl.dying < 1.5);
      for (const b of bees) stepBee(b, dt, t);
      stepHoney(dt);

      const decay = Math.exp(-dt * 1.3);
      for (let k = 0; k < trail.length; k++)
        if (trail[k] > 0.004) trail[k] *= decay;
      for (const b of bees) {
        if (b.state !== "out" && b.state !== "back") continue;
        const { i, j } = f.cellAt(b.x, b.y);
        if (i >= 0 && j >= 0 && i < f.cols && j < f.rows)
          trail[j * f.cols + i] = Math.min(1, trail[j * f.cols + i] + dt * 2.5);
      }

      countsTimer -= dt;
      if (countsTimer <= 0) {
        countsTimer = 0.25;
        setCounts([
          [beeCount, beeCount === 1 ? "bee" : "bees"],
          [flowers.filter(real).length, "flowers"],
          [`${Math.round((honey / Math.max(1, built)) * 100)}%`, "honey"],
          [jars, jars === 1 ? "jar" : "jars"],
        ]);
      }
    },

    render(t) {
      const put = f.put.bind(f);

      // The branch.
      for (const c of branch) put(c.i, c.j, c.v, c.leaf ? "green" : "fg");

      // The meadow's grass.
      for (let i = 0; i < f.cols; i++) {
        const h = hash(i, groundRow, 4);
        put(i, groundRow, 0.16 + h * 0.12, "green");
        if (h < 0.35) put(i, groundRow - 1, 0.2, "green");
        if (h < 0.07) put(i, groundRow - 2, 0.18, "green");
      }

      // The comb: wax walls, honey settling in each cell from the bottom up,
      // capped cells with a texture of their own.
      for (const c of comb) {
        const A = hexes[c.a],
          B = hexes[c.b];
        const aBuilt = A.rank < built,
          bBuilt = B.rank < built;
        if (!aBuilt && !bBuilt) continue;
        if (c.gap < 1) {
          const ramp = Math.max(
            aBuilt ? rampOf(A.rank, t) : 0,
            bBuilt ? rampOf(B.rank, t) : 0
          );
          put(c.i, c.j, (0.3 + hash(c.i, c.j, 5) * 0.08) * ramp);
          continue;
        }
        if (!aBuilt) continue;
        const ramp = rampOf(A.rank, t);
        const fill = clamp(honey - A.rank, 0, 1) * ramp;
        const level = A.y + spacing * 0.42 - fill * spacing * 0.84;
        if (fill > 0 && c.j + 0.5 > level) {
          if (fill >= 1) put(c.i, c.j, (c.i + c.j) % 2 ? 0.68 : 0.82, "gold");
          else
            put(
              c.i,
              c.j,
              c.j + 0.5 - level < 1
                ? 0.85 + 0.15 * Math.sin(t * 2 + A.rank)
                : 0.75,
              "gold"
            );
        } else put(c.i, c.j, 0.05 * ramp);
      }

      // Trails, then flowers, then the jar and shelf, then the bees on top.
      for (let k = 0; k < trail.length; k++)
        if (trail[k] > 0.02)
          put(
            k % f.cols,
            (k / f.cols) | 0,
            Math.min(MAX_TRAIL, trail[k] * 0.5)
          );

      for (const fl of flowers) {
        const col = flowerCol(fl);
        const top = flowerTop(fl);
        if (fl.kind < 0) {
          // A puddle of honey on the grass, the size of what's left.
          const amt = fl.spill ?? 0;
          const fade = fl.dying ? Math.max(0, 1 - (t - fl.dying) / 1.5) : 1;
          const w = clamp(Math.ceil(amt * 1.5), 1, 5);
          for (let dx = -w; dx <= w; dx++) {
            put(
              col + dx,
              groundRow,
              (0.9 - Math.abs(dx) * 0.08) * fade,
              "gold"
            );
            if (amt > 1.2 && Math.abs(dx) < w - 1)
              put(
                col + dx,
                groundRow - 1,
                (0.75 + 0.1 * Math.sin(t * 2 + dx)) * fade,
                "gold"
              );
          }
          continue;
        }
        const layer = fl === heldFlower ? 1 : 0;
        const age = t - fl.born;
        const fade = fl.dying ? Math.max(0, 1 - (t - fl.dying) / 1.5) : 1;
        const grown = Math.ceil(fl.stem * clamp(age / 1.4, 0, 1));
        for (let r = 1; r <= grown; r++)
          put(col, groundRow - r + 1, 0.42 * fade, "green", layer);
        if (fl.stem > 3 && grown >= fl.stem)
          put(
            col + (fl.kind % 2 ? 1 : -1),
            groundRow - Math.floor(fl.stem / 2),
            0.5 * fade,
            "green",
            layer
          );
        const open = clamp((age - 1.4) / 0.6, 0, 1) * fade;
        if (open <= 0) continue;
        const hue = FLOWERS[fl.kind].hue;
        const petal = (0.4 + 0.5 * fl.nectar) * open;
        put(col, top, 0.95 * open, "gold", layer);
        put(col - 1, top, petal, hue, layer);
        put(col + 1, top, petal, hue, layer);
        put(col, top - 1, petal, hue, layer);
        if (fl.stem > 5) {
          put(col - 1, top - 1, petal * 0.55, hue, layer);
          put(col + 1, top - 1, petal * 0.55, hue, layer);
        }
      }

      drawJar(t);

      for (const d of drips) {
        const { i, j } = f.cellAt(d.x, d.y);
        put(i, j, 0.95, "gold");
        put(i, j - 1, 0.45, "gold");
      }

      for (const b of bees) {
        // A bee: its head, an amber abdomen behind it, wings that flicker
        // over its back while it flies, and pollen under it on the way home.
        const held = b.state === "held";
        // Held, it buzzes in your fingers.
        const { i, j } = f.cellAt(
          b.x + (held ? Math.sin(t * 47) * 2 : 0),
          b.y + (held ? Math.cos(t * 39) * 2 : 0)
        );
        const flying =
          held ||
          b.state === "out" ||
          b.state === "back" ||
          b.state === "beard";
        const L = held ? 1 : 0;
        const back = flying
          ? b.vx >= 0
            ? -1
            : 1
          : Math.sin(b.phase) > 0
            ? -1
            : 1;
        put(i, j, 1, "fg", L);
        put(i + back, j, 0.95, "gold", L);
        if (flying && Math.sin(t * (held ? 70 : 38) + b.phase) > 0)
          put(i + back, j - 1, 0.4, "fg", L);
        if (b.carry) put(i + back, j + 1, 0.95, b.carry, L);
      }

      f.render();
    },

    catchUp,

    save() {
      // Spilled honey counts as carried home: the bees would have, by the next visit.
      const spilled = flowers.reduce(
        (a, fl) => a + (fl.kind < 0 && !fl.dying ? (fl.spill ?? 0) : 0),
        0
      );
      // Mid-seal, the full jar is as good as on the shelf.
      const sealed = sealing && !sealing.popped ? 1 : 0;
      kept.save({
        v: 1,
        bees: beeCount,
        honey: Math.min(built, honey + spilled),
        jar: Math.min(
          JAR,
          jar -
            sealed * JAR +
            drips.reduce((a, d) => a + d.amt, 0) +
            (draining ? honey : 0)
        ),
        jars: jars + sealed,
        planted,
        flowers: flowers
          .filter(real)
          .map(({ fx, stem, kind }) => ({ fx, stem, kind })),
        jx: Number.isFinite(jx) ? jx : undefined,
        seen: Date.now(),
      });
    },
  });

  function rampOf(rank: number, t: number) {
    return clamp((t - (builtAt[rank] ?? -10)) / 1.6, 0, 1);
  }

  function drawJar(t: number) {
    const layer = jarHeld ? 1 : 0;
    const put = (i: number, j: number, v: number, tone: Named | "fg" = "fg") =>
      f.put(i, j, v, tone, layer);
    const st = sealing?.t ?? Infinity;
    const L0 = jarL(),
      B0 = jarB();

    // The pop: sparks, and a ring going out from where the jar was.
    for (const p of sparks)
      f.put(
        Math.round(p.x),
        Math.round(p.y),
        0.95 * (p.life / p.max),
        p.tone,
        1
      );
    if (st >= SEAL.pop && st < SEAL.pop + 0.4) {
      const k = (st - SEAL.pop) / 0.4;
      const r = 1.5 + k * 8;
      const cx = L0 + 3,
        cy = B0 - 4;
      for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++)
        for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++)
          if (Math.abs(Math.hypot(x - cx, (y - cy) * 1.2) - r) < 0.6)
            f.put(x, y, 0.8 * (1 - k), "gold", 1);
    }

    drawShelf();
    // Between the pop and the new jar, nothing.
    if (st >= SEAL.pop && st < SEAL.spawn) return;

    const full = st < SEAL.pop;
    // The wobble: a jiggle side to side, then a hop.
    let dx = 0,
      dy = 0;
    if (full && st >= SEAL.wobble) {
      const w = (st - SEAL.wobble) / (SEAL.pop - SEAL.wobble);
      if (w < 0.6) dx = Math.sin(st * 45) > 0 ? 1 : -1;
      else dy = -Math.round(Math.sin(((w - 0.6) / 0.4) * Math.PI) * 2);
    }
    const L = L0 + dx,
      bottomRow = B0 + dy,
      jarTop = bottomRow - 7;
    // The new jar builds up from the bottom; its lid drops on last, with a bounce.
    const reveal =
      st >= SEAL.spawn && st < SEAL.done
        ? ((st - SEAL.spawn) / (SEAL.lid - SEAL.spawn)) * 8
        : Infinity;
    const shown = (y: number) => bottomRow - y < reveal;

    let lidY: number | null = jarTop - (draining || drips.length ? 2 : 0);
    let lidV = 0.7;
    let lidTone: Named | "fg" = "fg";
    if (full) {
      // Sealing: the lid comes down from wherever it was, flashing gold.
      lidY = jarTop - Math.round(2 * (1 - clamp(st / SEAL.wobble, 0, 1)));
      lidTone = "gold";
      lidV = 1;
    } else if (st < SEAL.done) {
      if (st < SEAL.lid) lidY = null;
      else {
        const k = (st - SEAL.lid) / (SEAL.done - SEAL.lid);
        lidY =
          jarTop -
          Math.round(Math.abs(Math.cos(k * Math.PI * 1.5)) * (1 - k) * 4);
      }
    }
    if (lidY !== null)
      for (let x = 1; x <= 5; x++) put(L + x, lidY, lidV, lidTone);

    // Neck, shoulders, body.
    const glass = (i: number, y: number, v: number) => shown(y) && put(i, y, v);
    glass(L + 1, jarTop + 1, 0.45);
    glass(L + 5, jarTop + 1, 0.45);
    for (let y = jarTop + 2; y <= bottomRow; y++) {
      glass(L, y, 0.45);
      glass(L + 6, y, 0.45);
    }
    for (let x = 1; x <= 5; x++) glass(L + x, bottomRow, 0.45);
    glass(L, jarTop + 1, 0.3);
    glass(L + 6, jarTop + 1, 0.3);

    // Honey from the bottom up, inside rows jarTop+2 .. bottomRow-1. A full
    // jar, sealing, shines: a band of light runs up through it.
    const inner = bottomRow - 1 - (jarTop + 2) + 1;
    const level = full ? inner : (Math.min(jar, JAR) / JAR) * inner;
    const band = (st * 14) % (inner + 3);
    for (let r = 0; r < inner; r++) {
      const fillRow = clamp(level - r, 0, 1);
      if (fillRow <= 0) break;
      const y = bottomRow - 1 - r;
      if (!shown(y)) break;
      for (let x = 1; x <= 5; x++)
        put(
          L + x,
          y,
          full
            ? Math.abs(r - band) < 1
              ? 1
              : 0.78
            : (0.5 + 0.35 * fillRow) *
                (r + 1 > level ? 0.8 + 0.2 * Math.sin(t * 2 + x) : 1),
          "gold"
        );
    }
    if (shown(jarTop + 3)) put(L + 1, jarTop + 3, 0.22); // the glass's glint

    // Twinkles round a jar about to go.
    if (full && st >= SEAL.wobble * 0.5) {
      const at = [
        [L - 2, jarTop - 1],
        [L + 8, jarTop + 1],
        [L - 1, bottomRow - 2],
        [L + 7, bottomRow - 5],
      ];
      at.forEach(([x, y], k) => {
        if (Math.sin(st * 30 + k * 1.7) > 0.2) f.put(x, y, 0.9, "gold", 1);
      });
    }
  }

  /** Sealed jars on the shelf, the newest glinting as it lands. */
  function drawShelf() {
    const n = Math.min(jars, shelfMax);
    for (let k = 0; k < n; k++) {
      const x0 = shelfCol + k * 5;
      const fresh = k === n - 1 ? shelfFlash : 0;
      for (let x = 0; x < 3; x++) {
        f.put(
          x0 + x,
          groundRow - 4,
          0.6 + 0.4 * fresh,
          fresh > 0.3 ? "gold" : "fg"
        );
        for (let y = groundRow - 3; y <= groundRow - 1; y++)
          f.put(x0 + x, y, 0.6 + 0.35 * fresh, "gold");
      }
      if (fresh > 0.05 && Math.sin(fresh * 30) > 0)
        f.put(x0 + 3, groundRow - 5, fresh, "gold");
    }
  }

  // ── Input ──

  function onComb(i: number, j: number) {
    for (let k = 0; k < built; k++) {
      const h = byRank[k];
      if (Math.hypot(i - h.x, j - h.y) < spacing * 0.62) return true;
    }
    return false;
  }
  function onJar(i: number, j: number) {
    return (
      i >= jarL() - 1 && i <= jarL() + 7 && j >= jarT() - 3 && j <= jarB() + 1
    );
  }

  function plant(i: number, j: number) {
    let col = i;
    if (!plantable(col)) return;
    // Room for its petals: nudge off a neighbour.
    if (flowers.some((fl) => real(fl) && Math.abs(flowerCol(fl) - col) < 2)) {
      const free = [col + 2, col - 2, col + 3, col - 3].find(
        (c) =>
          plantable(c) &&
          !flowers.some((fl) => real(fl) && Math.abs(flowerCol(fl) - c) < 2)
      );
      if (free === undefined) return;
      col = free;
    }
    const stem =
      j >= groundRow - 2
        ? 2 + Math.floor(Math.random() * 3)
        : clamp(groundRow - j, 2, 16);
    const kind = planted++ % FLOWERS.length;
    const alive = flowers.filter(real);
    if (alive.length >= MAX_FLOWERS) alive[0].dying = now;
    flowers.push({ fx: col / f.cols, stem, kind, nectar: 0.7, born: now });
    log(`planted ${FLOWERS[kind].name}`, true);
    goal.hit("plant");
  }

  // Things to pick up: a bee (the nearest, if close), the jar, a flower by
  // its bloom or stem. A press that doesn't move is a click: on the comb or
  // the jar it harvests, anywhere else it plants.
  type Target =
    | { kind: "bee"; bee: Bee }
    | { kind: "jar"; dx: number; dy: number }
    | { kind: "flower"; fl: Flower; fx: number; stem: number };
  let target: Target | null = null;
  let holding = false;
  let start = { x: 0, y: 0 };
  let touch = false;

  function pick(x: number, y: number): Target | null {
    const reach = (touch ? 18 : 11) + f.pitch;
    let best: Bee | null = null,
      bd = reach;
    for (const b of bees) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    if (best) return { kind: "bee", bee: best };
    const { i, j } = f.cellAt(x, y);
    if (!sealing && onJar(i, j))
      return { kind: "jar", dx: jarL() - i, dy: jarB() - j };
    const fl = flowers.find(
      (fl) =>
        real(fl) &&
        Math.abs(flowerCol(fl) - i) <= 1 &&
        j >= flowerTop(fl) - 2 &&
        j <= groundRow
    );
    if (fl) return { kind: "flower", fl, fx: fl.fx, stem: fl.stem };
    return null;
  }

  function hover(x: number, y: number) {
    const { i, j } = f.cellAt(x, y);
    f.canvas.style.cursor = holding
      ? "grabbing"
      : pick(x, y)
        ? "grab"
        : onComb(i, j)
          ? "pointer"
          : "crosshair";
  }

  drag(f, {
    off: preview,
    down(x, y, e) {
      touch = e.pointerType !== "mouse";
      start = { x, y };
      target = pick(x, y);
      holding = false;
    },
    move(x, y, pressed) {
      if (
        pressed &&
        target &&
        !holding &&
        Math.hypot(x - start.x, y - start.y) > 5
      ) {
        holding = true;
        if (target.kind === "bee") {
          target.bee.state = "held";
          target.bee.flower = undefined;
        }
        if (target.kind === "jar") jarHeld = true;
        if (target.kind === "flower") heldFlower = target.fl;
      }
      if (holding && target) {
        const { i, j } = f.cellAt(x, y);
        if (target.kind === "bee") {
          target.bee.x = x;
          target.bee.y = y;
        } else if (target.kind === "jar") {
          jx = clamp(i + target.dx, 1, f.cols - 8) / f.cols;
          jy = Math.max(0, groundRow - 1 - (j + target.dy));
          jvy = 0;
        } else {
          // Along the meadow to move it; up and down to grow or cut it back.
          target.fl.fx = clamp(i, 1, f.cols - 2) / f.cols;
          target.fl.stem = clamp(groundRow - j, 2, 16);
        }
      }
      hover(x, y);
    },
    up(x, y, moved) {
      const { i, j } = f.cellAt(x, y);
      if (holding && target) {
        if (target.kind === "bee") {
          const b = target.bee;
          const near = flowers
            .filter(bloomed)
            .map((fl) => ({
              fl,
              d: Math.hypot(
                f.px(flowerCol(fl)) - x,
                f.py(flowerTop(fl) - 1) - y
              ),
            }))
            .sort((a, c) => a.d - c.d)[0];
          const name = `bee ${String(b.id).padStart(2, "0")}`;
          if (near && near.d < f.pitch * 4) {
            b.flower = near.fl;
            b.state = "sip";
            b.wait = 1.2 + Math.random();
            log(`${name}, set down on the ${nameOf(near.fl)}`, true);
            goal.hit("perch");
          } else {
            b.state = "back";
            b.hex = Math.floor(Math.random() * Math.max(1, built));
            log(`${name} buzzes off home`, true);
          }
        } else if (target.kind === "jar") {
          jarHeld = false;
          // Let go over the text, it goes back under the comb instead.
          if (jarHidden()) {
            jx = NaN;
            jy = 0;
            log("the jar goes back under the comb", true);
          }
        } else {
          const fl = target.fl;
          const col = flowerCol(fl);
          const crowded = flowers.some(
            (o) => o !== fl && real(o) && Math.abs(flowerCol(o) - col) < 2
          );
          if (!plantable(col) || crowded) {
            fl.fx = target.fx;
            fl.stem = target.stem;
            log("no room there", true);
          } else log(`moved the ${nameOf(fl)}`, true);
          heldFlower = null;
        }
      } else if (!moved) {
        if (onComb(i, j) || onJar(i, j)) harvest();
        else plant(i, j);
      }
      target = null;
      holding = false;
      hover(x, y);
    },
  });

  root.addEventListener("click", (e) => {
    const action = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-action]"
    )?.dataset.action;
    if (action === "harvest") harvest();
    if (action === "bee") {
      if (beeCount >= MAX_BEES) {
        log("the colony's as big as this comb can hold", true);
        return;
      }
      beeCount++;
      addBee(true);
      goal.hit("bee");
      const cap = capacity();
      for (let k = built; k < cap; k++) builtAt[k] = now + (k - built) * 0.35;
      const grew = cap > built;
      built = cap;
      warnedFull = false;
      measureBottom();
      log(
        grew
          ? `bee ${String(nextId - 1).padStart(2, "0")} joins; the comb grows to ${built} cells`
          : `bee ${String(nextId - 1).padStart(2, "0")} joins`,
        true
      );
    }
  });

  onMode(() => layout());
  new ResizeObserver(() => {
    layout();
    sizeTrail();
  }).observe(root);
  document.fonts?.ready.then(() => f.measureAvoid());
  onTheme(() => {
    f.readColors();
    f.paintGround();
  });
}
