// Data shapes for @site-kit/hero. The `HeroData` shape is the `hero` object of
// Noob District's content/pages/home.json, so existing content stays valid.
import type { HeroOverlayInput } from "./heroOverlay";

export interface HeroCta {
  label?: string;
  href?: string;
}

/** Fields that can appear in `hero.default` and be overridden per slide. */
export interface HeroTextFields extends HeroOverlayInput {
  kicker?: string;
  headline?: string;       // "\n" = line break (prefer heroMeasure; see B5.3)
  subheadline?: string;
  ctaPrimary?: HeroCta;
  ctaSecondary?: HeroCta;
  heroMeasure?: "tight" | "default" | "wide" | string;
}

export interface HeroSlide extends HeroTextFields {
  /** Cloudinary public id, full URL, or /path (anything imageUrl() understands). */
  image: string;
  alt?: string;
  order?: number;
  /** Reserved (Tina field exists in Noob; not rendered in v1.0.0, same as Noob). */
  link?: string;
}

export interface HeroTiming {
  slideSeconds?: number;   // default 6
  /** Reserved: only "crossfade" is implemented in v1.0.0 (same as Noob). */
  transition?: "crossfade" | "slide" | "kenburns" | string;
  autoplay?: boolean;      // default true
}

export interface HeroData {
  timing?: HeroTiming;
  default?: HeroTextFields;
  slides?: HeroSlide[];
}

/** Builds an image URL for a public id (or passes URLs/paths through in the caller). */
export type ImageUrlFn = (image: string, opts: { w: number; h?: number }) => string;

/** Result of heroSources(). `external` = a URL/path used as-is (no srcset, no portrait crop). */
export type HeroSources =
  | { external: true; src: string }
  | {
      external: false;
      mobileMedia: string;
      mobileSrcset: string;
      desktopSrcset: string;
      src: string;
    };

export interface HeroSourcesConfig {
  mobileMedia?: string;          // default "(max-width: 768px)"
  mobileWidths?: number[];       // default [480, 768, 1080]
  desktopWidths?: number[];      // default [1280, 1600, 1920]
  /** [width, height] of the desktop crop; default [1920, 900]. Also used for width/height attrs. */
  desktopRatio?: [number, number];
  /** [width, height] of the phone crop; default [9, 16]. */
  mobileRatio?: [number, number];
  /** Width (px) used for the plain `src` fallback. Default: the last desktop width. (v1.1.0) */
  srcWidth?: number;
  /** `sizes` attribute of the slide images (and of the preload from HeroPreload: pass the same config to both). Default "100vw". Set it for a framed image, e.g. "(max-width:900px) 80vw, 480px". (v1.2.0) */
  sizes?: string;
}

export interface HeroClasses {
  /** Content wrapper class. Default "hero-wrap" (module CSS). Pass e.g. "wrap" to use a site class instead. */
  wrap?: string;
  /** Primary CTA class. Default "hero-cta--primary" (module CSS). */
  primary?: string;
  /** Secondary CTA class. Default "hero-cta--outline" (module CSS). */
  secondary?: string;
  /** Extra class on the in-flow content container (`layout="flow"` only). (v1.1.0) */
  inner?: string;
  /** Extra class on the copy block (`layout="flow"` only). (v1.1.0) */
  copy?: string;
  /** Site class for the kicker/eyebrow element. Emitted in `typography="site"` or `layout="flow"` only. (v1.1.0) */
  kicker?: string;
  /** Site class for the headline. Same rule as `kicker`. (v1.1.0) */
  headline?: string;
  /** Site class for the sub-headline / lead. Same rule as `kicker`. (v1.1.0) */
  sub?: string;
  /** Site class for the CTA row. Same rule as `kicker`. (v1.1.0) */
  actions?: string;
}

/** Page structure. "overlay" (default, v1.0.0): text is absolutely positioned over a min-height box. "flow" (v1.1.0): content sits in the normal flow, so the height follows the content. */
export type HeroLayout = "overlay" | "flow";

/** "module" (default): the module sets font weight, size, line-height, spacing, CTA case/tracking inline. "site" (v1.1.0): none of that is emitted; the site's own CSS styles the hook classes. Overlay colour/size fields set in the CMS still apply. */
export type HeroTypography = "module" | "site";

/** Element used for the headline (v1.2.0). Default "h1". Anything but "h1" means the module renders NO h1: the page's one h1 must live elsewhere. */
export type HeroHeadlineTag = "h1" | "h2" | "p" | "div";

/** Where the slide image goes (v1.2.0). "background" (default): full-bleed behind the text. "frame": inside a frame element in the content grid (needs layout="flow"). */
export type HeroMedia = "background" | "frame";

/** Shape of the frame when media="frame" (v1.2.0). "none" = no radius, ring or clipping classes: the site styles `.hero-frame` / `.hero-frame__media`. */
export type HeroFrameShape = "circle" | "rounded" | "none";

/** One decorative blurred circle (v1.1.0). Numbers are px; strings pass through (e.g. "-10%"). */
export interface HeroGlowBlob {
  size?: number | string;     // diameter, default 420
  color?: string;             // CSS colour, default var(--hero-glow-a / --hero-glow-b, var(--hero-accent))
  opacity?: number;           // default .5
  blur?: number | string;     // px, default 90
  top?: number | string;
  right?: number | string;
  bottom?: number | string;
  left?: number | string;
}

/** Fallback hrefs for a CTA that has a label but no href. Without one the button is not rendered (v1.1.0). */
export interface HeroFallbackHrefs {
  primary?: string;
  secondary?: string;
}

/** Flat props for PageHero (inner-page header, single image, no JS). */
export interface PageHeroData extends HeroOverlayInput {
  title: string;
  kicker?: string;
  lead?: string;
  image?: string;
  alt?: string;
  heroMeasure?: string;
}
