/**
 * What the exhibits (/bees, /bonsai, /startrails, /rack) share: a field of the site's
 * square cells filling the window, the faint dot ground under it, a log
 * and a few counts in the corners, a loop that runs while the page is
 * shown, and a place in the visitor's browser to keep what they've made.
 *
 * A scene lights cells each frame with `put` (the brightest light in a
 * cell wins) and the field draws them all at once. Anything marked
 * [data-avoid] keeps its cells dark, so the text over the art stays
 * legible.
 */
import { whenStyled } from "./styled";

export type Named =
  | "violet"
  | "blue"
  | "green"
  | "orange"
  | "ember"
  | "rose"
  | "teal"
  | "gold";
export type Tone = "fg" | Named;
const TONES: Tone[] = [
  "fg",
  "violet",
  "blue",
  "green",
  "orange",
  "ember",
  "rose",
  "teal",
  "gold",
];
const TONE_INDEX = Object.fromEntries(TONES.map((t, k) => [t, k])) as Record<
  Tone,
  number
>;

/** A stable 0..1 for a cell, so the same place always looks the same. */
export function hash(i: number, j: number, seed = 0) {
  let h =
    Math.imul(i * 374761393 + j * 668265263 + seed * 2246822519, 3266489917) >>>
    0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** A seeded 0..1 stream (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, x));

