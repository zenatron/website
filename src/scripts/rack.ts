/**
 * The rack: the homelab, drawn in the site's cells, running the services
 * the home page's mesh lists. A patch panel and a switch with their
 * cables, the lab's router, the server (six drive bays, three fans, and a
 * 3×4 grid of its services, lit by how busy each is at this hour in
 * Hartford), and a UPS under it all.
 *
 * It keeps running while the page is closed, and it needs looking after:
 * dust builds up in the fans and the temperature climbs with it; now and
 * then a drive starts failing. A can of air blows the fans clean; the
 * failing drive pulls out of its bay, the spare on the floor goes in, and
 * the array rebuilds. Let it clog right up and it overheats and reboots.
 */
import { PEERS } from "@/data/tailnet";
import { SITE } from "@/data/site";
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
  type Tone,
} from "./exhibit";

// The rack, in cells: rails three wide each side, forty inside, U four rows.
const RW = 46;
const IX = 3; // where the inside starts
const IW = 40;
const Y = {
  patch: 2,
  sw: 6,
  router: 10,
  blank: 14,
  server: 18, // five U
  ups: 38,
  bottom: 46,
  feet: 48,
  floor: 49,
};
const BAYS = 6;
const bayX = (k: number) => IX + 3 + k * 6;
const BAY_Y = 20;
const BAY_H = 8;
const FAN = (k: number) => ({ x: IX + 6 + k * 8, y: 32 });
const TILE = (n: number) => ({
  x: IX + 28 + (n % 4) * 3,
  y: 29 + Math.floor(n / 4) * 3,
});
const PORTS = 12;
const portX = (k: number) => IX + 3 + k * 3;

const DUST_FOR = 240; // s for a clean fan to clog: you can watch it creep
const REBUILD = 45; // s
const SPARE_AFTER = 25; // s for a new spare to turn up
const FIRST_FAIL = 12; // s into a visit
/** Between one drive failing and the next, s. */
const FAIL_EVERY = [60, 120];
const COOK = 20; // s fully clogged before it shuts down
const CABLE_HUES: Tone[] = [
  "violet",
  "blue",
  "green",
  "gold",
  "teal",
  "rose",
  "orange",
  "blue",
  "ember",
];

type Drive = { st: "ok" | "failing" | "empty"; since: number };
type Saved = {
  v: 1;
  boot: number;
  dust: number[];
  drives: Drive[];
  spare: number; // when the spare arrives (or arrived)
  nextFail: number;
  rebuild: { bay: number; left: number } | null;
  hot: number; // s spent clogged
  seen: number;
};

/** The server's services, in the mesh's own order and colours. */
const SERVICES = PEERS.filter(
  (p) => p.kind === "service" && p.host === "homelab"
);

