/**
 * The bonsai: a tree grown from its own seed, in a clay pot on a stand,
 * drawn in the site's cells.
 *
 * Its shape is a trunk in an S, a few branches and the pads of foliage at
 * their ends, the way an informal upright is styled. The tree doesn't keep
 * to that shape by itself: it keeps putting out leaves, more of them past
 * the pads' edges than inside, and now and then a sucker low on the trunk.
 * Dragging across the leaves clips them. Watering keeps it growing; let the
 * soil dry and leaves yellow and drop; water too much and it drains out the
 * bottom. A quarter minute in it blooms, then every minute, more the better it's kept, in
 * colours that change from bloom to bloom, and the petals drift down.
 *
 * Clipped back too far, a pad regrows from its branch's tip, so no tree is
 * ever lost; but a bare tree has nothing to bloom on.
 *
 * Each visitor's tree is their own, kept in this browser, and goes on
 * growing (and drying) while the page is closed.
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
  rng,
  run,
  store,
} from "./exhibit";

/** Half the width the tree may take, and how far above and below the soil it reaches, in cells. */
const SPAN = 42;
const TOP = 58;
const BOTTOM = 10;
const POT = 16; // the pot's half width
const STAND = POT + 4;

const BLOOM_EVERY = 60; // s
const BLOOM_FOR = 25; // s
const FIRST_BLOOM = 15; // s after the page opens
const DRY_AFTER = 90; // s for a full pot to dry out
const GROWTH = 1.5; // s between leaves, when watered
const YELLOW_FOR = 16; // s a yellowed leaf hangs on

type Pad = { cx: number; cy: number; rx: number; ry: number };
type Leaf = {
  x: number;
  y: number;
  pad: number;
  born: number;
  yel: number;
  wild: boolean;
};
type Bit = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tone: "green" | "orange" | "rose" | "violet" | "fg" | "blue";
  petal: boolean;
  v: number;
  landed: number;
  sway: number;
};
type Saved = {
  v: 1;
  seed: number;
  leaves: number[];
  moist: number;
  seen: number;
  clipped: number;
};

const keyOf = (x: number, y: number) => x + 64 + (y + 32) * 128;

/** The tree's bones: wood (with how thick it is in each cell) and the pads' ideal shapes. */
function grow(seed: number) {
  const r = rng(seed);
  const wood = new Map<
    number,
    { x: number; y: number; v: number; r: number }
  >();
  const lean = (r() < 0.5 ? -1 : 1) * (2 + r() * 4);
  const A = 3.5 + r() * 3;
  const phi = r() * Math.PI * 2;
  const H = 32 + r() * 8;
  const trunkAt = (s: number) => ({
    x:
      A * Math.sin(s * Math.PI * 1.4 + phi) * (1 - s * 0.4) -
      A * Math.sin(phi) +
      lean * s * s,
    y: 1 + s * H,
  });
  // Thick at the base, flaring into the roots at the soil.
  const trunkR = (s: number) =>
    0.9 + 3 * Math.pow(1 - s, 1.2) + (s < 0.1 ? ((0.1 - s) / 0.1) * 3 : 0);

  const disc = (px: number, py: number, rad: number) => {
    for (let y = Math.floor(py - rad); y <= Math.ceil(py + rad); y++)
      for (let x = Math.floor(px - rad); x <= Math.ceil(px + rad); x++) {
        const d = Math.hypot(x - px, y - py);
        if (d > rad + 0.15 || y < 1) continue;
        const k = keyOf(x, y);
        const old = wood.get(k);
        // Lit from the left: the right side of each limb in shadow.
        const v =
          0.3 +
          0.24 * clamp((x - px) / Math.max(rad, 0.8) + 0.5, 0, 1) +
          hash(x, y, 21) * 0.12;
        if (!old || old.r < rad) wood.set(k, { x, y, v, r: rad });
      }
  };
  for (let s = 0; s <= 1; s += 0.004) {
    const p = trunkAt(s);
    disc(p.x, p.y, trunkR(s));
  }

  const pads: Pad[] = [];
  const n = 4 + Math.floor(r() * 2);
  let side = r() < 0.5 ? -1 : 1;
  let lowest = Infinity;
  for (let k = 0; k < n; k++) {
    const s = 0.36 + (k / (n - 1)) * 0.5 + (r() - 0.5) * 0.06;
    const base = trunkAt(s);
    const len = (13 + r() * 8) * (1.05 - s * 0.55);
    const rise = 0.12 + r() * 0.3;
    const steps = Math.ceil(len * 3);
    let tip = base;
    for (let q = 0; q <= steps; q++) {
      const t = q / steps;
      const p = {
        x: base.x + side * len * t,
        y:
          base.y +
          len * rise * t -
          Math.sin(t * Math.PI) * len * 0.08 +
          t * t * len * 0.1,
      };
      disc(p.x, p.y, 0.42 * trunkR(s) * (1 - t) + 0.45 * t);
      tip = p;
    }
    lowest = Math.min(lowest, base.y);
    const rx = 5 + len * 0.3 + r() * 2;
    pads.push({
      cx: tip.x + side * 0.5,
      cy: tip.y + 2,
      rx,
      ry: 2.6 + r() * 1.4,
    });
    side = -side;
  }
  const apex = trunkAt(1);
  pads.push({
    cx: apex.x,
    cy: apex.y + 3,
    rx: 8 + r() * 2.5,
    ry: 4 + r() * 1.2,
  });
  if (r() < 0.6) {
    const mid = trunkAt(0.7);
    pads.push({ cx: mid.x - side * 2, cy: mid.y + 2.5, rx: 6, ry: 2.8 });
  }
  // Keep every pad, with room to overgrow, inside the span.
  for (const p of pads) {
    const over = Math.abs(p.cx) + p.rx * 1.6 - (SPAN - 4);
    if (over > 0) {
      const pull = Math.min(over, 4);
      p.cx -= Math.sign(p.cx) * pull;
      p.rx = Math.max(3, p.rx - (over - pull) / 1.6);
    }
  }
  // Low trunk, where suckers sprout.
  const low: { x: number; y: number; r: number }[] = [];
  for (let s = 0.08; s < Math.min(0.35, (lowest - 1) / H); s += 0.03) {
    const p = trunkAt(s);
    low.push({ x: Math.round(p.x), y: Math.round(p.y), r: trunkR(s) });
  }
  return { wood, pads, low, trunkR, trunkAt };
}

