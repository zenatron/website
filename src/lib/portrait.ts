/**
 * Phil's headshot in the mesh's cells. The photo is read down to a grid at
 * build time and drawn as SVG, one path to a brightness, so it needs no
 * script and takes its colours from the theme. On paper a cell is lit by how
 * dark the photo is there, the way ink is; at night by how bright.
 */
import sharp from "sharp";
import { join } from "node:path";

const PHOTO = join(process.cwd(), "src", "assets", "portrait.jpg");
/** Head and shoulders, out of the 1122x1402 original. */
const CROP = { left: 176, top: 140, width: 780, height: 936 };
const COLS = 60;
const ROWS = Math.round((COLS * CROP.height) / CROP.width);
const PITCH = 8;
const BLOCK = 6;
const LEVELS = 9;

export const PORTRAIT = { width: COLS * PITCH - (PITCH - BLOCK), height: ROWS * PITCH - (PITCH - BLOCK) };

export interface Layer {
  /** 0 to 1, how lit its cells are. */
  opacity: number;
  /** The sweater, which wears the page's hue. */
  hue: boolean;
  d: string;
}

async function read() {
  const { data } = await sharp(PHOTO)
    .extract(CROP)
    .greyscale()
    .resize(COLS, ROWS, { fit: "fill", kernel: "lanczos3" })
    .sharpen({ sigma: 0.8 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (i: number, j: number) => data[j * COLS + i] / 255;

  // The backdrop is a smooth, bright field: flood it from the top and sides.
  const backdrop = new Uint8Array(COLS * ROWS);
  const queue: number[] = [];
  const visit = (i: number, j: number, from: number) => {
    if (i < 0 || j < 0 || i >= COLS || j >= ROWS) return;
    const k = j * COLS + i;
    if (backdrop[k] || at(i, j) < 0.74 || Math.abs(at(i, j) - from) > 0.07) return;
    backdrop[k] = 1;
    queue.push(k);
  };
  for (let i = 0; i < COLS; i++) visit(i, 0, at(i, 0));
  for (let j = 0; j < ROWS; j++) {
    visit(0, j, at(0, j));
    visit(COLS - 1, j, at(COLS - 1, j));
  }
  while (queue.length) {
    const k = queue.pop()!;
    const i = k % COLS;
    const j = (k - i) / COLS;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) visit(i + di, j + dj, at(i, j));
  }
  return { at, backdrop };
}

/** Below the collar's curve, dark cells are the sweater's. */
const isSweater = (i: number, j: number, light: number) => {
  const x = Math.abs(i / COLS - 0.52);
  return light < 0.36 && j / ROWS > (x < 0.2 ? 0.93 - x * 1.1 : 0.7);
};

export async function portraitLayers(theme: "paper" | "night"): Promise<Layer[]> {
  const { at, backdrop } = await read();
  const layers = new Map<string, Layer>();
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      if (backdrop[j * COLS + i]) continue;
      // Where the outline meets the backdrop its light bleeds in; held back, or
      // the night portrait wears a bright rim.
      const rim = [-1, 0, 1].some((dj) => [-1, 0, 1].some((di) => backdrop[(j + dj) * COLS + i + di] && i + di >= 0 && i + di < COLS));
      const light = rim ? Math.min(at(i, j), 0.42) : at(i, j);
      const hue = isSweater(i, j, light);
      const lit =
        theme === "paper" ? Math.pow(1 - light, 1.25) * 1.05 : hue ? 0.34 + light * 1.8 : 0.09 + Math.pow(light, 1.35) * 1.1;
      const level = Math.min(LEVELS, Math.max(1, Math.round(lit * LEVELS)));
      const key = `${level}${hue}`;
      const layer = layers.get(key) ?? { opacity: +(level / LEVELS).toFixed(2), hue, d: "" };
      layer.d += `M${i * PITCH} ${j * PITCH}h${BLOCK}v${BLOCK}h-${BLOCK}z`;
      layers.set(key, layer);
    }
  }
  return [...layers.values()];
}

/** The night portrait as a standalone image, for the share card. */
export async function portraitPng(height: number, fg: string, hue: string): Promise<Buffer> {
  const paths = (await portraitLayers("night"))
    .map((l) => `<path d="${l.d}" fill="${l.hue ? hue : fg}" opacity="${l.opacity}"/>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PORTRAIT.width} ${PORTRAIT.height}" height="${height}">${paths}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