export class Field {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private ground = document.createElement("canvas");
  private colors: string[] = [];
  /**
   * On paper a cell's light becomes ink, and dim ink doesn't sink away the
   * way dim light does on a dark ground: half-lit structure turns into
   * heavy grey, and half-lit colour goes pastel. So on a light theme plain
   * cells fade off faster and colour holds its strength further down, which
   * keeps colour as what the eye goes to.
   */
  private paper = false;
  private v = new Float32Array(0);
  private tone = new Uint8Array(0);
  private layer = new Uint8Array(0);
  private touched: number[] = [];
  blocked = new Uint8Array(0);
  w = 0;
  h = 0;
  dpr = 1;
  pitch = 8;
  block = 6;
  cols = 0;
  rows = 0;
  ox = 0;
  oy = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.canvas = root.querySelector("canvas")!;
    this.ctx = this.canvas.getContext("2d")!;
    this.readColors();
    // The stats and log fill in after the first frame; keep clear of them as
    // they grow, not only of the size they had at layout.
    const avoid = new ResizeObserver(() => {
      if (this.blocked.length) this.measureAvoid();
    });
    root.querySelectorAll("[data-avoid]").forEach((el) => avoid.observe(el));
  }

  /** Fit the root at a pitch: px from one cell to the next. */
  size(pitch = 8) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.w = this.root.clientWidth;
    this.h = this.root.clientHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.pitch = pitch;
    this.block = Math.max(3, Math.round(pitch * 0.75));
    this.cols = Math.floor(this.w / pitch);
    this.rows = Math.floor(this.h / pitch);
    this.ox = Math.floor((this.w - this.cols * pitch) / 2);
    this.oy = Math.floor((this.h - this.rows * pitch) / 2);
    const n = this.cols * this.rows;
    this.v = new Float32Array(n);
    this.tone = new Uint8Array(n);
    this.layer = new Uint8Array(n);
    this.blocked = new Uint8Array(n);
    this.touched = [];
    this.measureAvoid();
    this.paintGround();
  }

  /** Where the text sits, so no cell lights under it. */
  measureAvoid() {
    this.blocked.fill(0);
    // Watching, the text is all faded out: nothing to keep clear.
    if (mode === "watch") return;
    const base = this.root.getBoundingClientRect();
    const p = this.pitch;
    this.root.querySelectorAll<HTMLElement>("[data-avoid]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const i0 = Math.max(
        0,
        Math.floor((r.left - base.left - this.ox - 4) / p)
      );
      const i1 = Math.min(
        this.cols - 1,
        Math.floor((r.right - base.left - this.ox + 4) / p)
      );
      const j0 = Math.max(0, Math.floor((r.top - base.top - this.oy - 4) / p));
      const j1 = Math.min(
        this.rows - 1,
        Math.floor((r.bottom - base.top - this.oy + 4) / p)
      );
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) this.blocked[j * this.cols + i] = 1;
    });
  }

  isBlocked(i: number, j: number) {
    if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return true;
    return this.blocked[j * this.cols + i] === 1;
  }

  readColors() {
    // From the root, not the page: a piece can be held at night on a light page.
    const s = getComputedStyle(this.root);
    this.paper = s.colorScheme.trim() !== "dark";
    this.colors = TONES.map((t) =>
      s.getPropertyValue(t === "fg" ? "--c-text" : `--c-hue-${t}`).trim()
    );
  }

  /** The faint dots under everything, painted once per size and theme. */
  paintGround() {
    const g = this.ground;
    g.width = this.canvas.width;
    g.height = this.canvas.height;
    const c = g.getContext("2d")!;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalAlpha = 0.06;
    c.fillStyle = this.colors[0];
    const dot = Math.max(1, Math.round(this.pitch / 4));
    const off = Math.round((this.block - dot) / 2);
    for (let j = 0; j < this.rows; j++)
      for (let i = 0; i < this.cols; i++)
        c.fillRect(
          this.ox + i * this.pitch + off,
          this.oy + j * this.pitch + off,
          dot,
          dot
        );
  }

  /**
   * Light a cell this frame. Within a layer the brightest light in a cell
   * wins; a higher layer (something held, say) always covers a lower one.
   */
  put(i: number, j: number, v: number, tone: Tone = "fg", layer = 0) {
    if (v <= 0.01 || i < 0 || j < 0 || i >= this.cols || j >= this.rows) return;
    const k = j * this.cols + i;
    if (this.blocked[k]) return;
    if (this.v[k] === 0) this.touched.push(k);
    if (layer < this.layer[k]) return;
    if (layer > this.layer[k] || v > this.v[k]) {
      this.v[k] = Math.min(1, v);
      this.tone[k] = TONE_INDEX[tone];
      this.layer[k] = layer;
    }
  }

  render() {
    const { ctx, pitch: p, block: b } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.drawImage(this.ground, 0, 0, this.w, this.h);
    for (const k of this.touched) {
      const i = k % this.cols,
        j = (k / this.cols) | 0;
      const t = this.tone[k],
        v = this.v[k];
      ctx.globalAlpha = !this.paper ? v : t === 0 ? v ** 1.5 * 0.9 : v ** 0.75;
      ctx.fillStyle = this.colors[t];
      ctx.fillRect(this.ox + i * p, this.oy + j * p, b, b);
      this.v[k] = 0;
      this.layer[k] = 0;
    }
    this.touched.length = 0;
    ctx.globalAlpha = 1;
  }

  /** The cell under a point in the root's own px. */
  cellAt(x: number, y: number) {
    return {
      i: Math.floor((x - this.ox) / this.pitch),
      j: Math.floor((y - this.oy) / this.pitch),
    };
  }
  /** A cell's centre in px, for a cell coordinate that may be fractional. */
  px(i: number) {
    return this.ox + i * this.pitch + this.block / 2;
  }
  py(j: number) {
    return this.oy + j * this.pitch + this.block / 2;
  }
  /** A pointer event's position in the root's px. */
  local(e: { clientX: number; clientY: number }) {
    const r = this.root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
}

/**
 * Calls back when the theme changes, by toggle or by the system, and once
 * the stylesheet lands if it hadn't when the scene first read its colours.
 */
export function onTheme(cb: () => void) {
  whenStyled(cb);
  new MutationObserver(cb).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", cb);
}

/** Something kept in this browser. Storage can be missing or full; then nothing is kept. */
export function store<T>(key: string) {
  return {
    load(): T | null {
      try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch {
        return null;
      }
    },
    save(value: T) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {}
    },
  };
}

