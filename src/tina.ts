// Tina CMS schema for @site-kit/hero. Field names and labels match Noob District's
// HERO BUILDER block in tina/config.ts, so existing content (home.json) stays valid.
// The schema lives next to the component so the two cannot drift.
//
//   import { heroField, pageHeroField } from "@site-kit/hero/tina";
//   fields: [ heroField(), ... ]            // home hero: { timing, default, slides[] }
//   fields: [ pageHeroField(), ... ]        // inner-page header: flat fields for PageHero
//
// Plain objects only (no tinacms import), so this file has no runtime dependency.
import { HERO_MEASURE_OPTIONS, HERO_OVERLAY_STYLE_OPTIONS, HERO_POSITION_OPTIONS, HERO_THEME_OPTIONS } from "./heroOverlay";

export type TinaFieldLike = Record<string, unknown>;

const LABEL: Record<string, string> = { kicker: "Kicker", headline: "Headline", sub: "Sub-headline" };

/** Colour + size controls for one text group (overlay v2). */
export function heroGroupFields(group: "kicker" | "headline" | "sub"): TinaFieldLike[] {
  const nice = LABEL[group] || group;
  return [
    { type: "string", name: `${group}Color`, label: `↳ ${nice} colour (#hex — overrides theme)` },
    { type: "number", name: `${group}Size`, label: `↳ ${nice} size (px — blank = default)` },
  ];
}

/** Shared overlay controls: position, theme (+custom colour), transparency layer, shape, image opacity. */
export function heroSharedFields(): TinaFieldLike[] {
  return [
    { type: "string", name: "textPosition", label: "Text position (all groups)", options: HERO_POSITION_OPTIONS },
    { type: "string", name: "textTheme", label: "Text theme (base preset)", options: HERO_THEME_OPTIONS },
    { type: "string", name: "textColor", label: "Custom text colour (#hex — used when theme = custom)" },
    { type: "number", name: "overlay", label: "Transparency layer / darkening (0–100)" },
    { type: "string", name: "overlayStyle", label: "Transparency layer shape (blank = site default)", options: HERO_OVERLAY_STYLE_OPTIONS },
    { type: "number", name: "imageOpacity", label: "Image opacity (0–100, blank = default)" },
  ];
}

/** Library-compatible: per-group trios + shared controls, appended in one go. */
export function heroOverlayFields(): TinaFieldLike[] {
  return [...heroGroupFields("kicker"), ...heroGroupFields("headline"), ...heroGroupFields("sub"), ...heroSharedFields()];
}

const ctaField = (name: string, label: string): TinaFieldLike => ({
  type: "object",
  name,
  label,
  fields: [
    { type: "string", name: "label", label: "Label" },
    { type: "string", name: "href", label: "Link / href" },
  ],
});

export interface HeroFieldOptions {
  /** Field name in the page collection. Default "hero". */
  name?: string;
  /** Field label. Default "Hero". */
  label?: string;
  /** Add the v2 per-group colour/size, overlayStyle and imageOpacity fields. Default true. */
  overlayControls?: boolean;
  /** Add the headline measure (tight/default/wide) field. Default true. */
  measure?: boolean;
  /** The site renders the headline with `<Hero richHeadline>` (v1.2.0): the headline fields say so and explain the mark-up (new line = new line, *word* = accent, **word** = bold). Default false. */
  richHeadline?: boolean;
}

/** Label + help text of a headline textarea (v1.2.0). Plain: unchanged from 1.1.0. */
const headlineText = (rich: boolean, label: string): TinaFieldLike =>
  rich
    ? { label: `${label} (one line per line; *word* = accent colour; **word** = bold)`, description: "Press Enter for a new line. Wrap a word in single asterisks for the accent colour, double for bold. Example: Paul Fara / Kemp *M'Bow*" }
    : { label };

