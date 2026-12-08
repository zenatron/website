/**
 * Star trails: a camera on a tripod, pointed north, its shutter open since
 * the visitor first came. It's a time-lapse: the sky turns about the pole
 * a hundred and twenty times faster than it does, an hour of sky every half
 * minute, so the arcs grow while you watch and close into whole circles in
 * about twelve minutes.
 *
 * Nothing here needs keeping alive. Planes cross now and then and leave
 * their lights as dotted lines, satellites draw a faint straight one, a
 * meteor leaves a streak; whatever happened while the shutter was open is
 * in the picture. Dragging paints with a torch: across the hills it lights
 * the trees, in the sky it writes. Developing the frame puts it on the
 * contact strip and opens the shutter on a new one.
 *
 * Everything in a frame follows from its times, so a frame is kept as two
 * numbers and the strokes painted into it. It's always night, in either theme.
 */
import {
  Field,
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
  rng,
  run,
  store,
  type Tone,
} from "./exhibit";

const SIDEREAL = 86164.0905; // s for the sky to turn once
/** How much faster than life the sky turns: an hour of it every 30 s. */
export const SKY_SPEED = 120;
const OMEGA = ((Math.PI * 2) / SIDEREAL) * SKY_SPEED;
const FIRST_OPEN = 180; // s: a first visit finds six hours of sky already on it
const FRAMES = 8; // on the contact strip
const PAINT_MAX = 1600; // points of torchlight a frame keeps
// Something crosses every twenty seconds or so (in time-lapse, they're quick).
const PLANE_SLOT = 40; // s: one chance of a plane in each
const PLANE_FOR = 6; // s to cross the frame
const SAT_SLOT = 60;
const SAT_FOR = 12;
const METEOR_SLOT = 15;

/** A stroke of torchlight: points as fractions of the frame, -1 lifting the torch. */
type Frame = { t0: number; t1: number; paint: number[] };
type Saved = {
  v: 1;
  t0: number;
  paint: number[];
  frames: Frame[];
  seen: number;
};

type Star = { u: number; a: number; v: number; tone: Tone; tw: number };

/** The same sky for everyone: a fixed seed. */
function sky(): Star[] {
  const r = rng(1729);
  const stars: Star[] = [{ u: 0.012, a: 0.4, v: 1, tone: "fg", tw: 0 }]; // the pole star
  for (let k = 0; k < 340; k++) {
    // Evenly over the area of the disc, out past the corners.
    const u = 0.03 + Math.sqrt(r()) * 1.25;
    const m = Math.pow(r(), 2.6); // most are faint
    const c = r();
    stars.push({
      u,
      a: r() * Math.PI * 2,
      v: 0.22 + m * 0.78,
      tone:
        c < 0.68
          ? "fg"
          : c < 0.8
            ? "blue"
            : c < 0.9
              ? "gold"
              : c < 0.97
                ? "orange"
                : "ember",
      tw: r() * 6,
    });
  }
  return stars;
}

