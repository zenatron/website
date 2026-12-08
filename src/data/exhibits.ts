/**
 * The exhibits: full-screen pixel pieces that keep going in the visitor's
 * browser. The /exhibits page hangs them in this order, each with a live
 * preview from its own script.
 */
export interface ExhibitInfo {
  slug: "bees" | "bonsai" | "startrails" | "rack" | "tea" | "platform";
  title: string;
  /** The palette hue its square and frame wear. */
  hue: "gold" | "green" | "blue" | "teal" | "ember";
  motto: string;
  /** One line on what it is and what you do there. */
  blurb: string;
  /** Shown on a dark ground in both themes. */
  night?: boolean;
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
      "A tree grown from its own seed. Water it, clip what strays, and it blooms every minute.",
  },
  {
    slug: "startrails",
    title: "Star trails",
    hue: "blue",
    motto: "leave the shutter open",
    blurb:
      "A time-lapse of the northern sky, an hour every thirty seconds. Paint it with a torch, then develop it.",
    night: true,
  },
  {
    slug: "rack",
    title: "Rack",
    hue: "teal",
    motto: "somebody has to dust the fans",
    blurb:
      "The homelab, its services lit by the hour. Blow out the dust, swap the failing drive, keep it up.",
  },
  {
    slug: "tea",
    title: "Tea",
    hue: "teal",
    motto: "one more steep",
    blurb:
      "Six teas, each brewed its own way: gongfu oolong, jasmine pearls, Assam, Earl Grey, matcha. What goes cold goes over the tea pet.",
  },
  {
    slug: "platform",
    title: "Platform",
    hue: "ember",
    motto: "rest is when it grows",
    blurb:
      "A barbell and a lifter. Load the plates, watch the sets, and come back stronger: the gains land while you rest.",
  },
];