/** The log in the corner: four lines, the newest brightest. Chatter waits its turn; news doesn't. */
export function logger(
  el: HTMLElement | null,
  announceEl?: HTMLElement | null
) {
  let last = -Infinity;
  return (text: string, news = false) => {
    const now = performance.now();
    if (!news && now - last < 1600) return;
    last = now;
    if (news && announceEl) announceEl.textContent = text;
    if (!el) return;
    const line = document.createElement("div");
    line.textContent = text;
    el.append(line);
    while (el.children.length > 4) el.firstElementChild!.remove();
  };
}

/** The counts in the top corner, rewritten only when they change. */
export function counts(el: HTMLElement | null) {
  let prev = "";
  return (rows: [string | number, string][]) => {
    const key = JSON.stringify(rows);
    if (!el || key === prev) return;
    prev = key;
    el.replaceChildren(
      ...rows.map(([v, label]) => {
        const line = document.createElement("div");
        const n = document.createElement("span");
        n.textContent = String(v);
        line.append(n, ` ${label}`);
        return line;
      })
    );
  };
}

/**
 * Press, drag and let go on the field's canvas, in the root's px. A press
 * that barely moves is a click (`moved` false), so one gesture can either
 * pick something up or act on it.
 */
export function drag(
  field: Field,
  h: {
    down(x: number, y: number, e: PointerEvent): void;
    move(x: number, y: number, pressed: boolean, e: PointerEvent): void;
    up(x: number, y: number, moved: boolean, e: PointerEvent): void;
    leave?(): void;
    /** No input at all: a preview only shows. */
    off?: boolean;
  }
) {
  if (h.off) return;
  const el = field.canvas;
  let start: { x: number; y: number } | null = null;
  let moved = false;
  el.style.touchAction = "none";
  el.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const p = field.local(e);
    start = p;
    moved = false;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    h.down(p.x, p.y, e);
  });
  el.addEventListener("pointermove", (e) => {
    const p = field.local(e);
    if (start && !moved && Math.hypot(p.x - start.x, p.y - start.y) > 5)
      moved = true;
    h.move(p.x, p.y, !!start, e);
  });
  const end = (e: PointerEvent) => {
    if (!start) return;
    const p = field.local(e);
    start = null;
    h.up(p.x, p.y, moved, e);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("pointerleave", () => h.leave?.());
}

/** "3h 12m", "2d 4h", "40s". */
export function fmtAway(sec: number) {
  const m = Math.floor(sec / 60),
    h = Math.floor(m / 60),
    d = Math.floor(h / 24);
  if (d) return `${d}d ${h % 24}h`;
  if (h) return `${h}h ${m % 60}m`;
  if (m) return `${m}m`;
  return `${Math.round(sec)}s`;
}

type Scene = {
  /** A preview (a card on /exhibits): runs only while on screen, never saves. */
  preview?: boolean;
  /** What to watch for being on screen. */
  el?: HTMLElement;
  /** Advance by dt seconds; t is seconds since the page opened. */
  step(dt: number, t: number): void;
  render(t: number): void;
  /** Time passed while the page wasn't shown, in seconds. */
  catchUp(sec: number): void;
  save(): void;
};

/**
 * Runs a scene while the page is shown. With reduced motion it still lives
 * (honey still trickles, leaves still grow) but redraws twice a second
 * instead of every frame, so nothing glides.
 *
 * A preview (a card on /exhibits) runs only while it's on screen and never
 * saves: the visitor's own state belongs to the full page.
 */
export function run(
  scene: Scene,
  opts = { preview: scene.preview, el: scene.el }
) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const start = performance.now();
  let last = start;
  let hiddenAt = 0;
  let onScreen = true;
  if (opts.el)
    new IntersectionObserver(([e]) => (onScreen = e.isIntersecting)).observe(
      opts.el
    );

  const advance = (now: number, cap: number) => {
    if (!onScreen) {
      last = now;
      return;
    }
    let dt = Math.min(cap, (now - last) / 1000);
    last = now;
    const t = (now - start) / 1000;
    while (dt > 0) {
      const s = Math.min(0.05, dt);
      scene.step(s, t - dt + s);
      dt -= s;
    }
    scene.render(t);
  };

  if (still)
    setInterval(() => !document.hidden && advance(performance.now(), 1), 500);
  else {
    const frame = (now: number) => {
      advance(now, 0.1);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  scene.render(0);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      if (!opts.preview) scene.save();
    } else if (hiddenAt) {
      const away = (Date.now() - hiddenAt) / 1000;
      if (away > 2) scene.catchUp(away);
      last = performance.now();
      hiddenAt = 0;
    }
  });
  if (!opts.preview) {
    addEventListener("pagehide", () => scene.save());
    setInterval(() => scene.save(), 5000);
  }
  return still;
}

