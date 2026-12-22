/**
 * Reads the built site and fails on what a build doesn't: links and images
 * that go nowhere, anchors that aren't there, and template code that
 * reached the page as text. Run after `bun run build`.
 */
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";

const DIST = "dist";
const ORIGIN = "https://pvi.sh";
const pages = globSync(`${DIST}/**/*.html`).filter((f) => !f.includes(`${sep}downloads${sep}`));
const html = new Map(pages.map((f) => [f, readFileSync(f, "utf8")]));
const { redirects = [] } = JSON.parse(readFileSync("vercel.json", "utf8"));
const redirected = (path) => redirects.some((r) => new RegExp(`^${r.source}$`).test(path));
const file = (path) =>
  [join(DIST, path), join(DIST, path, "index.html")].find((f) => existsSync(f) && statSync(f).isFile());

const problems = new Set();
for (const [page, text] of html) {
  const url = `/${page.split(sep).slice(1).join("/").replace(/index\.html$/, "")}`;
  for (const [, raw] of text.matchAll(/\s(?:href|src|poster)="([^"]+)"/g)) {
    const link = new URL(raw.replaceAll("&amp;", "&").replaceAll("&#38;", "&"), ORIGIN + url);
    // The 404 page's own canonical address isn't a page.
    if (link.origin !== ORIGIN || link.pathname === "/404/") continue;
    const path = decodeURIComponent(link.pathname);
    const target = file(path);
    if (!target) {
      if (!redirected(path)) problems.add(`${url} links to ${path}, which isn't there`);
    } else if (link.hash && html.has(target)) {
      const id = decodeURIComponent(link.hash.slice(1));
      if (!html.get(target).includes(`id="${id}"`)) problems.add(`${url} links to ${path}#${id}, which has no such heading`);
    }
  }
  for (const [tag] of text.match(/<head>[\s\S]*<\/head>/)?.[0].matchAll(/<(?:meta|title|link)[^>]*(?:>[^<]*)?/g) ?? [])
    if (tag.includes("${")) problems.add(`${url} has unrendered code in its head: ${tag}`);
}

for (const p of problems) console.error(p);
console.log(`${pages.length} pages checked, ${problems.size} problems`);
process.exit(problems.size ? 1 : 0);
