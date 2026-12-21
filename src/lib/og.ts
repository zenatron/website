import satori from "satori";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE } from "@/data/site";
import { PALETTE as P } from "@/lib/palette";

/**
 * OG cards at 1200x630, in the site's quiet layout: where the page lives in
 * mono, a sans headline, and a row of the mesh's cells. Satori resolves no
 * CSS custom properties, so the palette arrives from lib/palette.ts.
 */

const W = 1200;
const H = 630;

function font(file: string) {
  return readFileSync(join(process.cwd(), "src", "assets", "fonts", file));
}

/**
 * Static instances, not the variable originals — Satori's opentype parser
 * cannot read an `fvar` table.
 */
let cached: { mono: Buffer; sans: Buffer; sansMedium: Buffer } | null = null;
function fonts() {
  if (!cached) {
    cached = {
      mono: font("AtkinsonHyperlegibleMono-Regular.ttf"),
      sans: font("AtkinsonHyperlegibleNext-Regular.ttf"),
      sansMedium: font("AtkinsonHyperlegibleNext-SemiBold.ttf"),
    };
  }
  return cached;
}

const MONO = "Atkinson Hyperlegible Mono";
const SANS = "Atkinson Hyperlegible Next";

interface OGOptions {
  title: string;
  subtitle?: string;
  type?: string;
  tags?: string[];
  /**
   * A picture for the right of the card, from src/assets/og: the exhibits'
   * pixel art, captured from their previews. Drawn at its own size and
   * cropped to the card, never scaled, so the cells stay sharp.
   */
  art?: string | Buffer;
}

const ART_W = 512;

function artImage(art: string | Buffer) {
  const png = typeof art === "string" ? readFileSync(join(process.cwd(), "src", "assets", "og", art)) : art;
  // Satori wants an image's size up front; a PNG keeps it in its header.
  return {
    src: `data:image/png;base64,${png.toString("base64")}`,
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
  };
}

/** Cut at a word, so a card never ends mid-"files, s…". */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/, "").replace(/[\s,;:.—–-]+$/, "")}…`;
}

/** Three cells, lit like the window's lights on the home page. */
const CELLS = [P.orange, P.accent, P.green];

export async function generateOGImage({
  title,
  subtitle = "",
  type = "page",
  tags = [],
  art,
}: OGOptions): Promise<Buffer> {
  const { mono, sans, sansMedium } = fonts();
  const home = title === SITE.name;
  const where = type === "blog" ? "blog" : type === "project" ? "projects" : home ? "" : title.toLowerCase();
  const box = (style: object, children: unknown) => ({ type: "div", props: { style: { display: "flex", ...style }, children } });

  const markup = box({ width: W, height: H, backgroundColor: P.bg, fontFamily: SANS }, [
    box({ flex: 1, flexDirection: "column", justifyContent: "space-between", padding: "56px 64px" }, [
      box({ alignItems: "center", fontFamily: MONO, fontSize: 24, color: P.muted }, [
        ...CELLS.map((c) => box({ width: 12, height: 12, marginRight: 8, backgroundColor: c }, [])),
        box({ marginLeft: 12 }, where ? `pvi.sh / ${where}` : "pvi.sh"),
      ]),
      box({ flexDirection: "column" }, [
        box({ fontSize: title.length > 48 ? 54 : 66, fontWeight: 600, lineHeight: 1.12, letterSpacing: -1, color: P.text }, title),
        ...(subtitle ? [box({ marginTop: 24, fontSize: 29, lineHeight: 1.45, color: P.muted }, clip(subtitle, 130))] : []),
      ]),
      box(
        { fontFamily: MONO, fontSize: 21, color: P.dim },
        tags.length ? tags.slice(0, 4).join(" · ") : home || type !== "page" ? " " : SITE.name
      ),
    ]),
    ...(art
      ? [
          box({ width: ART_W, height: H, alignItems: "center", justifyContent: "center", overflow: "hidden" }, [
            { type: "img", props: { ...artImage(art), style: { flexShrink: 0 } } },
          ]),
        ]
      : []),
  ]) as any;

  const svg = await satori(markup, {
    width: W,
    height: H,
    fonts: [
      { name: SANS, data: sans, weight: 400, style: "normal" },
      { name: SANS, data: sansMedium, weight: 600, style: "normal" },
      { name: MONO, data: mono, weight: 400, style: "normal" },
    ],
  });

  return sharp(Buffer.from(svg)).png().toBuffer();
}