export function mountStartrails(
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
    "startrails",
    [
      { on: "paint", text: "paint something on the sky with the torch" },
      { on: "develop", text: "develop the frame" },
      { on: "view", text: "look at a frame on the contact strip" },
      { on: "meteor", text: "spot a meteor crossing" },
      { on: "long", text: "develop a frame with twelve hours of sky" },
    ],
    log
  );
  const kept = store<Saved>("pvish:startrails");
  const saved = kept.load();
  const fresh = !saved || saved.v !== 1;
  const nowS = () => Date.now() / 1000;

  let t0 = fresh ? nowS() - FIRST_OPEN : saved.t0;
  let paint: number[] = fresh ? [] : (saved.paint ?? []);
  let frames: Frame[] = fresh ? [] : (saved.frames ?? []).slice(-FRAMES);
  const stars = sky();

  // ── Layout: the pole, how big the sky is, the hills ──

  let poleX = 0,
    poleY = 0,
    scale = 1;
  /** The hills' top edge, a row per column: nothing in the sky shows below it. */
  let ridge = new Int16Array(0);
  /** The strip's place: top right under the counts, or nowhere on a phone. */
  let strip = { i: 0, j: 0, w: 0, h: 0, gap: 0, n: 4, show: false };

  function layout() {
    const w = root.clientWidth;
    f.size(preview ? (w < 420 ? 3 : 4) : w < 640 ? 5 : 6);
    const { cols, rows } = f;
    poleX = cols * (preview ? 0.56 : cols < 90 ? 0.55 : 0.6);
    poleY = rows * (preview ? 0.3 : 0.32);
    scale = Math.hypot(cols, rows) * 0.62;

    navRow = preview || currentMode() === "watch" ? 0 : Math.ceil(52 / f.pitch);
    ridge = new Int16Array(cols);
    const r = rng(77);
    // On a phone the card spans the screen: the hills stand just above it.
    let base = rows * (preview ? 0.84 : 0.86);
    const intro = root.querySelector<HTMLElement>("[data-ex-intro]");
    if (intro) {
      const r = introRect(root),
        b = root.getBoundingClientRect();
      if (r.right - b.left > w * 0.6)
        base = Math.min(base, (r.top - b.top - f.oy) / f.pitch - 2);
    }
    const waves = [0, 1, 2].map(() => ({ k: 2 + r() * 5, p: r() * 6 }));
    for (let i = 0; i < cols; i++) {
      const x = i / cols;
      const hill =
        waves.reduce((s, w) => s + Math.sin(x * w.k + w.p), 0) * rows * 0.025;
      ridge[i] = Math.round(base - hill - x * rows * 0.04);
    }
    // Pines along the ridge, a triangle each.
    const pines = Math.round(cols / 7);
    for (let n = 0; n < pines; n++) {
      const c = Math.floor(r() * cols);
      const h = Math.round((preview ? 3 : 5) + r() * (preview ? 5 : 10));
      for (let i = c - Math.ceil(h / 3); i <= c + Math.ceil(h / 3); i++) {
        if (i < 0 || i >= cols) continue;
        const top = ridge[c] - h + Math.round(Math.abs(i - c) * 3);
        if (top < ridge[i]) ridge[i] = top;
      }
    }

    // Wide screens get four frames under the counts; a phone, the last two,
    // small, under its one line of counts.
    const wide = cols >= 110;
    const tw = wide ? Math.max(14, Math.round(cols * 0.11)) : 8,
      th = Math.max(7, Math.round((tw * rows) / cols));
    strip = {
      w: tw,
      h: th,
      gap: 3,
      n: wide ? 4 : 2,
      i: 0,
      j: wide ? Math.ceil(150 / f.pitch) + 2 : Math.ceil(84 / f.pitch) + 2,
      show: !preview,
    };
    built = -1;
    thumbs.clear();
    if (viewing) view(viewing.fr, viewing.until);
  }

  /** The sky: above the hills, and below the nav's line of links. */
  let navRow = 0;
  const inSky = (i: number, j: number) =>
    i >= 0 && i < f.cols && j >= navRow && j < (ridge[i] ?? 0);

  // ── The picture: the trails, cached, rebuilt every few seconds ──

  let trailV = new Float32Array(0);
  let trailT = new Uint8Array(0);
  const TONES: Tone[] = [
    "fg",
    "blue",
    "gold",
    "orange",
    "ember",
    "green",
    "teal",
  ];
  const toneAt = (t: Tone) => Math.max(0, TONES.indexOf(t));
  let built = -1;

  /**
   * Draws a frame's exposure into v/t at a scale: the trails, then what
   * crossed while it was open, then the torchlight. Used for the live
   * frame (the whole field) and for the strip's thumbnails.
   */
  function expose(
    a: number,
    b: number,
    strokes: number[],
    W: number,
    H: number,
    px: number,
    py: number,
    sc: number,
    lit: (i: number, j: number, v: number, tone: Tone) => void,
    below: (i: number, j: number) => boolean,
    /** The faintest star drawn: a thumbnail keeps to the bright ones. */
    faint = 0
  ) {
    const span = Math.min(Math.max(0, b - a) * OMEGA, Math.PI * 2);
    for (const s of stars) {
      if (s.v < faint) continue;
      const r = s.u * sc;
      const from = s.a + a * OMEGA;
      const step = Math.min(0.6 / Math.max(r, 0.5), 0.3);
      const n = Math.max(1, Math.ceil(span / step));
      // Faint stars barely register on a short exposure; every star
      // stacks a little brighter over a long one.
      const v = s.v * (0.55 + 0.25 * Math.min(1, span / 0.6));
      for (let q = 0; q <= n; q++) {
        const th = from + (span * q) / n;
        const i = Math.round(px + r * Math.cos(th)),
          j = Math.round(py - r * Math.sin(th));
        if (i < 0 || j < 0 || i >= W || j >= H || below(i, j)) continue;
        lit(i, j, v, s.tone);
      }
    }
    // Planes: their wing lights, red and green, blinking as they go.
    for (const ev of crossings(a, b)) {
      const end = Math.min(b, ev.t + ev.dur);
      const start = Math.max(a, ev.t);
      if (end <= start) continue;
      const len = Math.hypot((ev.x1 - ev.x0) * W, (ev.y1 - ev.y0) * H);
      const steps = Math.ceil(len * 1.5);
      for (let q = 0; q <= steps; q++) {
        const tt = ev.t + (ev.dur * q) / steps;
        if (tt < start || tt > end) continue;
        const x = (ev.x0 + (ev.x1 - ev.x0) * (q / steps)) * W,
          y = (ev.y0 + (ev.y1 - ev.y0) * (q / steps)) * H;
        if (ev.kind === "plane") {
          // One dotted line: the wing lights' blink, red and green in turn.
          const beat = Math.floor((q / steps) * 40);
          if (beat % 2) continue;
          const i = Math.round(x),
            j = Math.round(y);
          if (i >= 0 && j >= 0 && i < W && j < H && !below(i, j))
            lit(i, j, 0.5, beat % 4 ? "green" : "ember");
        } else if (ev.kind === "sat") {
          const i = Math.round(x),
            j = Math.round(y);
          if (i >= 0 && j >= 0 && i < W && j < H && !below(i, j))
            lit(i, j, 0.24, "fg");
        }
      }
      if (ev.kind === "meteor" && ev.t >= a && ev.t <= b) {
        const n = Math.ceil(len);
        for (let q = 0; q <= n; q++) {
          const x = (ev.x0 + (ev.x1 - ev.x0) * (q / n)) * W,
            y = (ev.y0 + (ev.y1 - ev.y0) * (q / n)) * H;
          const i = Math.round(x),
            j = Math.round(y);
          if (i >= 0 && j >= 0 && i < W && j < H && !below(i, j))
            lit(i, j, 0.35 + 0.6 * (q / n), q > n * 0.7 ? "teal" : "fg");
        }
      }
    }
    // Torchlight: in the sky a line of light, over the hills the trees lit.
    let px0 = NaN,
      py0 = NaN;
    for (let k = 0; k + 1 < strokes.length; k += 2) {
      const x = strokes[k] * W,
        y = strokes[k + 1] * H;
      if (strokes[k] < 0) {
        px0 = NaN;
        continue;
      }
      const n = Number.isNaN(px0) ? 0 : Math.ceil(Math.hypot(x - px0, y - py0));
      for (let q = 0; q <= n; q++) {
        const cx = n ? px0 + ((x - px0) * q) / n : x,
          cy = n ? py0 + ((y - py0) * q) / n : y;
        const i = Math.round(cx),
          j = Math.round(cy);
        if (!below(i, j)) {
          if (i >= 0 && j >= 0 && i < W && j < H) lit(i, j, 0.9, "gold");
        } else {
          // A pool of light on the trees, softer at its edge.
          const R = Math.max(2, Math.round(W * 0.03));
          for (let dj = -R; dj <= R; dj++)
            for (let di = -R; di <= R; di++) {
              const d = Math.hypot(di, dj) / R;
              const ii = i + di,
                jj = j + dj;
              if (d > 1 || ii < 0 || jj < 0 || ii >= W || jj >= H) continue;
              if (!below(ii, jj)) continue;
              if (hash(ii, jj, 61) > 0.75 - d * 0.4) continue; // foliage, not a wash
              lit(ii, jj, 0.22 + 0.4 * (1 - d), "gold");
            }
        }
      }
      px0 = x;
      py0 = y;
    }
  }

  type Crossing = {
    kind: "plane" | "sat" | "meteor";
    t: number;
    dur: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };
  /** What crosses the sky between two times: the same for everyone, by the clock. */
  function crossings(a: number, b: number): Crossing[] {
    const out: Crossing[] = [];
    const each = (
      slot: number,
      dur: number,
      chance: number,
      seed: number,
      make: (s: number, t: number) => Crossing | null
    ) => {
      for (
        let s = Math.floor((a - dur) / slot);
        s <= Math.floor(b / slot);
        s++
      ) {
        if (hash(s, seed, 3) > chance) continue;
        const t = s * slot + hash(s, seed, 4) * (slot - dur);
        if (t + dur < a || t > b) continue;
        const c = make(s, t);
        if (c) out.push(c);
      }
    };
    each(PLANE_SLOT, PLANE_FOR, 0.5, 11, (s, t) => {
      const left = hash(s, 11, 5) < 0.5;
      return {
        kind: "plane",
        t,
        dur: PLANE_FOR,
        x0: left ? -0.05 : 1.05,
        x1: left ? 1.05 : -0.05,
        y0: 0.1 + hash(s, 11, 6) * 0.5,
        y1: 0.1 + hash(s, 11, 7) * 0.5,
      };
    });
    each(SAT_SLOT, SAT_FOR, 0.4, 13, (s, t) => {
      const x = 0.1 + hash(s, 13, 5) * 0.8,
        y = 0.05 + hash(s, 13, 8) * 0.3;
      const ang = Math.PI * (0.15 + hash(s, 13, 6) * 0.7);
      return {
        kind: "sat",
        t,
        dur: SAT_FOR,
        x0: x,
        y0: y,
        x1: x + Math.cos(ang) * 0.35,
        y1: y + Math.sin(ang) * 0.35,
      };
    });
    each(METEOR_SLOT, 1, 0.5, 17, (s, t) => {
      const x = 0.1 + hash(s, 17, 5) * 0.8,
        y = 0.05 + hash(s, 17, 6) * 0.45;
      const ang = hash(s, 17, 7) * Math.PI * 2;
      const len = 0.04 + hash(s, 17, 8) * 0.07;
      return {
        kind: "meteor",
        t,
        dur: 1,
        x0: x,
        y0: y,
        x1: x + Math.cos(ang) * len,
        y1: y + Math.sin(ang) * len * 1.6,
      };
    });
    // A long exposure would be all aircraft: it keeps the latest few of each.
    const cap = { plane: 3, sat: 2, meteor: 8 };
    return out.sort((p, q) => q.t - p.t).filter((c) => cap[c.kind]-- > 0);
  }

  function rebuild(now: number) {
    const n = f.cols * f.rows;
    if (trailV.length !== n) {
      trailV = new Float32Array(n);
      trailT = new Uint8Array(n);
    } else {
      trailV.fill(0);
    }
    expose(
      t0,
      now,
      paint,
      f.cols,
      f.rows,
      poleX,
      poleY,
      scale,
      (i, j, v, tone) => {
        const k = j * f.cols + i;
        if (v > trailV[k]) {
          trailV[k] = v;
          trailT[k] = toneAt(tone);
        }
      },
      (i, j) => !inSky(i, j)
    );
    built = now;
  }

  /** The strip's frames, each drawn once at its own small size. */
  const thumbs = new Map<
    Frame,
    { i: number; j: number; v: number; t: number }[]
  >();
  function thumb(fr: Frame) {
    let cells = thumbs.get(fr);
    if (cells) return cells;
    const W = strip.w,
      H = strip.h;
    const sx = W / f.cols;
    const grid = new Map<
      number,
      { i: number; j: number; v: number; t: number }
    >();
    expose(
      fr.t0,
      fr.t1,
      fr.paint,
      W,
      H,
      poleX * sx,
      poleY * (H / f.rows),
      scale * sx,
      (i, j, v, tone) => {
        const k = j * W + i;
        const old = grid.get(k);
        if (!old || v > old.v) grid.set(k, { i, j, v, t: toneAt(tone) });
      },
      (i, j) => j >= (ridge[Math.floor(i / sx)] ?? 0) * (H / f.rows),
      0.5
    );
    // The hills' line, at this size.
    for (let i = 0; i < W; i++) {
      const j = Math.round((ridge[Math.floor(i / sx)] ?? 0) * (H / f.rows));
      if (j < H) grid.set(j * W + i, { i, j, v: 0.3, t: 0 });
    }
    cells = [...grid.values()];
    thumbs.set(fr, cells);
    return cells;
  }

  // ── Viewing a developed frame, full size, for a while ──

  let viewing: { fr: Frame; until: number } | null = null;
  let viewV = new Float32Array(0);
  let viewT = new Uint8Array(0);
  function view(fr: Frame, until = performance.now() / 1000 + 8) {
    const n = f.cols * f.rows;
    viewV = new Float32Array(n);
    viewT = new Uint8Array(n);
    expose(
      fr.t0,
      fr.t1,
      fr.paint,
      f.cols,
      f.rows,
      poleX,
      poleY,
      scale,
      (i, j, v, tone) => {
        const k = j * f.cols + i;
        if (v > viewV[k]) {
          viewV[k] = v;
          viewT[k] = toneAt(tone);
        }
      },
      (i, j) => !inSky(i, j)
    );
    const again = viewing?.fr === fr;
    viewing = { fr, until };
    if (again) return;
    const d = new Date(fr.t1 * 1000).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    goal.hit("view");
    log(
      `frame ${frames.indexOf(fr) + 1}: ${fmtAway((fr.t1 - fr.t0) * SKY_SPEED)} of sky, ${d}`,
      true
    );
  }

  // ── Developing: the shutter closes, the frame goes on the strip ──

  /** The shutter's curtain, 0 open to 1 shut, and back. */
  let curtain = 0;
  let closing = false;
  function develop() {
    if (closing || preview) return;
    const now = nowS();
    if (now - t0 < 8) {
      log("give it a few seconds: it’s only just opened", true);
      return;
    }
    closing = true;
    frames.push({ t0, t1: now, paint });
    frames = frames.slice(-FRAMES);
    log(
      `developed: ${fmtAway((now - t0) * SKY_SPEED)} of sky on frame ${frames.length}`,
      true
    );
    goal.hit("develop");
    if ((now - t0) * SKY_SPEED >= 12 * 3600) goal.hit("long");
  }

  // ── Catching up: nothing to do, the picture follows from the clock ──

  function catchUp(sec: number) {
    if (sec > 45 && !preview)
      log(`away ${fmtAway(sec)}: the shutter stayed open`, true);
    built = -1;
  }

  layout();
  // A preview hangs the picture worth seeing: the open exposure, unless it
  // was only just opened and there's a developed frame to show instead.
  if (preview && !fresh && nowS() - t0 < 30 && frames.length)
    view(frames[frames.length - 1], Infinity);
  if (!preview) {
    if (fresh)
      log(
        `facing north, ${fmtAway((nowS() - t0) * SKY_SPEED)} of sky on it already`,
        true
      );
    else catchUp(nowS() - (saved.seen || nowS()));
  }

  // ── The loop ──

  /** The torch, while a stroke is being painted; the strip frame under the pointer. */
  let torch: { i: number; j: number } | null = null;
  let hoverFrame = -1;
  let countsTimer = 0;
  const stillMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let meteorLive: Crossing[] = [];
  let lastMeteorCheck = nowS();

  run(
    {
      step(dt) {
        const now = nowS();
        // Growing arcs are redrawn often, so they keep up with their stars;
        // once they're whole circles, there's nothing left to grow.
        const whole = (now - t0) * OMEGA >= Math.PI * 2;
        if (built < 0 || now - built > (whole ? 3 : 0.4)) rebuild(now);
        if (closing) {
          curtain = Math.min(1, curtain + dt * 2.2);
          if (curtain >= 1) {
            closing = false;
            t0 = nowS();
            paint = [];
            built = -1;
          }
        } else curtain = Math.max(0, curtain - dt * 1.6);
        if (viewing && performance.now() / 1000 > viewing.until) viewing = null;

        // A meteor while you're watching: drawn as it happens, then it's in the picture.
        const fresh = crossings(lastMeteorCheck, now).filter(
          (c) => c.kind === "meteor" && c.t > lastMeteorCheck
        );
        if (fresh.length) {
          meteorLive.push(...fresh);
          built = -1;
          if (!preview) {
            log("a meteor!");
            goal.hit("meteor");
          }
        }
        lastMeteorCheck = now;
        meteorLive = meteorLive.filter((m) => now - m.t < 1.2);

        countsTimer -= dt;
        if (countsTimer <= 0 && !preview) {
          countsTimer = 0.5;
          const live = crossings(now - 1, now).find(
            (c) => c.kind !== "meteor" && now < c.t + c.dur
          );
          setCounts([
            [fmtAway((now - t0) * SKY_SPEED), "of sky"],
            [frames.length, frames.length === 1 ? "frame" : "frames"],
            [
              live
                ? live.kind === "plane"
                  ? "a plane"
                  : "a satellite"
                : "clear",
              live ? "crossing" : "sky",
            ],
          ]);
        }
      },

      render(t) {
        const now = nowS();
        if (viewing) {
          for (let k = 0; k < viewV.length; k++)
            if (viewV[k] > 0)
              f.put(k % f.cols, (k / f.cols) | 0, viewV[k], TONES[viewT[k]]);
        } else {
          for (let k = 0; k < trailV.length; k++)
            if (trailV[k] > 0)
              f.put(
                k % f.cols,
                (k / f.cols) | 0,
                trailV[k] * 0.82,
                TONES[trailT[k]]
              );
          // The stars where they are now, a little brighter, twinkling.
          for (const s of stars) {
            if (s.v < 0.3) continue;
            const r = s.u * scale,
              th = s.a + now * OMEGA;
            const i = Math.round(poleX + r * Math.cos(th)),
              j = Math.round(poleY - r * Math.sin(th));
            if (!inSky(i, j)) continue;
            const tw = stillMotion
              ? 1
              : 0.82 + 0.18 * Math.sin(t * 2.3 + s.tw * 7);
            f.put(i, j, Math.min(1, s.v * tw + 0.1), s.tone);
          }
          // A plane or a satellite crossing right now: its lights where they are.
          for (const c of crossings(now - 1, now)) {
            if (c.kind === "meteor" || now > c.t + c.dur || now < c.t) continue;
            const q = (now - c.t) / c.dur;
            const i = Math.round((c.x0 + (c.x1 - c.x0) * q) * f.cols),
              j = Math.round((c.y0 + (c.y1 - c.y0) * q) * f.rows);
            if (!inSky(i, j)) continue;
            if (c.kind === "plane") {
              const blink = Math.floor(t * 2.3) % 5 === 0;
              f.put(i, j, blink ? 1 : 0.5, "fg");
              f.put(i, j - 1, 0.9, "ember");
              f.put(i, j + 1, 0.9, "green");
            } else f.put(i, j, 0.7, "fg");
          }
          for (const m of meteorLive) {
            const age = now - m.t;
            const n = Math.ceil(
              Math.hypot((m.x1 - m.x0) * f.cols, (m.y1 - m.y0) * f.rows)
            );
            for (let q = 0; q <= n; q++) {
              const i = Math.round((m.x0 + ((m.x1 - m.x0) * q) / n) * f.cols),
                j = Math.round((m.y0 + ((m.y1 - m.y0) * q) / n) * f.rows);
              if (inSky(i, j))
                f.put(
                  i,
                  j,
                  Math.max(0, 1 - age) * (0.4 + (q / n) * 0.6),
                  "teal"
                );
            }
          }
        }
        // The hills' top edge, faint: where the sky stops.
        // The hills: a faint body under a brighter edge, a little skyglow on the trees.
        for (let i = 0; i < f.cols; i++) {
          f.put(i, ridge[i], 0.24);
          for (let j = ridge[i] + 1; j < f.rows; j++) {
            const depth = (j - ridge[i]) / 6;
            if (hash(i, j, 71) < 0.5 - Math.min(0.3, depth * 0.1))
              f.put(i, j, 0.1 / (1 + depth * 0.3));
          }
        }
        // The torch, while it's on.
        if (torch) {
          const i = Math.round(torch.i),
            j = Math.round(torch.j);
          f.put(i, j, 1, "gold", 1);
        }

        // The shutter: two blades meeting in the middle, like a leaf shutter seen square.
        if (curtain > 0.001) {
          const half = Math.ceil((f.rows / 2) * curtain);
          for (let j = 0; j < half; j++)
            for (let i = 0; i < f.cols; i++) {
              const edge = j === half - 1 ? 0.5 : 0.14;
              f.put(i, j, edge, "fg", 1);
              f.put(i, f.rows - 1 - j, edge, "fg", 1);
            }
        }

        // The contact strip: film with sprocket holes, a frame in each gap.
        if (strip.show && frames.length) {
          const { w, h, gap } = strip;
          const shown = frames.slice(-strip.n);
          const L = f.cols - 3 - shown.length * (w + gap) + gap;
          const T = strip.j;
          for (let i = L - 2; i <= f.cols - 2; i++) {
            f.put(i, T - 2, 0.3);
            f.put(i, T + h + 1, 0.3);
            if ((i - L) % 3 === 0) {
              f.put(i, T - 2, 0.06);
              f.put(i, T + h + 1, 0.06);
            }
          }
          shown.forEach((fr, n) => {
            const x = L + n * (w + gap);
            const hot = hoverFrame === frames.indexOf(fr);
            for (let i = -1; i <= w; i++) {
              f.put(x + i, T - 1, hot ? 0.5 : 0.22);
              f.put(x + i, T + h, hot ? 0.5 : 0.22);
            }
            for (let j = 0; j < h; j++) {
              f.put(x - 1, T + j, hot ? 0.5 : 0.22);
              f.put(x + w, T + j, hot ? 0.5 : 0.22);
            }
            for (const c of thumb(fr))
              f.put(x + c.i, T + c.j, c.v * 0.85, TONES[c.t]);
          });
        }
        f.render();
      },

      catchUp,

      save() {
        if (preview) return;
        kept.save({
          v: 1,
          t0,
          paint,
          frames,
          seen: nowS(),
        });
      },
    },
    { preview, el: root }
  );

  if (preview) {
    new ResizeObserver(() => layout()).observe(root);
    onTheme(() => {
      f.readColors();
      f.paintGround();
    });
    return;
  }

  // ── Input: a torch to paint with, the strip to look at ──

  const frameAt = (i: number, j: number) => {
    if (!strip.show || !frames.length) return -1;
    const shown = frames.slice(-strip.n);
    const L = f.cols - 3 - shown.length * (strip.w + strip.gap) + strip.gap;
    if (j < strip.j - 1 || j > strip.j + strip.h) return -1;
    const n = Math.floor((i - L + 1) / (strip.w + strip.gap));
    if (n < 0 || n >= shown.length) return -1;
    return frames.length - shown.length + n;
  };
  const addPoint = (i: number, j: number) => {
    if (paint.length / 2 >= PAINT_MAX) {
      if (paint.length / 2 === PAINT_MAX)
        log("the torch is spent for this frame: develop it");
      return false;
    }
    paint.push(i / f.cols, j / f.rows);
    built = -1;
    return true;
  };
  let painted = 0;

  drag(f, {
    down(x, y) {
      const { i, j } = f.cellAt(x, y);
      const fr = frameAt(i, j);
      if (fr >= 0) {
        view(frames[fr]);
        return;
      }
      if (viewing) {
        viewing = null;
        return;
      }
      torch = { i, j };
      painted = 0;
      if (addPoint(i, j)) painted++;
    },
    move(x, y, pressed) {
      const { i, j } = f.cellAt(x, y);
      hoverFrame = frameAt(i, j);
      f.canvas.style.cursor = hoverFrame >= 0 ? "zoom-in" : "crosshair";
      if (!pressed || !torch) return;
      if (Math.hypot(i - torch.i, j - torch.j) < 1) return;
      torch = { i, j };
      if (addPoint(i, j)) painted++;
    },
    up() {
      if (!torch) return;
      if (painted > 4) goal.hit("paint");
      paint.push(-1, -1);
      torch = null;
      if (painted > 2)
        log(
          painted > 40
            ? "painted with light: it’s in the frame now"
            : "a stroke of torchlight",
          true
        );
    },
    leave() {
      hoverFrame = -1;
    },
  });

  root.addEventListener("click", (e) => {
    const action = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-action]"
    )?.dataset.action;
    if (action === "develop") develop();
  });

  new ResizeObserver(() => layout()).observe(root);
  onMode(() => layout());
  document.fonts?.ready.then(() => layout());
  onTheme(() => {
    f.readColors();
    f.paintGround();
  });
}