// ── Modes: free play, small goals, or just watching ──

/**
 * free: the toy as it is. goals: a short list of small things to do, one
 * at a time, ticked off in the card. watch: everything but the scene fades
 * away and it plays itself, a screensaver; any click or key brings it back.
 * free and goals are remembered across the exhibits; watch lasts a visit.
 */
export type Mode = "free" | "goals" | "watch";
const MODE_KEY = "pvish:ex-mode";
let mode: Mode = "free";
const modeFns: ((m: Mode) => void)[] = [];
export const currentMode = () => mode;
export function onMode(fn: (m: Mode) => void) {
  modeFns.push(fn);
}
export function setMode(m: Mode) {
  mode = m;
  if (m !== "watch")
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
  document.documentElement.dataset.exMode = m;
  modeFns.forEach((fn) => fn(m));
}
export function initMode() {
  let m: Mode = "free";
  try {
    if (localStorage.getItem(MODE_KEY) === "goals") m = "goals";
  } catch {}
  setMode(m);
}

export type Goal = {
  /** The event that counts toward it, from the scene's hit(). */
  on: string;
  /** How many of it; 1 if left out. */
  need?: number;
  text: string;
};

/**
 * A scene's goals: it calls hit("plant") and the like as things happen, and
 * in goals mode the current one counts up, ticks off in the log, and the
 * next one shows in the card. Progress is kept per exhibit.
 */
export function goals(
  root: HTMLElement,
  name: string,
  list: Goal[],
  log: (text: string, news?: boolean) => void
) {
  const kept = store<{ k: number; n: number; rounds: number }>(
    `pvish:goals:${name}`
  );
  const st = kept.load() ?? { k: 0, n: 0, rounds: 0 };
  const el = root.querySelector<HTMLElement>("[data-ex-goal]");
  const done = () => st.k >= list.length;

  function show() {
    if (!el) return;
    el.hidden = mode !== "goals";
    el.replaceChildren();
    const tag = document.createElement("span");
    tag.className = "ex-goal-tag";
    if (done()) {
      tag.textContent = `${list.length}/${list.length}`;
      const again = document.createElement("button");
      again.type = "button";
      again.textContent = "again";
      again.addEventListener("click", () => {
        st.k = 0;
        st.n = 0;
        kept.save(st);
        show();
      });
      el.append(tag, " all done ", again);
      return;
    }
    const g = list[st.k];
    tag.textContent = `${st.k + 1}/${list.length}`;
    const need = g.need ?? 1;
    el.append(tag, ` ${g.text}${need > 1 ? ` (${st.n}/${need})` : ""}`);
  }

  onMode(show);
  show();

  return {
    hit(ev: string, by = 1) {
      if (mode !== "goals" || done()) return;
      const g = list[st.k];
      if (g.on !== ev) return;
      st.n += by;
      if (st.n >= (g.need ?? 1)) {
        log(`✓ ${g.text}`, true);
        st.k++;
        st.n = 0;
        if (done()) {
          st.rounds++;
          log("every goal done", true);
        }
      }
      kept.save(st);
      show();
    },
  };
}

/**
 * Where the card and motto sit, for a scene to lay itself out around. While
 * watching they're gone, so it's an empty box in the bottom-left corner and
 * the scene takes the middle.
 */
export function introRect(root: HTMLElement) {
  const el = root.querySelector<HTMLElement>("[data-ex-intro]");
  if (el && mode !== "watch") return el.getBoundingClientRect();
  const b = root.getBoundingClientRect();
  return new DOMRect(b.left, b.bottom, 0, 0);
}
