/** Content for /about. The experience is in resume.json; the rest is here. */

import { entriesOn, years } from "@/data/resume";

/** The experience timeline, newest first, from src/content/resume/resume.json. */
export const TIMELINE = entriesOn("site").map((e) => ({
  ...e,
  year: years(e),
  role: [e.role, e.note].filter(Boolean).join(" · ") || undefined,
  description: e.about!,
}));

/**
 * The jobs in the timeline, newest first: no school, milestones or the
 * studio. The home page introduces Phil by the first and the two before it,
 * so a new job only has to be added to resume.json.
 */
const JOBS = TIMELINE.filter((e) => e.kind === "work" || e.kind === "internship");
export const CURRENT_JOB = JOBS[0];
export const PAST_JOBS = JOBS.slice(1, 3);

/** A job's role in a few letters: "Software Engineer · remote" is "SWE". */
export const shortRole = (role = "") =>
  role
    .split(" · ")[0]
    .replace(/^Software Engineer\b/, "SWE");

/** When NOW was last true. Bump it whenever the lists below change. */
export const NOW_UPDATED = "2026-10-11";

export interface NowItem {
  name: string;
  /** Where the thing lives on this site, when it does. */
  href?: string;
}

export const NOW: { heading: string; items: NowItem[] }[] = [
  {
    heading: "Building",
    items: [
      { name: "preamble, a FLAC library organizer", href: "/projects/preamble/" },
      { name: "Tools for card games" },
      { name: "This portfolio (always)" },
    ],
  },
  {
    heading: "Learning",
    items: [
      { name: "Embedded systems & RTOS" },
      { name: "Game design patterns" },
      { name: "Rust" },
    ],
  },
  {
    heading: "Reading",
    items: [
      { name: "Designing Data-Intensive Applications" },
      { name: "Game Programming Patterns" },
    ],
  },
];

/** The whole essay in four lines. Full version at /blog/principles. */
export const PRINCIPLES = [
  "Build smarter.",
  "Walk with purpose.",
  "Never stop learning.",
  "Be kind.",
];

export const MACHINES = [
  {
    name: "macbook",
    fields: [
      ["OS", "macOS 27"],
      ["Kernel", "arm64 (Apple Silicon)"],
      ["CPU", "Apple M5 Max (18-core)"],
      ["GPU", "Apple M5 Max (40-core)"],
      ["Memory", "48GB unified"],
      ["Storage", "2TB NVMe"],
      ["Display", '14.2" Liquid Retina XDR (120Hz)'],
      ["Shell", "zsh + oh-my-zsh"],
      ["PM", "brew"],
      ["Editor", "VS Code, nvim"],
      ["Emulator", "cmux"],
    ],
  },
  {
    name: "desktop",
    fields: [
      ["OS", "CachyOS (Arch btw)"],
      ["Kernel", "x86_64 Linux"],
      ["CPU", "AMD Ryzen 9 7950X (32-thread)"],
      ["GPU", "NVIDIA RTX 4070 Ti (12GB)"],
      ["Memory", "64GB DDR5"],
      ["Storage", "4TB NVMe"],
      ["Display", '2x 27" 2K QHD (144Hz)'],
      ["Shell", "zsh + oh-my-zsh"],
      ["PM", "paru"],
      ["Editor", "VS Code, nvim"],
      ["Emulator", "Konsole"],
    ],
  },
  {
    name: "homelab",
    fields: [
      ["OS", "Unraid Pro"],
      ["Kernel", "x86_64 Linux"],
      ["CPU", "AMD Ryzen 5 7600X (6-core)"],
      ["GPU", "RTX 3060 (12GB): transcoding, local AI"],
      ["Memory", "64GB DDR5"],
      ["Storage", "4x 12TB in ZFS, 36TB usable"],
      ["Parity", "1 drive"],
      ["DNS", "AdGuard Home"],
      ["Services", "Docker, all of them"],
      ["Uptime", "99.99%"],
    ],
  },
] as const;
