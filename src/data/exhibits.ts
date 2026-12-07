/**
 * The exhibits: full-screen pixel pieces that keep going in the visitor's
 * browser. The /exhibits page hangs them in this order, each with a live
 * preview from its own script.
 */
export interface ExhibitInfo {
  slug: "bees" | "bonsai" | "startrails" | "rack";
  title: string;
  /** The palette hue its square and frame wear. */
  hue: "gold" | "green" | "blue" | "teal";
  motto: string;
  /** One line on what it is and what you do there. */
  blurb: string;
}

export const EXHIBITS: ExhibitInfo[] = [
  {
    slug: "bees",
    title: "Bees",
    hue: "gold",
    motto: "small wings, slow honey",
    blurb:
      "A wild comb over a meadow you plant. Honey comes in a trip at a time; harvest it by the jar.",
  },
  {
    slug: "bonsai",
    title: "Bonsai",
    hue: "green",
    motto: "patience, one leaf at a time",
    blurb:
      "A tree grown from its own seed. Water it, clip what strays, and it blooms every minute and a half.",
  },
  {
    slug: "startrails",
    title: "Star trails",
    hue: "blue",
    motto: "leave the shutter open",
    blurb:
      "A long exposure of the northern sky, open since you first came. Paint it with a torch, then develop it.",
  },
  {
    slug: "rack",
    title: "Rack",
    hue: "teal",
    motto: "somebody has to dust the fans",
    blurb:
      "The homelab, its services lit by the hour. Blow out the dust, swap the failing drive, keep it up.",
  },
];