export function mountBonsai(root: HTMLElement, { preview = false } = {}) {
  const f = new Field(root);
  const log = logger(
    root.querySelector<HTMLElement>("[data-ex-log]"),
    root.querySelector<HTMLElement>("[data-ex-announce]")
  );
  const setCounts = counts(root.querySelector<HTMLElement>("[data-ex-stats]"));
  const goal = goals(
    root,
    "bonsai",
    [
      { on: "water", text: "water the tree" },
      { on: "stray", need: 10, text: "clip ten strays outside the outline" },
      { on: "shape", text: "clip it into shape: 85% or better" },
      { on: "bloom", text: "see it bloom" },
    ],
    log
  );
  const kept = store<Saved>("pvish:bonsai");
  const saved = kept.load();
  const fresh = !saved || saved.v !== 1;

  const seed = fresh ? Math.floor(Math.random() * 1e9) : saved.seed;
  const tree = grow(seed);
  const { wood, pads } = tree;
  let moist = fresh ? 0.7 : clamp(saved.moist ?? 0.5, 0, 1.25);
  let clipped = fresh ? 0 : saved.clipped | 0;

  // ── Leaves ──

  const leaves: Leaf[] = [];
  const at = new Map<number, Leaf>();
  /** Leaves in each pad's ideal shape, to know a pad gone bare. */
  const padN = pads.map(() => 0);
  /** How far inside its pad's ideal shape a cell is: under 1 is inside. */
  const ideal = (x: number, y: number, pad: number) => {
    if (pad < 0) return 99;
    const p = pads[pad];
    const nx = (x - p.cx) / p.rx,
      ny = (y - p.cy) / p.ry;
    if (ny < -0.6) return 99; // pads are flat underneath
    return nx * nx + ny * ny - hash(x, y, 5) * 0.2;
  };
  const nearestPad = (x: number, y: number) => {
    let best = 0,
      bd = Infinity;
    pads.forEach((p, k) => {
      const d = Math.hypot((x - p.cx) / p.rx, (y - p.cy) / p.ry);
      if (d < bd) {
        bd = d;
        best = k;
      }
    });
    return best;
  };
  const isWild = (x: number, y: number, pad: number) =>
    pad < 0 || !pads.some((_, k) => ideal(x, y, k) <= 1);
  const trunkAtCell = (x: number, y: number) =>
    (wood.get(keyOf(x, y))?.r ?? 0) > 1.5;

  function addLeaf(x: number, y: number, pad: number, born: number, yel = 0) {
    const k = keyOf(x, y);
    if (at.has(k)) return null;
    const leaf = { x, y, pad, born, yel, wild: isWild(x, y, pad) };
    leaves.push(leaf);
    at.set(k, leaf);
    if (!leaf.wild) padN[pad]++;
    return leaf;
  }
  function removeLeaf(leaf: Leaf) {
    if (!at.has(keyOf(leaf.x, leaf.y))) return;
    if (!leaf.wild) padN[leaf.pad]--;
    at.delete(keyOf(leaf.x, leaf.y));
    const k = leaves.indexOf(leaf);
    if (k >= 0) {
      leaves[k] = leaves[leaves.length - 1];
      leaves.pop();
    }
  }

  // The pads' ideal shapes, cell by cell: how many each holds, and their
  // outline, shown faintly while the shears are in hand.
  const padIdeal = pads.map(() => 0);
  const inShape = new Set<number>();
  pads.forEach((p, k) => {
    for (let y = Math.floor(p.cy - p.ry); y <= Math.ceil(p.cy + p.ry); y++)
      for (let x = Math.floor(p.cx - p.rx); x <= Math.ceil(p.cx + p.rx); x++)
        if (ideal(x, y, k) <= 1 && !trunkAtCell(x, y)) {
          padIdeal[k]++;
          inShape.add(keyOf(x, y));
        }
  });
  const idealCount = padIdeal.reduce((a, n) => a + n, 0);
  const outline: { x: number; y: number }[] = [];
  for (const k of inShape) {
    const x = (k % 128) - 64,
      y = Math.floor(k / 128) - 32;
    const edge = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(
      ([dx, dy]) =>
        !inShape.has(keyOf(x + dx, y + dy)) && !trunkAtCell(x + dx, y + dy)
    );
    if (edge) outline.push({ x, y });
  }
  const cap = Math.round(idealCount * 1.6) + 30;

  const DIRS: [number, number, number][] = [
    [0, 1, 1.4],
    [1, 0, 1.2],
    [-1, 0, 1.2],
    [1, 1, 0.9],
    [-1, 1, 0.9],
    [0, -1, 0.35],
    [1, -1, 0.35],
    [-1, -1, 0.35],
  ];
  const DIR_SUM = DIRS.reduce((a, d) => a + d[2], 0);

  /**
   * A pad clipped back to almost nothing buds again from inside its shape,
   * near the branch tip: the tree always comes back.
   */
  function regrow(now: number) {
    const bare = pads
      .map((_, k) => k)
      .filter((k) => padN[k] < padIdeal[k] * 0.3);
    if (!bare.length) return false;
    const k = bare[Math.floor(Math.random() * bare.length)];
    const p = pads[k];
    for (let tries = 0; tries < 10; tries++) {
      const x = Math.round(p.cx + (Math.random() - 0.5) * p.rx * 0.9);
      const y = Math.round(p.cy + (Math.random() - 0.4) * p.ry * 0.9);
      if (ideal(x, y, k) <= 1 && !trunkAtCell(x, y) && addLeaf(x, y, k, now))
        return true;
    }
    return false;
  }

  /** One new leaf, budding off an old one: true if one grew. */
  function bud(now: number) {
    if (leaves.length >= cap) return false;
    if ((!leaves.length || Math.random() < 0.45) && regrow(now)) return true;
    // Now and then a sucker, low on the trunk.
    if (Math.random() < 0.025 && tree.low.length) {
      const c = tree.low[Math.floor(Math.random() * tree.low.length)];
      const sideX = Math.round(
        c.x + (Math.random() < 0.5 ? -1 : 1) * (c.r + 1)
      );
      if (addLeaf(sideX, c.y, -1, now)) {
        log("a sucker sprouts low on the trunk");
        return true;
      }
    }
    for (let tries = 0; tries < 6; tries++) {
      const from = leaves[Math.floor(Math.random() * leaves.length)];
      if (!from || from.yel) continue;
      let r = Math.random() * DIR_SUM;
      let d = DIRS[0];
      for (const dd of DIRS)
        if ((r -= dd[2]) <= 0) {
          d = dd;
          break;
        }
      const x = from.x + d[0],
        y = from.y + d[1];
      if (
        Math.abs(x) > SPAN - 2 ||
        y < 2 ||
        y > TOP ||
        at.has(keyOf(x, y)) ||
        trunkAtCell(x, y)
      )
        continue;
      if (from.pad < 0) {
        if (Math.random() < 0.3) return !!addLeaf(x, y, -1, now);
        continue;
      }
      const pad = nearestPad(x, y);
      const id = ideal(x, y, pad);
      if (id > 2.9) continue;
      // Inside the pad's shape a gap fills; outside it, growth is leggy and keeps going.
      if (id > 1 && Math.random() < 0.35) continue;
      return !!addLeaf(x, y, pad, now);
    }
    return false;
  }

  if (fresh) {
    const long = Date.now() - 1e6;
    pads.forEach((p, k) => {
      for (let y = Math.floor(p.cy - p.ry); y <= Math.ceil(p.cy + p.ry); y++)
        for (let x = Math.floor(p.cx - p.rx); x <= Math.ceil(p.cx + p.rx); x++)
          if (ideal(x, y, k) <= 1 && !trunkAtCell(x, y) && hash(x, y, 9) < 0.9)
            addLeaf(x, y, k, long);
    });
    for (let k = 0; k < idealCount * 0.12; k++) bud(long);
  } else {
    const L = saved.leaves ?? [];
    for (let k = 0; k + 4 < L.length; k += 5) {
      const pad =
        L[k + 2] >= pads.length ? nearestPad(L[k], L[k + 1]) : L[k + 2];
      addLeaf(L[k], L[k + 1], pad, L[k + 3] * 1000, L[k + 4] * 1000);
    }
  }

  // ── Layout ──

  let baseCol = 0,
    baseRow = 0;
  const col = (x: number) => baseCol + x;
  const row = (y: number) => baseRow - y;
  const cellX = (i: number) => i - baseCol;
  const cellY = (j: number) => baseRow - j;

  function layout() {
    const w = root.clientWidth,
      h = root.clientHeight;
    // A preview: the whole tree, its stand and its tools, centred in the card.
    if (preview) {
      f.size(clamp(Math.floor(Math.min(w / 86, h / 72)), 2, 6));
      baseCol = Math.round(f.cols / 2);
      baseRow = Math.round((f.rows + TOP + BOTTOM + 2) / 2) - BOTTOM;
      return;
    }
    const base = root.getBoundingClientRect();
    const intro = introRect(root);
    const introRight = intro.right - base.left,
      introTop = intro.top - base.top;
    const needW = 2 * SPAN + 2,
      needH = TOP + BOTTOM + 2;
    const sidePitch = Math.min(
      8,
      Math.floor(Math.min((w - introRight - 16) / needW, (h - 80) / needH))
    );
    const stackPitch = Math.min(
      8,
      Math.floor(Math.min((w - 8) / needW, (introTop - 76) / needH))
    );
    const side = sidePitch >= stackPitch;
    f.size(Math.max(4, side ? sidePitch : stackPitch));
    const p = f.pitch;
    if (side) {
      const cx = clamp(w / 2, introRight + (SPAN + 1) * p, w - (SPAN + 1) * p);
      baseCol = Math.round((cx - f.ox) / p);
      baseRow =
        f.rows - BOTTOM - Math.max(3, Math.round((f.rows - needH) / 2.5));
    } else {
      baseCol = Math.round(f.cols / 2);
      // Centred in the room between the nav and the card, a little low.
      const bottomRow = Math.floor((introTop - f.oy) / p) - 1;
      const spare = bottomRow - Math.ceil(72 / p) - needH;
      baseRow = bottomRow - BOTTOM - Math.max(0, Math.floor(spare / 3));
    }
  }

  // ── Water, clippings and petals ──

  const bits: Bit[] = [];
  /** Water in the air: from the can, or draining out of the pot (which never wets the soil). */
  const drops: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    drain?: boolean;
  }[] = [];
  let puddle = 0;
  let warnedDry = false;
  let warnedOver = false;
  const splashes = new Map<number, number>();

  // The tools: a watering can and a pair of shears, resting on the floor
  // beside the stand. Picked up, they follow the pointer; let go, they glide
  // home. The can's x, y is its body's bottom left; the shears', their pivot.
  type Tool = { x: number; y: number; rx: number; ry: number; held: boolean };
  const can: Tool & { auto: number; pouring: boolean } = {
    x: -STAND - 13,
    y: -9,
    rx: -STAND - 13,
    ry: -9,
    held: false,
    auto: 0,
    pouring: false,
  };
  const shears: Tool & { open: number; travel: number } = {
    x: STAND + 7,
    y: -7,
    rx: STAND + 7,
    ry: -7,
    held: false,
    open: 0,
    travel: 0,
  };
  /** Where the can stands to pour by itself, its spout over the pot's left side. */
  const POUR = { x: -POT - 8, y: 16 };
  const glide = (t: Tool, x: number, y: number, dt: number) => {
    const k = Math.min(1, dt * 7);
    t.x += (x - t.x) * k;
    t.y += (y - t.y) * k;
  };

  /** The button, or a click on the pot: the can goes over and pours by itself. */
  function water() {
    if (can.held || can.auto > 0) return;
    can.auto = 2.8;
    warnedDry = false;
    log(moist > 0.95 ? "it’s already wet…" : "watering", true);
    goal.hit("water");
  }

  function drop(leaf: Leaf, tone: Bit["tone"], petal = false) {
    if (bits.length > 500) bits.shift();
    bits.push({
      x: leaf.x,
      y: leaf.y,
      vx: (Math.random() - 0.5) * 1.5,
      vy: 0,
      tone,
      petal,
      v: tone === "green" ? 0.7 : 0.85,
      landed: 0,
      sway: Math.random() * 6,
    });
  }

  /** Where something falling at x comes to rest. */
  const landY = (x: number) => {
    const ax = Math.abs(x);
    if (ax <= POT - 6) return 2;
    if (ax <= POT - 2) return 1;
    if (ax <= POT) return 1;
    if (ax <= STAND) return -5;
    return -9;
  };

  // ── Bloom ──

  let bloomCycle = -1;
  let bloomHealth = 0;
  let shed = new Set<number>();
  // Blooms keep time from when the page opened, so the first comes soon.
  const bloomOrigin = Date.now() / 1000 + FIRST_BLOOM - BLOOM_EVERY;
  const phaseNow = () => (Date.now() / 1000 - bloomOrigin) % BLOOM_EVERY;
  const cycleNow = () =>
    Math.floor((Date.now() / 1000 - bloomOrigin) / BLOOM_EVERY);
  /**
   * How well kept it is: the pads full (most of their shape in leaf) and
   * neat (little sticking out, nothing yellow). A bare tree scores nothing.
   */
  const fullness = () =>
    clamp(padN.reduce((a, n) => a + n, 0) / (idealCount * 0.7), 0, 1);
  const neatness = () =>
    leaves.length
      ? 1 - leaves.filter((l) => l.wild || l.yel).length / leaves.length
      : 0;
  const shape = () => fullness() * neatness();
  const health = () => (moist > 0.12 ? 1 : 0.25) * (0.15 + 0.85 * shape());
  /** This bloom's colours: one or two, picked by the cycle. */
  const PALETTES: Bit["tone"][][] = [
    ["rose"],
    ["rose", "fg"],
    ["violet", "fg"],
    ["rose", "violet"],
    ["fg"],
    ["violet"],
  ];
  const hueOf = (l: Leaf, c: number) => {
    const pal = PALETTES[Math.floor(hash(c, 0, 41) * PALETTES.length)];
    return pal[Math.floor(hash(l.x, l.y, c * 13 + 4) * pal.length)];
  };
  const blossomsIn = (cycle: number) => (leaf: Leaf) =>
    !leaf.wild &&
    !leaf.yel &&
    hash(leaf.x, leaf.y, cycle * 13 + 1) < 0.32 * bloomHealth;
  const openAt = (l: Leaf, c: number) => 1 + hash(l.x, l.y, c * 13 + 2) * 7;
  const closeAt = (l: Leaf, c: number) => 15 + hash(l.x, l.y, c * 13 + 3) * 9;

  // ── Catching up on time away ──

  function catchUp(sec: number) {
    const wet = Math.min(sec, Math.min(moist, 1) * DRY_AFTER);
    moist = Math.max(0, moist - sec / DRY_AFTER);
    const now = Date.now();
    let grown = 0;
    const tries = Math.min(160, Math.floor(wet / (GROWTH * 1.4)));
    for (let k = 0; k < tries; k++) if (bud(now - (tries - k) * 1000)) grown++;
    const dry = sec - wet;
    let yellowed = 0;
    if (dry > 60) {
      const green = leaves.filter((l) => !l.yel);
      const n = Math.min(Math.floor(dry / 4), Math.floor(green.length * 0.12));
      for (let k = 0; k < n; k++) {
        const l = green[Math.floor(Math.random() * green.length)];
        if (!l.yel) {
          l.yel = now - Math.random() * YELLOW_FOR * 500;
          yellowed++;
        }
      }
    }
    if (sec > 45) {
      const bits = [
        grown && `it grew ${grown} leaves`,
        yellowed && `${yellowed} went yellow`,
        moist < 0.12 && "the soil’s dry",
      ].filter(Boolean);
      log(
        `away ${fmtAway(sec)}${bits.length ? `: ${bits.join(", ")}` : ""}`,
        true
      );
    }
  }

  layout();
  if (fresh) log("a new tree, grown from its own seed", true);
  else catchUp((Date.now() - (saved.seen || Date.now())) / 1000);

  // ── The loop ──

  let budTimer = 0;
  let dryTimer = 0;
  let countsTimer = 0;
  let gesture: { leaves: number; wild: number; warned: boolean } | null = null;
  /** How much of the pads' outline shows: up while the shears are held. */
  let guide = 0;

  run({
    preview,
    el: root,
    step(dt, t) {
      const now = Date.now();

      // The can: carried, it tips and pours while it's over the stand; sent
      // by the button, it goes over and pours by itself; otherwise it goes home.
      const wasPouring = can.pouring;
      if (can.auto > 0) {
        can.auto -= dt;
        glide(can, POUR.x, POUR.y, dt);
        can.pouring =
          can.auto > 0.3 && Math.hypot(can.x - POUR.x, can.y - POUR.y) < 0.8;
      } else if (can.held) {
        can.pouring = Math.abs(can.x + 10) <= STAND + 2 && can.y > 2;
        if (can.pouring && !wasPouring) {
          log("watering");
          goal.hit("water");
        }
      } else {
        can.pouring = false;
        glide(can, can.rx, can.ry, dt);
      }
      if (can.pouring && Math.random() < dt * 60)
        drops.push({
          x: can.x + 10.5,
          y: can.y - 1,
          vx: 2 + Math.random() * 3,
          vy: -1,
        });
      if (!shears.held) {
        glide(shears, shears.rx, shears.ry, dt);
        shears.open = 0;
      }
      guide = clamp(guide + (shears.held ? dt * 4 : -dt * 1.5), 0, 1);

      for (let k = drops.length - 1; k >= 0; k--) {
        const d = drops[k];
        d.vy -= 40 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        const ground = d.drain ? -5 : landY(d.x);
        if (d.y <= ground) {
          splashes.set(keyOf(Math.round(d.x), Math.round(ground)), 1);
          // Only what lands in the soil counts; the rest splashes on the stand or the floor.
          if (!d.drain && Math.abs(d.x) <= POT - 1.5)
            moist = Math.min(1.25, moist + 0.006);
          drops.splice(k, 1);
        }
      }
      for (const [k, v] of splashes)
        v - dt * 2 <= 0 ? splashes.delete(k) : splashes.set(k, v - dt * 2);

      // Too much drains out the bottom into a puddle on the stand.
      if (moist > 1) {
        const out = Math.min(moist - 1, dt * 0.08);
        moist -= out;
        puddle = Math.min(1, puddle + out * 4);
        if (!warnedOver) {
          warnedOver = true;
          log("too much: it drains out the bottom", true);
        }
        if (Math.random() < dt * 8)
          drops.push({
            x: (Math.random() < 0.5 ? -4 : 4) + Math.random(),
            y: -4.5,
            vx: 0,
            vy: 0,
            drain: true,
          });
      } else if (moist < 0.9) warnedOver = false;
      puddle = Math.max(0, puddle - dt * 0.02);

      moist = Math.max(0, moist - dt / DRY_AFTER);

      // Growth, while there's water.
      if (moist > 0.08) {
        budTimer -= dt;
        if (budTimer <= 0) {
          bud(now);
          budTimer =
            (GROWTH / (0.3 + Math.min(1, moist))) *
            (0.6 + Math.random() * 0.8) *
            // A tree cut back hard pushes out leaves faster, to recover.
            (0.3 + 0.7 * fullness());
        }
      }

      // Thirst: leaves yellow, then drop.
      if (moist < 0.12) {
        if (!warnedDry) {
          warnedDry = true;
          log("the soil’s dry: leaves are yellowing", true);
        }
        dryTimer -= dt;
        if (dryTimer <= 0) {
          dryTimer = 3;
          const green = leaves.filter((l) => !l.yel);
          if (green.length > idealCount * 0.3)
            green[Math.floor(Math.random() * green.length)].yel = now;
        }
      }
      for (let k = leaves.length - 1; k >= 0; k--) {
        const l = leaves[k];
        if (l.yel && now - l.yel > YELLOW_FOR * 1000) {
          removeLeaf(l);
          drop(l, "orange");
        }
      }

      // Bloom: once a cycle, for under a minute.
      const cycle = cycleNow(),
        phase = phaseNow();
      if (cycle !== bloomCycle) {
        bloomCycle = cycle;
        bloomHealth = health();
        shed = new Set();
        // Opening the page mid-bloom: what had already fallen stays fallen.
        if (phase < BLOOM_FOR && t < 1)
          for (const l of leaves)
            if (closeAt(l, cycle) < phase) shed.add(keyOf(l.x, l.y));
        if (phase < BLOOM_FOR && t >= 1) {
          const n = leaves.filter(blossomsIn(cycle)).length;
          if (n > 0) goal.hit("bloom");
          log(
            n > 0
              ? `it’s blooming: ${n} blossoms`
              : fullness() < 0.4
                ? "too bare to bloom: let the pads fill out"
                : moist <= 0.12
                  ? "too dry to bloom: water it"
                  : "it tried to bloom, but it’s struggling",
            true
          );
        }
      }
      if (phase < BLOOM_FOR) {
        for (const l of leaves) {
          const k = keyOf(l.x, l.y);
          if (shed.has(k) || !blossomsIn(cycle)(l)) continue;
          if (phase > closeAt(l, cycle)) {
            shed.add(k);
            drop(l, hueOf(l, cycle), true);
          }
        }
      }

      // Falling things: clippings, yellow leaves, petals.
      for (let k = bits.length - 1; k >= 0; k--) {
        const b = bits[k];
        if (b.landed) {
          b.landed += dt;
          if (b.landed > 5) bits.splice(k, 1);
          continue;
        }
        const petal = b.petal;
        b.vy = Math.max(petal ? -2.4 : -7, b.vy - (petal ? 3 : 14) * dt);
        b.vx +=
          ((petal
            ? 1.2 + Math.sin(t * 1.7 + b.sway) * 2
            : Math.sin(t * 3 + b.sway) * 0.8) -
            b.vx) *
          dt *
          2;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        const ground = landY(b.x);
        if (b.y <= ground) {
          b.y = ground;
          b.landed = 0.001;
        }
        if (Math.abs(b.x) > SPAN + 30) bits.splice(k, 1);
      }

      countsTimer -= dt;
      if (countsTimer <= 0) {
        countsTimer = 0.25;
        const until = BLOOM_EVERY - phase;
        setCounts([
          [leaves.length, "leaves"],
          [`${Math.round(shape() * 100)}%`, "shape"],
          [
            moist > 1
              ? "soaked"
              : moist > 0.6
                ? "wet"
                : moist > 0.3
                  ? "damp"
                  : moist > 0.12
                    ? "drying"
                    : "dry",
            "soil",
          ],
          [
            phase < BLOOM_FOR
              ? "blooming"
              : `${Math.floor(until / 60)}:${String(Math.floor(until % 60)).padStart(2, "0")}`,
            phase < BLOOM_FOR ? "" : "to bloom",
          ],
        ]);
      }
    },

    render(t) {
      const put = (
        x: number,
        y: number,
        v: number,
        tone: Parameters<Field["put"]>[3] = "fg",
        layer = 0
      ) => f.put(col(x), row(y), v, tone, layer);
      const now = Date.now();

      // The stand, the pot, the soil.
      // The floor the stand and the tools sit on, fading out to the sides.
      for (let x = -SPAN; x <= SPAN; x++) {
        const k = keyOf(x, -9);
        if (splashes.has(k)) put(x, -9, splashes.get(k)!, "blue");
        if (x % 2 === 0) put(x, -10, 0.16 * (1 - (Math.abs(x) / SPAN) * 0.7));
      }
      for (let x = -STAND; x <= STAND; x++) {
        const k = keyOf(x, -5);
        const wet =
          puddle > 0 &&
          Math.abs(x) < 3 + puddle * 9 &&
          hash(x, 0, 31) < 0.4 + puddle;
        put(
          x,
          -6,
          wet ? 0.6 : 0.42 + hash(x, -6, 30) * 0.12,
          wet ? "blue" : "fg"
        );
        if (splashes.has(k)) put(x, -5, splashes.get(k)!, "blue");
      }
      for (let x = -STAND + 1; x <= STAND - 1; x++) put(x, -7, 0.24);
      for (const x of [STAND - 2, STAND - 1, -STAND + 1, -STAND + 2]) {
        put(x, -8, 0.38);
        put(x, -9, 0.38);
      }
      for (let x = -POT; x <= POT; x++) {
        const ax = Math.abs(x);
        put(x, -1, 0.78, "ember");
        if (ax <= POT - 1) {
          put(x, -2, 0.6, "ember");
          put(x, -3, ax % 2 ? 0.5 : 0.75, "ember"); // a band of relief
        }
        if (ax <= POT - 2) put(x, -4, 0.55, "ember");
        if (ax >= POT - 5 && ax <= POT - 3) put(x, -5, 0.6, "ember");
        if (ax >= POT - 1) put(x, 0, 0.72, "ember");
      }
      for (let x = -(POT - 2); x <= POT - 2; x++)
        for (const y of Math.abs(x) <= POT - 6 ? [0, 1] : [0]) {
          const k = keyOf(x, y);
          const h = hash(x, y, 33);
          if (splashes.has(k)) put(x, y, 0.95, "blue");
          else if (h < Math.min(1, moist) * 0.45) put(x, y, 0.5, "blue");
          else if (hash(x, y, 34) < 0.22)
            put(x, y, 0.5, "green"); // moss
          else put(x, y, 0.3 + h * 0.1);
        }

      // Wood.
      for (const c of wood.values()) put(c.x, c.y, c.v);

      // Leaves and blossoms. A breeze runs through them as a ripple of light.
      const phase = phaseNow(),
        cycle = cycleNow(),
        blooming = phase < BLOOM_FOR;
      const blossom = blossomsIn(cycle);
      // With the shears in hand, the pads' ideal outline shows faintly and
      // whatever sticks out of it pulses, to show what to clip.
      if (guide > 0.01) {
        for (const c of outline)
          if (!at.has(keyOf(c.x, c.y))) put(c.x, c.y, 0.3 * guide, "green");
      }
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      for (const l of leaves) {
        if (
          blooming &&
          blossom(l) &&
          !shed.has(keyOf(l.x, l.y)) &&
          phase >= openAt(l, cycle)
        ) {
          const open = clamp((phase - openAt(l, cycle)) / 1.5, 0, 1);
          const hue = hueOf(l, cycle);
          put(l.x, l.y, (hue === "fg" ? 0.55 : 0.5) + 0.45 * open, hue);
          continue;
        }
        if (l.yel) {
          put(l.x, l.y, 0.75, "orange");
          continue;
        }
        const age = (now - l.born) / 1000;
        const young = clamp(age / 12, 0, 1);
        const breeze = 0.08 * Math.sin(t * 1.6 - l.x * 0.35 + l.y * 0.2);
        const v =
          (0.55 + hash(l.x, l.y, 7) * 0.3) *
            (l.wild ? 0.78 : 1) *
            (0.45 + 0.55 * young) +
          breeze;
        // Strays glow gold while the shears are out: those are the ones to clip.
        if (l.wild && guide > 0.3)
          put(l.x, l.y, (0.55 + 0.4 * pulse) * guide, "gold");
        else put(l.x, l.y, v, "green");
      }

      // The tools draw over everything, so one carried over the tree stays in view.
      const top = (
        x: number,
        y: number,
        v: number,
        tone: Parameters<Field["put"]>[3] = "fg"
      ) => put(x, y, v, tone, 1);

      // The can, painted teal: a body with a band round it, a handle over the top, and a
      // spout that rises at rest and tips down to pour, its rose in blue.
      {
        const X = Math.round(can.x),
          Y = Math.round(can.y);
        const lift = can.held || can.auto > 0 ? 0.1 : 0;
        for (let i = 0; i <= 6; i++)
          for (let j = 0; j <= 3; j++)
            top(
              X + i,
              Y + j,
              (j === 3 ? 0.9 : j === 1 ? 0.5 : 0.7) + lift,
              j === 1 ? "fg" : "teal"
            );
        top(X, Y + 4, 0.7, "teal");
        top(X + 6, Y + 4, 0.7, "teal");
        for (let i = 1; i <= 5; i++) top(X + i, Y + 5, 0.7, "teal");
        top(X + 7, Y + 1, 0.75, "teal");
        if (can.pouring) {
          top(X + 8, Y + 1, 0.75, "teal");
          top(X + 9, Y, 0.75, "teal");
          top(X + 10, Y, 0.85, "blue");
          top(X + 10, Y - 1, 0.6, "blue");
        } else {
          top(X + 8, Y + 2, 0.75, "teal");
          top(X + 9, Y + 3, 0.75, "teal");
          top(X + 10, Y + 3, 0.85, "blue");
          top(X + 10, Y + 4, 0.6, "blue");
        }
      }

      // The shears: blades to the left of the pivot, open or shut, and two
      // orange finger rings to the right.
      {
        const X = Math.round(shears.x),
          Y = Math.round(shears.y);
        top(X, Y, 0.95);
        if (shears.open > 0.5) {
          for (const s of [1, -1]) {
            top(X - 1, Y + s, 0.85);
            top(X - 2, Y + s, 0.85);
            top(X - 3, Y + 2 * s, 0.7);
          }
        } else {
          top(X - 1, Y, 0.9);
          top(X - 2, Y, 0.85);
          top(X - 3, Y, 0.8);
          top(X - 4, Y, 0.6);
        }
        for (const s of [1, -1]) {
          top(X + 1, Y + s, 0.85, "orange");
          top(X + 2, Y + 2 * s, 0.85, "orange");
          top(X + 3, Y + 2 * s, 0.85, "orange");
          top(X + 3, Y + s, 0.85, "orange");
        }
      }

      for (const d of drops)
        put(Math.round(d.x), Math.round(d.y), 0.85, "blue");

      for (const b of bits) {
        const fade = b.landed ? Math.max(0, 1 - b.landed / 5) : 1;
        put(Math.round(b.x), Math.round(b.y), b.v * fade, b.tone);
      }

      f.render();
    },

    catchUp,

    save() {
      const s = Math.round;
      kept.save({
        v: 1,
        seed,
        leaves: leaves.flatMap((l) => [
          l.x,
          l.y,
          l.pad,
          s(l.born / 1000),
          s(l.yel / 1000),
        ]),
        moist,
        seen: Date.now(),
        clipped,
      });
    },
  });

  // ── Input ──

  let touch = false;
  // The blades' reach, in cells: about a fingertip's worth on touch, but
  // never more than a couple of cells however small the cells get.
  const brush = () => clamp((touch ? 12 : 10) / f.pitch, 1, 2.2);
  const toTree = (px: number, py: number) => {
    const { i, j } = f.cellAt(px, py);
    return { x: cellX(i), y: cellY(j) };
  };
  const onPot = (x: number, y: number) =>
    Math.abs(x) <= POT + 1 && y <= 2 && y >= -6;
  const onCan = (x: number, y: number) =>
    x >= can.x - 1 && x <= can.x + 11 && y >= can.y - 2 && y <= can.y + 6;
  const onShears = (x: number, y: number) =>
    Math.abs(x - shears.x) <= 4 && Math.abs(y - shears.y) <= 3;

  function clipAt(x: number, y: number) {
    const r = brush();
    const R = Math.ceil(r);
    for (let dx = -R; dx <= R; dx++)
      for (let dy = -R; dy <= R; dy++) {
        if (dx * dx + dy * dy > r * r + 0.5) continue;
        const leaf = at.get(keyOf(x + dx, y + dy));
        if (!leaf) continue;
        // The full reach takes strays and yellow leaves; healthy canopy goes
        // only where the blades actually close, so a stroke can't strip a pad.
        if (!leaf.wild && !leaf.yel && dx * dx + dy * dy > (touch ? 0 : 1))
          continue;
        removeLeaf(leaf);
        const blooming =
          phaseNow() < BLOOM_FOR &&
          blossomsIn(cycleNow())(leaf) &&
          !shed.has(keyOf(leaf.x, leaf.y));
        if (blooming) drop(leaf, hueOf(leaf, cycleNow()), true);
        else drop(leaf, leaf.yel ? "orange" : "green");
        clipped++;
        if (leaf.wild || leaf.yel) goal.hit("stray");
        if (gesture) {
          gesture.leaves++;
          if (leaf.wild || leaf.yel) gesture.wild++;
          const tame = gesture.leaves - gesture.wild;
          if (!gesture.warned && tame >= 8) {
            gesture.warned = true;
            log("that’s the canopy: clip only what sticks out of the outline");
          }
        }
      }
  }

  // A press on the can picks it up; anywhere but the pot puts the shears in
  // hand, blades under the pointer; a click on the pot waters it.
  let holding: "can" | "shears" | null = null;
  let grab = { dx: 0, dy: 0 };
  let last: { x: number; y: number } | null = null;
  const hover = (x: number, y: number) =>
    (f.canvas.style.cursor = holding
      ? "grabbing"
      : onCan(x, y) || onShears(x, y)
        ? "grab"
        : onPot(x, y)
          ? "pointer"
          : "crosshair");

  drag(f, {
    off: preview,
    down(px, py, e) {
      touch = e.pointerType !== "mouse";
      const p = toTree(px, py);
      if (onCan(p.x, p.y) && can.auto <= 0) {
        holding = "can";
        can.held = true;
        grab = { dx: can.x - p.x, dy: can.y - p.y };
      } else if (!onPot(p.x, p.y)) {
        holding = "shears";
        shears.held = true;
        shears.x = p.x + 2.5;
        shears.y = p.y;
        shears.open = 1;
        gesture = { leaves: 0, wild: 0, warned: false };
        last = p;
        clipAt(p.x, p.y);
      }
      hover(p.x, p.y);
    },
    move(px, py) {
      const p = toTree(px, py);
      if (holding === "can") {
        can.x = clamp(p.x + grab.dx, -SPAN - 6, SPAN - 4);
        can.y = clamp(p.y + grab.dy, -9, TOP);
      } else if (holding === "shears" && last) {
        shears.x = p.x + 2.5;
        shears.y = p.y;
        // Along the whole stroke, so a quick drag doesn't skip leaves; the
        // blades open and shut as they go.
        const n = Math.max(Math.abs(p.x - last.x), Math.abs(p.y - last.y));
        for (let s = 1; s <= n; s++)
          clipAt(
            Math.round(last.x + ((p.x - last.x) * s) / n),
            Math.round(last.y + ((p.y - last.y) * s) / n)
          );
        shears.travel += n;
        if (shears.travel >= 2) {
          shears.travel = 0;
          shears.open = shears.open > 0.5 ? 0 : 1;
        }
        last = p;
      }
      hover(p.x, p.y);
    },
    up(px, py, moved) {
      const p = toTree(px, py);
      if (holding === "can") can.held = false;
      else if (holding === "shears") {
        shears.held = false;
        if (gesture && gesture.leaves) {
          const tame = gesture.leaves - gesture.wild;
          const pct = `shape ${Math.round(shape() * 100)}%`;
          log(
            tame > gesture.wild && tame > 4
              ? `snip: ${gesture.leaves} leaves, mostly canopy. ${pct}, it’ll grow back`
              : `snip: ${gesture.leaves} ${gesture.leaves === 1 ? "leaf" : "leaves"}, ${pct}`,
            true
          );
          if (shape() >= 0.85) goal.hit("shape");
        }
        gesture = null;
        last = null;
      } else if (!moved && onPot(p.x, p.y)) water();
      holding = null;
      hover(p.x, p.y);
    },
  });

  root.addEventListener("click", (e) => {
    const action = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-action]"
    )?.dataset.action;
    if (action === "water") water();
  });

  new ResizeObserver(() => layout()).observe(root);
  onMode(() => layout());
  document.fonts?.ready.then(() => layout());
  onTheme(() => {
    f.readColors();
    f.paintGround();
  });
}
