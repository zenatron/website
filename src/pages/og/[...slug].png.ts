import type { APIRoute, GetStaticPaths } from "astro";
import { getCollection } from "astro:content";
import { generateOGImage } from "@/lib/og";
import { RESUME } from "@/data/resume";
import { DARK } from "@/lib/palette";
import { portraitPng } from "@/lib/portrait";
import { LOCATION } from "@/data/site";

export const getStaticPaths: GetStaticPaths = async () => {
  const blogPosts = await getCollection("blog");
  const projects = await getCollection("projects");

  const paths = [
    // Static pages
    { params: { slug: "home" }, props: { title: "Phil Vishnevsky", subtitle: `${RESUME.headline} in ${LOCATION}`, type: "page", tags: [] } },
    { params: { slug: "blog" }, props: { title: "Writing", subtitle: "Thoughts on code, tools, and building things", type: "page", tags: [] } },
    { params: { slug: "projects" }, props: { title: "Projects", subtitle: "My experiments, projects, and failures", type: "page", tags: [] } },
    { params: { slug: "about" }, props: { title: "About", subtitle: `${RESUME.headline} in ${LOCATION}`, type: "page", tags: [], portrait: true } },
    { params: { slug: "say-hi" }, props: { title: "Say hi", subtitle: "Email, a call, or wherever else I am", type: "page", tags: [] } },
    { params: { slug: "photos" }, props: { title: "Photos", subtitle: "Shot on iPhone, edited on iPhone & Mac", type: "page", tags: [] } },
    { params: { slug: "dock" }, props: { title: "Dock", subtitle: "The apps I use, and things worth opening", type: "page", tags: [] } },
    { params: { slug: "bees" }, props: { title: "Bees", subtitle: "A hive to keep, by the jar", type: "page", tags: [], art: "bees.png" } },
    { params: { slug: "bonsai" }, props: { title: "Bonsai", subtitle: "A tree to water, clip and watch bloom", type: "page", tags: [], art: "bonsai.png" } },
    { params: { slug: "startrails" }, props: { title: "Star trails", subtitle: "A long exposure left open since you came", type: "page", tags: [], art: "startrails.png" } },
    { params: { slug: "rack" }, props: { title: "Rack", subtitle: "The homelab, to dust and keep up", type: "page", tags: [], art: "rack.png" } },
    { params: { slug: "tea" }, props: { title: "Tea", subtitle: "Six teas, a kettle and a tea pet", type: "page", tags: [], art: "tea.png" } },
    { params: { slug: "platform" }, props: { title: "Platform", subtitle: "A barbell, a lifter, and rest between", type: "page", tags: [], art: "platform.png" } },
    { params: { slug: "exhibits" }, props: { title: "Exhibits", subtitle: "Small worlds, left running", type: "page", tags: [], art: "exhibits.png" } },

    // Blog posts
    ...blogPosts.map((post) => ({
      params: { slug: `blog/${post.slug}` },
      props: {
        title: post.data.title,
        subtitle: post.data.excerpt || "",
        type: "blog",
        tags: post.data.tags || [],
      },
    })),

    // Projects
    ...projects.map((project) => ({
      params: { slug: `projects/${project.data.slug || project.slug}` },
      props: {
        title: project.data.title,
        subtitle: project.data.description || "",
        type: "project",
        tags: project.data.tags || [],
      },
    })),
  ];

  return paths;
};

export const GET: APIRoute = async ({ props }) => {
  const { title, subtitle, type, tags, art, portrait } = props as {
    title: string;
    subtitle: string;
    type: string;
    tags: string[];
    art?: string;
    /** The portrait from /about, drawn for the card. */
    portrait?: boolean;
  };

  const png = await generateOGImage({ title, subtitle, type, tags, art: portrait ? await portraitPng(500, DARK.text, DARK.violet) : art });

  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
};
