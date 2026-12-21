/**
 * The resume, read once from src/content/resume/resume.json. /about, the
 * home page, the schema graph and the PDF all take it from here.
 */
import raw from "@/content/resume/resume.json";
import { resumeSchema, type ResumeEntry } from "@/lib/resume-schema";

export const RESUME = resumeSchema.parse(raw);

export const entriesOn = (where: "site" | "pdf") => RESUME.experience.filter((e) => e.on.includes(where));

/** "2022–2025", "2026–Present", or "2019" when it began and ended in one year. */
export function years({ start, end }: ResumeEntry): string {
  const from = start.slice(0, 4);
  const to = end === "present" ? "Present" : end.slice(0, 4);
  return from === to ? from : `${from}–${to}`;
}

/** "Aug 2022 – May 2025": with months when both ends have one, else just the years. */
export function months(e: ResumeEntry): string {
  const { start, end } = e;
  if (start.length < 7 || (end !== "present" && end.length < 7)) return years(e).replace("–", " – ");
  const say = (v: string) =>
    v === "present"
      ? "Present"
      : new Date(`${v}-01`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  return `${say(start)} – ${say(end)}`;
}