/** The home hero: { timing, default, slides[] }. Same shape and names as Noob's Hero Builder. */
export function heroField(opts: HeroFieldOptions = {}): TinaFieldLike {
  const { name = "hero", label = "Hero", overlayControls = true, measure = true, richHeadline = false } = opts;
  const extras = (suffix: string): TinaFieldLike[] => [
    ...(measure ? [{ type: "string", name: "heroMeasure", label: `Headline measure${suffix}`, options: HERO_MEASURE_OPTIONS }] : []),
    ...(overlayControls
      ? [
          ...heroGroupFields("kicker"),
          ...heroGroupFields("headline"),
          ...heroGroupFields("sub"),
          { type: "string", name: "overlayStyle", label: `Overlay shape${suffix} (brand / 2-stop / 3-stop; blank = site default)`, options: HERO_OVERLAY_STYLE_OPTIONS },
          { type: "number", name: "imageOpacity", label: `Image opacity${suffix} (0–100, blank = default)` },
        ]
      : []),
  ];
  return {
    type: "object",
    name,
    label,
    fields: [
      {
        type: "object",
        name: "timing",
        label: "Timing & Motion",
        fields: [
          { type: "number", name: "slideSeconds", label: "Seconds per slide (default 6)" },
          { type: "string", name: "transition", label: "Transition", options: ["crossfade", "slide", "kenburns"] },
          { type: "boolean", name: "autoplay", label: "Autoplay slideshow" },
        ],
      },
      {
        type: "object",
        name: "default",
        label: "Default text (used when a slide leaves a field blank)",
        fields: [
          { type: "string", name: "kicker", label: "Kicker" },
          { type: "string", name: "headline", ...headlineText(richHeadline, "Headline"), ui: { component: "textarea" } },
          { type: "string", name: "subheadline", label: "Sub-headline", ui: { component: "textarea" } },
          ctaField("ctaPrimary", "Primary CTA"),
          ctaField("ctaSecondary", "Secondary CTA"),
          { type: "string", name: "textPosition", label: "Text position", options: HERO_POSITION_OPTIONS },
          { type: "string", name: "textTheme", label: "Text theme", options: HERO_THEME_OPTIONS },
          { type: "string", name: "textColor", label: "Custom text colour (#hex — used when theme = custom)" },
          { type: "number", name: "overlay", label: "Overlay / scrim strength (0–100)" },
          ...extras(""),
        ],
      },
      {
        type: "object",
        name: "slides",
        label: "Slides",
        list: true,
        ui: {
          itemProps: (item: any) => ({ label: `${item?.order ?? "?"} · ${item?.headline || item?.alt || "slide"}` }),
        },
        fields: [
          { type: "string", name: "image", label: "Image (Cloudinary public id, full URL, or /images/… path)" },
          { type: "string", name: "alt", label: "Alt text (describe the image)" },
          { type: "number", name: "order", label: "Order" },
          // ── Optional per-slide overrides — leave blank to use the default above ──
          { type: "string", name: "kicker", label: "Kicker (override)" },
          { type: "string", name: "headline", ...headlineText(richHeadline, "Headline (override)"), ui: { component: "textarea" } },
          { type: "string", name: "subheadline", label: "Sub-headline (override)", ui: { component: "textarea" } },
          ctaField("ctaPrimary", "Primary CTA (override)"),
          ctaField("ctaSecondary", "Secondary CTA (override)"),
          { type: "string", name: "textPosition", label: "Text position (override)", options: HERO_POSITION_OPTIONS },
          { type: "string", name: "textTheme", label: "Text theme (override)", options: HERO_THEME_OPTIONS },
          { type: "string", name: "textColor", label: "Custom text colour (#hex)" },
          { type: "number", name: "overlay", label: "Overlay / scrim strength (0–100)" },
          ...extras(" (override)"),
          { type: "string", name: "link", label: "Make whole slide a link (optional href)" },
        ],
      },
    ],
  };
}

export interface PageHeroFieldOptions {
  name?: string;   // default "pageHero"
  label?: string;  // default "Page header (hero)"
  overlayControls?: boolean; // default true
  measure?: boolean;         // default true
  richHeadline?: boolean;    // default false (v1.2.0), see HeroFieldOptions.richHeadline
}

/** Flat fields for PageHero: title, kicker, lead, image, alt + overlay controls. */
export function pageHeroField(opts: PageHeroFieldOptions = {}): TinaFieldLike {
  const { name = "pageHero", label = "Page header (hero)", overlayControls = true, measure = true, richHeadline = false } = opts;
  return {
    type: "object",
    name,
    label,
    fields: [
      { type: "string", name: "kicker", label: "Kicker / eyebrow" },
      { type: "string", name: "title", ...(richHeadline ? headlineText(true, "Title") : { label: "Title (the page's one H1)" }), ui: { component: "textarea" } },
      { type: "string", name: "lead", label: "Lead / sub-headline", ui: { component: "textarea" } },
      { type: "string", name: "image", label: "Image (Cloudinary public id, full URL, or /images/… path; blank = plain panel)" },
      { type: "string", name: "alt", label: "Alt text (describe the image)" },
      ...(measure ? [{ type: "string", name: "heroMeasure", label: "Headline measure", options: HERO_MEASURE_OPTIONS }] : []),
      ...(overlayControls
        ? [...heroGroupFields("kicker"), ...heroGroupFields("headline"), ...heroGroupFields("sub"), ...heroSharedFields()]
        : [
            { type: "string", name: "textPosition", label: "Text position", options: HERO_POSITION_OPTIONS },
            { type: "string", name: "textTheme", label: "Text theme", options: HERO_THEME_OPTIONS },
            { type: "number", name: "overlay", label: "Overlay / scrim strength (0–100)" },
          ]),
    ],
  };
}
