/**
 * The resume as a PDF: one Letter page, one column, real text in reading
 * order (which is what applicant-tracking systems parse), set in the
 * site's own faces. Drawn at build time, so it can't fall behind the site.
 */
import PDFDocument from "pdfkit";
import { join } from "node:path";
import { entriesOn, months, RESUME } from "@/data/resume";
import { LOCATION, SITE } from "@/data/site";
import { links } from "@/lib/links";
import { getAllProjects, projectSlug } from "@/lib/projects";
import type { ResumeEntry } from "@/lib/resume-schema";

const PAGES = 1;
const MARGIN = 46;
const WIDTH = 612 - MARGIN * 2;
const INK = "#24211C";
const SOFT = "#5C564B";
const RULE = "#D3CCBE";
const LINK = "#1F5FA8";

const font = (file: string) => join(process.cwd(), "src", "assets", "fonts", `AtkinsonHyperlegible${file}.ttf`);
const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const profile = (title: string) => links.find((l) => l.title === title)!.url;

export async function resumePdf(): Promise<Buffer> {
  const all = await getAllProjects();
  const projects = RESUME.projects.map((p) => {
    if (!("slug" in p)) return p;
    const found = all.find((e) => projectSlug(e) === p.slug);
    if (!found) throw new Error(`resume.json lists the project "${p.slug}", which isn't in src/content/projects`);
    const { title, description, role, tags, live, github } = found.data;
    return { title, line: p.line ?? description, role, tags, url: live ?? github };
  });

  const doc = new PDFDocument({
    size: "LETTER",
    margins: { top: 40, bottom: 36, left: MARGIN, right: MARGIN },
    lang: "en-US",
    tagged: true,
    pdfVersion: "1.7",
    displayTitle: true,
    info: { Title: `${SITE.name} — Resume`, Author: SITE.name, Subject: RESUME.headline },
  });
  const chunks: Uint8Array[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Uint8Array) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  let pages = 1;
  doc.on("pageAdded", () => pages++);
  doc.registerFont("sans", font("Next-Regular"));
  doc.registerFont("bold", font("Next-SemiBold"));

  /** Everything drawn goes in the reading order a screen reader follows. */
  const tag = (type: string, draw: () => void) => doc.addStructure(doc.struct(type, {}, [draw]));
  const set = (face: "sans" | "bold", size: number, color = INK) => doc.font(face).fontSize(size).fillColor(color);

  const section = (title: string) => {
    doc.moveDown(0.55);
    tag("H2", () => set("bold", 10.5, LINK).text(title, MARGIN, doc.y));
    const y = doc.y + 1.5;
    doc.markContent("Artifact");
    doc.moveTo(MARGIN, y).lineTo(MARGIN + WIDTH, y).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.endMarkedContent();
    doc.y = y + 5;
  };

  /** A bold lead with softer words after it, and something small held to the right edge. */
  const heading = (lead: string, rest: string, right: string, url?: string) => {
    const y = doc.y;
    tag("H3", () => {
      set("bold", 10.5).text(lead, MARGIN, y, { continued: !!rest, lineBreak: false, link: url });
      if (rest) set("sans", 9.5, SOFT).text(`  ${rest}`, { lineBreak: false, link: null });
    });
    tag("P", () => set("sans", 9, SOFT).text(right, MARGIN, y + 1, { width: WIDTH, align: "right", link: url }));
    doc.x = MARGIN;
    doc.y = y + 14.5;
  };

  const bullets = (items: string[]) => {
    for (const item of items) {
      const y = doc.y;
      tag("P", () => {
        set("sans", 9.5, SOFT).text("•", MARGIN + 3, y, { lineBreak: false });
        set("sans", 9.5).text(item, MARGIN + 14, y, { width: WIDTH - 14, lineGap: 0.8 });
      });
      doc.y += 1.5;
    }
    doc.x = MARGIN;
  };

  const say = (e: ResumeEntry) => {
    const rest = [e.role, e.note, e.location].filter(Boolean).join(" · ");
    heading(e.formal ?? e.title, rest, months(e));
    bullets(e.bullets);
    doc.y += 3.5;
  };

  tag("H1", () => set("bold", 23).text(SITE.name, MARGIN, 38));
  tag("P", () => set("sans", 11, SOFT).text(`${RESUME.headline} · ${LOCATION}`));
  doc.y += 3;
  const contact = [
    [SITE.email, `mailto:${SITE.email}`],
    [bare(SITE.url), SITE.url],
    [bare(profile("LinkedIn")), profile("LinkedIn")],
    [bare(SITE.github), SITE.github],
  ];
  tag("P", () => {
    contact.forEach(([label, url], i) => {
      const last = i === contact.length - 1;
      set("sans", 9.5, LINK).text(label, { continued: !last, link: url });
      if (!last) set("sans", 9.5, SOFT).text("  ·  ", { continued: true, link: null });
    });
  });

  const shown = entriesOn("pdf");
  const of = (...kinds: ResumeEntry["kind"][]) => shown.filter((e) => kinds.includes(e.kind));

  section("Experience");
  of("work", "founder", "internship").forEach(say);

  section("Projects");
  for (const p of projects) {
    heading(p.title, ["role" in p && p.role, p.tags.slice(0, 4).join(", ")].filter(Boolean).join(" · "), p.url ? bare(p.url) : "", p.url);
    bullets([p.line]);
    doc.y += 2.5;
  }

  section("Education");
  for (const e of of("education")) {
    heading(e.formal ?? e.title, [e.about, e.location].filter(Boolean).join(" · "), months(e));
  }
  of("leadership").forEach(say);

  section("Skills");
  for (const s of RESUME.skills) {
    tag("P", () => {
      set("bold", 9.5).text(`${s.group}: `, MARGIN, doc.y, { continued: true });
      set("sans", 9.5).text(s.items.join(", "));
    });
    doc.y += 1;
  }

  doc.end();
  const pdf = await done;
  if (pages > PAGES) {
    throw new Error(`The resume runs to ${pages} pages. Trim src/content/resume/resume.json, or raise PAGES in src/lib/resume-pdf.ts.`);
  }
  return pdf;
}
