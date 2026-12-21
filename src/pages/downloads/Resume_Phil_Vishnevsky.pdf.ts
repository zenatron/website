import type { APIRoute } from "astro";
import { resumePdf } from "@/lib/resume-pdf";

/** Built from src/content/resume/resume.json. Under `astro dev`, a refresh redraws it. */
export const GET: APIRoute = async () =>
  new Response(new Uint8Array(await resumePdf()), { headers: { "Content-Type": "application/pdf" } });