export function mountRack(root: HTMLElement, opts: { preview?: boolean } = {}) {
  const preview = !!opts.preview;
  const f = new Field(root);
  const log = logger(
    root.querySelector<HTMLElement>("[data-ex-log]"),
    root.querySelector<HTMLElement>("[data-ex-announce]")
  );
  const setCounts = counts(root.querySelector<HTMLElement>("[data-ex-stats]"));
  const goal = goals(
    root,
    "rack",
    [
      { on: "clean", text: "blow the dust out till the fans are clean" },
      { on: "restart", text: "restart a service" },
      { on: "out", text: "pull the failing disk and bin it" },
      { on: "swap", text: "slot the spare into the empty bay" },
      { on: "rebuilt", text: "see the array rebuilt and healthy" },
    ],
    log
  );
  const kept = store<Saved>("pvish:rack");
  const saved = kept.load();
  const fresh = !saved || saved.v !== 1;
  const nowS = () => Date.now() / 1000;
  const start = nowS();

  let boot = fresh ? start - 3 * 86400 - 3600 * 5 : saved.boot;
  let dust = fresh ? [0.42, 0.55, 0.38] : saved.dust.map((d) => clamp(d, 0, 1));
  let drives: Drive[] = fresh
    ? Array.from({ length: BAYS }, (_, k) => ({
        st: "ok" as const,
        since: start - (300 + k * 97) * 86400,
      }))
    : saved.drives;
  let spare = fresh ? 0 : saved.spare;
  // Something to do soon after arriving, whatever was saved.
  let nextFail = Math.min(
    fresh ? Infinity : saved.nextFail,
    start + FIRST_FAIL
  );
  let rebuild = fresh ? null : saved.rebuild;
  let hot = fresh ? 0 : saved.hot || 0;

  // ── The hour in Hartford, and how busy each service is at it ──

  const hourFmt = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
    timeZone: SITE.timezone,
  });
  const hourNow = () => {
    const p = hourFmt.formatToParts(new Date());
    const h = Number(p.find((x) => x.type === "hour")?.value ?? 0);
    const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
    return h + m / 60;
  };
  let hour = hourNow();
  const between = (a: number, b: number) =>
    a <= b ? hour >= a && hour < b : hour >= a || hour < b;
  /** A burst now and then: on for a few seconds in some windows of the clock. */
  const burst = (k: number, every: number, chance: number) =>
    hash(Math.floor(nowS() / every), k, 9) < chance ? 1 : 0;
  function load(name: string, k: number) {
    switch (name) {
      case "jellyfin":
        return between(19, 24) ? 0.75 : between(12, 19) ? 0.2 : 0.06;
      case "nextcloud":
        return between(9, 18) ? 0.45 : 0.12;
      case "adguard":
        return 0.3 + 0.2 * burst(k, 2, 0.5);
      case "openwebui":
        return 0.1 + 0.8 * burst(k, 6, between(9, 23) ? 0.25 : 0.05);
      case "karakeep":
        return 0.08 + 0.5 * burst(k, 9, 0.12);
      case "n8n": {
        const m = (hour * 60) % 30;
        return m < 1.5 ? 0.9 : 0.08;
      }
      case "pocket-id":
        return 0.05 + 0.7 * burst(k, 5, between(7, 10) ? 0.3 : 0.05);
      case "mattermost":
        return between(9, 18) ? 0.35 : 0.1;
      case "ledger":
        return 0.06 + 0.4 * burst(k, 11, 0.06);
      default:
        return 0.2;
    }
  }
  let loads = SERVICES.map(() => 0);
  const busy = () =>
    loads.reduce((a, b) => a + b, 0) / Math.max(1, loads.length);
  const caddyLoad = () =>
    clamp(
      SERVICES.reduce((a, s, k) => a + (s.proxied ? loads[k] : 0), 0) * 0.45,
      0.08,
      1
    );

  const avgDust = () => dust.reduce((a, b) => a + b, 0) / dust.length;
  const temp = () => 29 + 30 * avgDust() + 8 * busy();
  const arrayState = () =>
    rebuild
      ? `rebuilding ${Math.round((1 - rebuild.left / REBUILD) * 100)}%`
      : drives.some((d) => d.st !== "ok")
        ? "degraded"
        : "healthy";

  // ── Layout ──

  let baseCol = 0,
    baseRow = 0;
  const col = (x: number) => baseCol + x;
  const row = (y: number) => baseRow + y;

  function layout() {
    const w = root.clientWidth,
      h = root.clientHeight;
    const needW = RW + 32,
      needH = Y.floor + 4;
    if (preview) {
      f.size(
        Math.max(
          3,
          Math.min(6, Math.floor(Math.min(w / (RW + 26), h / (needH + 2))))
        )
      );
      baseCol = Math.round((f.cols - RW) / 2);
      baseRow = Math.round((f.rows - needH) / 2) + 1;
      return;
    }
    const base = root.getBoundingClientRect();
    const intro = introRect(root);
    const introRight = intro.right - base.left,
      introTop = intro.top - base.top;
    const sidePitch = Math.min(
      9,
      Math.floor(Math.min((w - introRight - 24) / needW, (h - 96) / needH))
    );
    const stackPitch = Math.min(
      9,
      Math.floor(Math.min((w - 8) / needW, (introTop - 76) / needH))
    );
    const side = sidePitch >= stackPitch;
    f.size(Math.max(4, side ? sidePitch : stackPitch));
    const p = f.pitch;
    if (side) {
      const cx = clamp(
        w / 2,
        introRight + (needW / 2) * p,
        w - (needW / 2) * p
      );
      baseCol = Math.round((cx - f.ox) / p - RW / 2);
      baseRow = Math.max(Math.ceil(80 / p), Math.round((f.rows - needH) / 2));
    } else {
      baseCol = Math.round((f.cols - RW) / 2);
      const bottomRow = Math.floor((introTop - f.oy) / p) - 1;
      baseRow = Math.max(
        Math.ceil(64 / p),
        bottomRow -
          needH -
          Math.max(0, Math.floor((bottomRow - needH - 70 / p) / 3))
      );
    }
  }

  // ── Tools: the can of air and the spare drive, on the floor ──

  type Tool = { x: number; y: number; rx: number; ry: number; held: boolean };
  const can: Tool & { spraying: boolean } = {
    x: -12,
    y: Y.floor - 1,
    rx: -12,
    ry: Y.floor - 1,
    held: false,
    spraying: false,
  };
  const tray: Tool & { from: number; dead: boolean } = {
    x: RW + 6,
    y: Y.floor - 1,
    rx: RW + 6,
    ry: Y.floor - 1,
    held: false,
    from: -1,
    dead: false,
  };
  const glide = (t: Tool, dt: number) => {
    const k = Math.min(1, dt * 7);
    t.x += (t.rx - t.x) * k;
    t.y += (t.ry - t.y) * k;
  };
  /** Dead drives on their way to the bin: falling, then fading. */
  const binned: { x: number; y: number; vy: number; age: number }[] = [];
  const puffs: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
  }[] = [];
  const restarting = SERVICES.map(() => 0);
  let spin = 0;

  // ── What happens over time, watched or not ──

  function fail(now: number) {
    const ok = drives
      .map((d, k) => (d.st === "ok" ? k : -1))
      .filter((k) => k >= 0);
    if (!ok.length || rebuild || drives.some((d) => d.st === "failing")) {
      nextFail = now + FAIL_EVERY[0];
      return;
    }
    const k = ok[Math.floor(hash(Math.floor(now), 3, 1) * ok.length)];
    drives[k] = { st: "failing", since: now };
    nextFail =
      now + FAIL_EVERY[0] + Math.random() * (FAIL_EVERY[1] - FAIL_EVERY[0]);
    if (!preview)
      log(`disk ${k + 1} is failing: SMART reports reallocated sectors`, true);
  }

  function catchUp(sec: number) {
    const now = nowS();
    const was = avgDust();
    dust = dust.map((d, k) =>
      clamp(d + (sec / DUST_FOR) * (0.85 + k * 0.15), 0, 1)
    );
    const bits: string[] = [];
    if (now >= nextFail && !drives.some((d) => d.st === "failing")) {
      fail(now);
      bits.push("a disk started failing");
    }
    if (rebuild) {
      rebuild = null;
      bits.push("the rebuild finished");
    }
    // Clogged for long enough while away: it cooked and rebooted.
    if (avgDust() > 0.92) {
      const clogFrom = Math.max(
        0,
        ((0.92 - was) / Math.max(1e-6, avgDust() - was)) * sec
      );
      if (sec - clogFrom > COOK) {
        boot = now - (sec - clogFrom - COOK) * 0.5;
        bits.push("it overheated and rebooted");
      }
    }
    if (sec > 45 && !preview)
      log(
        `away ${fmtAway(sec)}${bits.length ? `: ${bits.join(", ")}` : ""}`,
        true
      );
  }

  layout();
  if (!preview) {
    if (fresh)
      log(
        `up ${fmtAway(start - boot)}: unraid, ${SERVICES.length} services`,
        true
      );
    else catchUp(start - (saved.seen || start));
  }

  // ── The loop ──

  let countsTimer = 0;
  let hourTimer = 0;
  let warnedHot = false;
  let held: "can" | "tray" | null = null;
  let grab = { dx: 0, dy: 0 };
  let pointer = { x: 0, y: 0 };
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  run(
    {
      step(dt) {
        const now = nowS();
        hourTimer -= dt;
        if (hourTimer <= 0) {
          hourTimer = 1;
          hour = hourNow();
        }
        loads = SERVICES.map((s, k) =>
          restarting[k] > 0
            ? 0
            : s.name === "caddy"
              ? caddyLoad()
              : load(s.name, k)
        );
        for (let k = 0; k < restarting.length; k++)
          restarting[k] = Math.max(0, restarting[k] - dt);

        dust = dust.map((d, k) =>
          clamp(d + (dt / DUST_FOR) * (0.85 + k * 0.15), 0, 1)
        );
        const T = temp();
        spin += dt * (2 + T / 12) * (still ? 0 : 1);
        if (T > 52 && !warnedHot) {
          warnedHot = true;
          if (!preview)
            log(
              `it’s running hot: ${Math.round(T)}°C. the fans are clogged`,
              true
            );
        } else if (T < 46) warnedHot = false;
        if (avgDust() > 0.97) {
          hot += dt;
          if (hot > COOK) {
            hot = 0;
            boot = now;
            if (!preview) log("thermal shutdown… rebooting", true);
          }
        } else hot = Math.max(0, hot - dt);

        if (now >= nextFail) fail(now);
        if (rebuild) {
          rebuild.left -= dt;
          if (rebuild.left <= 0) {
            rebuild = null;
            if (!preview) {
              log("parity rebuilt: the array’s healthy", true);
              goal.hit("rebuilt");
            }
          }
        }
        if (spare > 0 && now >= spare && spare > now - dt - 0.01 && !preview)
          log("a new spare drive arrived", true);

        // The can blows the fans clean around its nozzle, in a cloud of dust.
        if (can.held) {
          const nx = can.x + 6,
            ny = can.y - 7;
          can.spraying = true;
          dust = dust.map((d, k) => {
            const c = FAN(k);
            const near = Math.hypot(nx - c.x, ny - c.y) < 6;
            if (near && d > 0) {
              if (Math.random() < dt * 30 * d)
                puffs.push({
                  x: c.x + (Math.random() - 0.5) * 6,
                  y: c.y + (Math.random() - 0.5) * 6,
                  vx: 4 + Math.random() * 10,
                  vy: -2 - Math.random() * 6,
                  life: 1.2,
                });
              return Math.max(0, d - dt * 0.35);
            }
            return d;
          });
          if (Math.random() < dt * 25)
            puffs.push({
              x: nx + 1,
              y: ny,
              vx: 10 + Math.random() * 6,
              vy: (Math.random() - 0.5) * 3,
              life: 0.4,
            });
        } else {
          can.spraying = false;
          glide(can, dt);
        }
        if (!tray.held) glide(tray, dt);
        for (let k = puffs.length - 1; k >= 0; k--) {
          const p = puffs[k];
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += 3 * dt;
          p.life -= dt;
          if (p.life <= 0) puffs.splice(k, 1);
        }
        for (let k = binned.length - 1; k >= 0; k--) {
          const b = binned[k];
          b.vy += 60 * dt;
          b.y = Math.min(Y.floor - 1, b.y + b.vy * dt);
          if (b.y >= Y.floor - 1) b.age += dt;
          if (b.age > 2.5) binned.splice(k, 1);
        }

        countsTimer -= dt;
        if (countsTimer <= 0 && !preview) {
          countsTimer = 0.5;
          setCounts([
            [fmtAway(now - boot), "up"],
            [`${Math.round(T)}°C`, "inside"],
            [arrayState(), "array"],
            [`${Math.round(avgDust() * 100)}%`, "dust"],
          ]);
        }
      },

      render(t) {
        const now = nowS();
        const put = (
          x: number,
          y: number,
          v: number,
          tone: Tone = "fg",
          layer = 0
        ) => f.put(col(Math.round(x)), row(Math.round(y)), v, tone, layer);
        const top = (x: number, y: number, v: number, tone: Tone = "fg") =>
          put(x, y, v, tone, 1);
        const blink = (rate: number, k: number, duty = 0.5) =>
          still ? 1 : hash(Math.floor(t * rate), k, 2) < duty ? 1 : 0;
        // A unit's faceplate: dark, with a lit top edge and ends, so each
        // reads apart from the next and what's on it stands out.
        const face = (y0: number, rows: number, v = 0.2) => {
          for (let y = y0; y < y0 + rows; y++)
            for (let x = IX; x < IX + IW; x++) {
              const edge = y === y0 || x === IX || x === IX + IW - 1;
              put(x, y, edge ? v + 0.14 : 0.06);
            }
        };

        // The floor and the rack's frame: rails with their holes, top, bottom, feet.
        for (let x = -18; x <= RW + 18; x++)
          if (x % 2 === 0)
            put(x, Y.floor, 0.16 * (1 - Math.abs(x - RW / 2) / (RW / 2 + 22)));
        for (let y = 0; y < Y.feet; y++)
          for (const x of [0, 1, 2, RW - 3, RW - 2, RW - 1]) {
            const hole =
              (x === 1 || x === RW - 2) && y % 4 === 2 && y > 1 && y < Y.bottom;
            if (!hole) put(x, y, x === 0 || x === RW - 1 ? 0.5 : 0.36);
          }
        for (let x = 0; x < RW; x++) {
          put(x, 0, 0.55);
          put(x, 1, 0.38);
          put(x, Y.bottom, 0.42);
          put(x, Y.bottom + 1, 0.5);
        }
        for (const x of [1, 2, RW - 3, RW - 2]) put(x, Y.feet, 0.5);

        // Patch panel, its cables, the switch under it.
        face(Y.patch, 4, 0.2);
        face(Y.sw, 4, 0.24);
        for (let k = 0; k < PORTS; k++) {
          const x = portX(k);
          const wired = k < 9;
          // The ports are holes: unlit, with their frame around them.
          put(x - 1, Y.patch + 2, 0.32);
          put(x + 1, Y.patch + 2, 0.32);
          put(x - 1, Y.sw + 2, 0.36);
          put(x + 1, Y.sw + 2, 0.36);
          if (wired) {
            const hue = CABLE_HUES[k];
            for (let y = Y.patch + 2; y <= Y.sw + 2; y++)
              put(x, y, y === Y.patch + 2 || y === Y.sw + 2 ? 0.9 : 0.7, hue);
            // Link light: on, and flickering with traffic.
            const on = blink(6 + busy() * 20, k, 0.35 + busy());
            put(x + 1, Y.sw + 1, on ? 0.95 : 0.35, k % 3 ? "green" : "gold");
          } else {
            put(x, Y.patch + 2, 0.02);
            put(x, Y.sw + 2, 0.02);
          }
        }
        for (let x = IX + 1; x < IX + 38; x += 4) put(x, Y.patch + 1, 0.12); // labels

        // The router: power, the WAN light, its uplink down into the switch.
        face(Y.router, 4, 0.22);
        put(IX + 2, Y.router + 2, 0.9, "green");
        put(IX + 4, Y.router + 2, blink(5, 77, 0.6) ? 0.95 : 0.3, "teal");
        for (let k = 0; k < 4; k++) {
          const x = IX + 28 + k * 3;
          put(x - 1, Y.router + 2, 0.36);
          put(x + 1, Y.router + 2, 0.36);
          if (k === 0) put(x, Y.router + 2, 0.9, "blue");
          else put(x, Y.router + 2, 0.02);
        }
        for (let y = Y.sw + 3; y < Y.router + 2; y++)
          put(IX + 28, y, 0.7, "blue");

        // A blank panel, vented.
        face(Y.blank, 4, 0.16);
        for (let x = IX + 4; x < IX + IW - 4; x++)
          if (x % 3 !== 0) {
            put(x, Y.blank + 1, 0.06);
            put(x, Y.blank + 2, 0.28);
          }

        // The server.
        face(Y.server, 20, 0.24);
        for (let y = Y.server + 2; y < Y.server + 18; y++) {
          put(IX, y, 0.55); // handles
          put(IX + IW - 1, y, 0.55);
        }
        // Drive bays.
        for (let k = 0; k < BAYS; k++) {
          const x = bayX(k),
            d = drives[k];
          if (d.st === "empty" || (tray.held && tray.from === k)) {
            for (let y = BAY_Y; y < BAY_Y + BAY_H; y++)
              for (let i = 0; i < 5; i++) put(x + i, y, 0.04);
            continue;
          }
          drawTray(x, BAY_Y, d.st === "failing", k, put, t);
        }
        // Fans: a ring, three blades turning, dust in the grille.
        for (let k = 0; k < 3; k++) {
          const c = FAN(k);
          for (let y = -3; y <= 3; y++)
            for (let x = -3; x <= 3; x++) {
              const r = Math.hypot(x, y);
              if (r > 3.4) continue;
              if (r > 2.5) put(c.x + x, c.y + y, 0.48);
              else put(c.x + x, c.y + y, 0.08);
            }
          for (let m = 0; m < 3; m++) {
            const a = spin * (1 - dust[k] * 0.6) + k + (m * Math.PI * 2) / 3;
            for (const r of [1, 2])
              put(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, 0.55);
          }
          put(c.x, c.y, 0.6);
          // Dust: grey fluff over the grille, thicker as it builds.
          for (let y = -3; y <= 3; y++)
            for (let x = -3; x <= 3; x++) {
              if (Math.hypot(x, y) > 3.4) continue;
              if (hash(c.x + x, c.y + y, 40 + k) < dust[k] * 0.85)
                top(c.x + x, c.y + y, 0.22 + hash(x, y, 41 + k) * 0.22);
            }
        }
        // Services: the 3×4 grid, each tile in its colour, lit by how busy it is.
        for (let n = 0; n < 12; n++) {
          const p = TILE(n);
          const s = SERVICES[n - 1];
          let v = 0.06,
            tone: Tone = "fg";
          if (n === 0) {
            v = 0.7;
            tone = "fg";
          } else if (s) {
            tone = (s.hue ?? "fg") as Tone;
            const k = n - 1;
            if (restarting[k] > 0)
              v = restarting[k] < 1 ? (blink(8, k) ? 0.8 : 0.1) : 0.05;
            else {
              const flick = still ? 1 : 0.85 + 0.15 * Math.sin(t * (3 + k) + k);
              v = (0.3 + 0.65 * loads[k]) * flick;
            }
          }
          for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ])
            put(p.x + dx, p.y + dy, v, tone);
        }
        // Power and status lights, top right of the server.
        put(IX + IW - 4, Y.server + 1, 0.9, "green");
        put(
          IX + IW - 6,
          Y.server + 1,
          drives.some((d) => d.st === "failing")
            ? blink(3, 5)
              ? 0.95
              : 0.2
            : 0.15,
          "ember"
        );

        // The UPS: a little screen with the load on it, battery lights.
        face(Y.ups, 8, 0.22);
        for (let y = Y.ups + 2; y <= Y.ups + 5; y++)
          for (let x = IX + 3; x <= IX + 15; x++) put(x, y, 0.16, "teal");
        const bar = Math.round(11 * clamp(0.2 + busy() * 0.9, 0, 1));
        for (let x = 0; x < bar; x++) put(IX + 4 + x, Y.ups + 4, 0.85, "teal");
        put(IX + 4, Y.ups + 3, 0.7, "teal");
        put(IX + 5, Y.ups + 3, 0.7, "teal");
        for (let k = 0; k < 4; k++)
          put(IX + 28 + k * 2, Y.ups + 3, 0.85, "green");
        put(IX + IW - 4, Y.ups + 3, 0.8, "fg");
        for (let x = IX + 18; x < IX + 26; x++)
          if (x % 2) put(x, Y.ups + 6, 0.3);

        // The can of air: a can with a red straw, spraying while it's held.
        {
          const X = Math.round(can.x),
            B = Math.round(can.y);
          for (let y = 0; y < 6; y++)
            for (let x = 0; x < 3; x++)
              top(X + x, B - y, y === 2 ? 0.45 : 0.8, y === 2 ? "fg" : "teal");
          top(X + 1, B - 6, 0.7);
          top(X + 1, B - 7, 0.8);
          for (let x = 2; x <= 6; x++) top(X + x, B - 7, 0.85, "ember");
        }
        // The spare (or the drive being carried).
        if (spare <= now || tray.held) {
          const fade = tray.held ? 1 : clamp((now - spare) / 1.2, 0, 1);
          if (fade > 0)
            drawTray(
              Math.round(tray.x),
              Math.round(tray.y) - BAY_H + 1,
              tray.dead,
              99,
              (x, y, v, tone) => top(x, y, v * fade, tone),
              t
            );
        }
        // Carrying a dead drive out: the spare stays where it is.
        if (tray.held && tray.dead && spare <= now)
          drawTray(
            tray.rx,
            tray.ry - BAY_H + 1,
            false,
            99,
            (x, y, v, tone) => top(x, y, v, tone),
            t
          );
        for (const b of binned)
          drawTray(
            Math.round(b.x),
            Math.round(b.y) - BAY_H + 1,
            true,
            98,
            (x, y, v, tone) =>
              top(x, y, v * Math.max(0, 1 - b.age / 2.5), tone),
            t
          );
        for (const p of puffs) top(p.x, p.y, Math.min(0.5, p.life * 0.6));

        // While dragging: the empty bay the drive would go into.
        if (tray.held) {
          const k = bayUnder(pointer.x, pointer.y);
          if (k >= 0 && drives[k].st === "empty")
            for (let y = BAY_Y; y < BAY_Y + BAY_H; y++) {
              put(bayX(k) - 1, y, 0.6, "gold");
              put(bayX(k) + 5, y, 0.6, "gold");
            }
        }
        f.render();
      },

      catchUp,

      save() {
        if (preview) return;
        kept.save({
          v: 1,
          boot,
          dust,
          drives,
          spare,
          nextFail,
          rebuild,
          hot,
          seen: nowS(),
        });
      },
    },
    { preview, el: root }
  );

  /** A drive in its caddy: a frame, a grille, its light at the top. */
  function drawTray(
    x: number,
    y: number,
    dead: boolean,
    k: number,
    put: (x: number, y: number, v: number, tone?: Tone) => void,
    t: number
  ) {
    for (let j = 0; j < BAY_H; j++)
      for (let i = 0; i < 5; i++) {
        const edge = i === 0 || i === 4 || j === 0 || j === BAY_H - 1;
        put(x + i, y + j, edge ? 0.5 : j % 2 ? 0.18 : 0.3);
      }
    put(x + 1, y + BAY_H - 2, 0.7); // the latch
    put(x + 2, y + BAY_H - 2, 0.7);
    let v = 0.25,
      tone: Tone = "green";
    if (dead) {
      tone = "ember";
      v = still || Math.floor(t * 3) % 2 ? 0.95 : 0.2;
    } else if (rebuild && k === rebuild.bay) {
      tone = "gold";
      v = 0.5 + 0.45 * Math.sin(t * 8);
    } else if (k < BAYS) {
      v =
        hash(Math.floor(t * (4 + busy() * 16)), k, 6) < 0.25 + busy()
          ? 0.95
          : 0.35;
    }
    put(x + 3, y + 1, v, tone);
  }

  const toRack = (px: number, py: number) => {
    const { i, j } = f.cellAt(px, py);
    return { x: i - baseCol, y: j - baseRow };
  };
  function bayUnder(x: number, y: number) {
    if (y < BAY_Y - 1 || y > BAY_Y + BAY_H) return -1;
    for (let k = 0; k < BAYS; k++)
      if (x >= bayX(k) - 1 && x <= bayX(k) + 5) return k;
    return -1;
  }
  const tileUnder = (x: number, y: number) => {
    for (let n = 1; n < 12; n++) {
      const p = TILE(n);
      if (
        (y === p.y || y === p.y + 1) &&
        (x === p.x || x === p.x + 1) &&
        SERVICES[n - 1]
      )
        return n - 1;
    }
    return -1;
  };
  const onCan = (x: number, y: number) =>
    x >= can.x - 1 && x <= can.x + 7 && y >= can.y - 8 && y <= can.y + 1;
  const onTray = (x: number, y: number) =>
    spare <= nowS() &&
    !tray.held &&
    x >= tray.x - 1 &&
    x <= tray.x + 5 &&
    y >= tray.y - BAY_H &&
    y <= tray.y + 1;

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
      const p = toRack(px, py);
      pointer = p;
      if (onCan(p.x, p.y)) {
        held = "can";
        can.held = true;
        grab = { dx: can.x - p.x, dy: can.y - p.y };
        log("psst");
        return;
      }
      if (onTray(p.x, p.y)) {
        held = "tray";
        tray.held = true;
        tray.dead = false;
        tray.from = -1;
        grab = { dx: tray.x - p.x, dy: tray.y - p.y };
        return;
      }
      const k = bayUnder(p.x, p.y);
      if (k >= 0) {
        const d = drives[k];
        if (d.st === "failing") {
          held = "tray";
          tray.held = true;
          tray.dead = true;
          tray.from = k;
          tray.x = bayX(k);
          tray.y = BAY_Y + BAY_H - 1;
          grab = { dx: tray.x - p.x, dy: tray.y - p.y };
          log(`disk ${k + 1} out`, true);
        } else if (d.st === "ok")
          log(
            `disk ${k + 1}: healthy, ${Math.floor((nowS() - d.since) / 86400)} days on`,
            true
          );
        else log(`bay ${k + 1} is empty: the spare’s on the floor`, true);
        return;
      }
      const s = tileUnder(p.x, p.y);
      if (s >= 0) {
        restarting[s] = 2.2;
        log(`docker restart ${SERVICES[s].name}`, true);
        goal.hit("restart");
      }
    },
    move(px, py) {
      const p = toRack(px, py);
      pointer = p;
      if (held === "can") {
        can.x = p.x + grab.dx;
        can.y = p.y + grab.dy;
      } else if (held === "tray") {
        tray.x = p.x + grab.dx;
        tray.y = p.y + grab.dy;
      }
      f.canvas.style.cursor = held
        ? "grabbing"
        : onCan(p.x, p.y) ||
            onTray(p.x, p.y) ||
            (bayUnder(p.x, p.y) >= 0 &&
              drives[bayUnder(p.x, p.y)].st === "failing")
          ? "grab"
          : tileUnder(p.x, p.y) >= 0 || bayUnder(p.x, p.y) >= 0
            ? "pointer"
            : "default";
    },
    up(px, py) {
      const p = toRack(px, py);
      if (held === "can") {
        can.held = false;
        if (avgDust() < 0.05) {
          log("the fans are clean", true);
          goal.hit("clean");
        }
      } else if (held === "tray") {
        tray.held = false;
        const k = bayUnder(p.x, p.y);
        if (tray.dead) {
          if (k === tray.from) {
            // Put back where it was: still failing.
            log(`disk ${k + 1} back in, still failing`, true);
          } else {
            drives[tray.from] = { st: "empty", since: nowS() };
            binned.push({ x: tray.x, y: tray.y, vy: 0, age: 0 });
            log("into the e-waste bin", true);
            goal.hit("out");
          }
          tray.from = -1;
          tray.dead = false;
          tray.x = tray.rx;
          tray.y = tray.ry;
        } else if (k >= 0 && drives[k].st === "empty") {
          drives[k] = { st: "ok", since: nowS() };
          rebuild = { bay: k, left: REBUILD };
          spare = nowS() + SPARE_AFTER;
          tray.x = tray.rx;
          tray.y = tray.ry;
          log(`new disk in bay ${k + 1}: rebuilding parity`, true);
          goal.hit("swap");
        }
      }
      held = null;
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
