import { defineCollection, z } from "astro:content";
import { resumeSchema } from "../lib/resume-schema";

const blog = defineCollection({
  type: "content",
  schema: z.object({
    title: z.string(),
    date: z.string(),
    /** Set when a published post is revised; feeds dateModified and lastmod. */
    updated: z.string().optional(),
    readingTime: z.string().optional(),
    excerpt: z.string().optional(),
    tags: z.array(z.string()).optional(),
    series: z.string().optional(),
    seriesOrder: z.number().optional(),
    /** The diagram a card leads with, by filename in public/images/blog/<slug>/. */
    cover: z.string().optional(),
  }),
});

const projects = defineCollection({
  type: "content",
  schema: z.object({
    title: z.string(),
    /** The short line under the name: what it is, in a breath. */
    tagline: z.string().optional(),
    description: z.string().optional().default(""),
    type: z.string().optional().default("other"),
    /** Phil's part in it, when it isn't his alone. */
    role: z.string().optional(),
    /** The pixel art drawn for it; see scripts/pixelart.ts. */
    motif: z.enum(["notch", "ledger", "waveform", "diff", "pi", "cubicle", "clusters"]).optional(),
    slug: z.string().optional(),
    date: z.string().optional(),
    tags: z.array(z.string()).optional().default([]),
    thumbnail: z.string().optional(),
    /** The project's own app icon, a squircle; replaces the lettered one. */
    icon: z.string().optional(),
    /** Card tint, when the kind's color doesn't suit the project; see projectHue. */
    hue: z.enum(["violet", "orange", "blue", "green", "ember", "rose", "teal"]).optional(),
    image: z.string().optional(),
    images: z.array(z.string()).optional(),
    video: z.string().optional(),
    videos: z.array(z.string()).optional(),
    demoUrl: z.string().optional(),
    featured: z.boolean().optional().default(false),
    contentSource: z.string().optional().default("mdx"),
    notebookHtml: z.string().optional(),
    githubRepo: z.string().optional(),
    github: z.string().optional(),
    live: z.string().optional(),
    downloads: z
      .array(
        z.object({
          type: z.string().optional(),
          filename: z.string(),
          label: z.string().optional(),
        })
      )
      .optional(),
  }),
});

const unpublished = defineCollection({
  type: "content",
});

/** One file, resume.json. A collection so Astro validates it and the editor gets its schema; read through src/data/resume.ts. */
const resume = defineCollection({ type: "data", schema: resumeSchema });

export const collections = { blog, projects, resume, unpublished };
