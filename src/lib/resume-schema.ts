/**
 * The shape of src/content/resume/resume.json. Astro checks the file against
 * this on every build, and writes it out as a JSON schema for the editor, so
 * the descriptions here are the hints shown while typing in the file.
 */
import { z } from "astro/zod";

const when = z
  .string()
  .regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/, "Use YYYY or YYYY-MM")
  .describe("YYYY, or YYYY-MM when the month is known");

const entry = z
  .object({
    kind: z.enum(["work", "founder", "internship", "education", "milestone", "leadership"]),
    title: z.string().describe("The company, school or studio"),
    short: z.string().optional().describe("The name where space is tight, as on the home page"),
    formal: z.string().optional().describe("The full name, for the PDF"),
    role: z.string().optional(),
    note: z.string().optional().describe("remote, contract: shown after the role"),
    location: z.string().optional().describe("PDF only"),
    start: when,
    end: when.or(z.literal("present")).describe('YYYY, YYYY-MM or "present"'),
    about: z.string().optional().describe("One or two sentences, for the timeline on /about"),
    bullets: z.array(z.string()).default([]).describe("The PDF's bullet points"),
    links: z.array(z.object({ label: z.string(), href: z.string().describe("A full address, or a path on this site") })).default([]),
    on: z
      .array(z.enum(["site", "pdf"]))
      .min(1)
      .default(["site", "pdf"])
      .describe("Where it appears; both unless said otherwise"),
  })
  .strict()
  .refine((e) => !e.on.includes("site") || e.about, "An entry shown on the site needs an `about`");

/** A project on this site, by slug; its words come from its own page. */
const siteProject = z
  .object({
    slug: z.string().describe("A project under src/content/projects"),
    line: z.string().optional().describe("Instead of the project's own description"),
  })
  .strict();
const otherProject = z
  .object({
    title: z.string(),
    line: z.string(),
    tags: z.array(z.string()).default([]),
    url: z.string().url().optional(),
  })
  .strict();

export const resumeSchema = z.object({
  $schema: z.string().optional(),
  headline: z.string().describe("Said under the name: on the PDF, the share card and to search engines"),
  experience: z.array(entry).describe("Newest first; the site and the PDF keep this order"),
  projects: z.array(siteProject.or(otherProject)).describe("PDF only; the site has /projects"),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()).min(1) }).strict()).describe("PDF only"),
});

export type Resume = z.infer<typeof resumeSchema>;
export type ResumeEntry = Resume["experience"][number];
