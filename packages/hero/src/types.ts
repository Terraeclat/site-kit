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
}

export interface HeroClasses {
  /** Content wrapper class. Default "hero-wrap" (module CSS). Pass e.g. "wrap" to use a site class instead. */
  wrap?: string;
  /** Primary CTA class. Default "hero-cta--primary" (module CSS). */
  primary?: string;
  /** Secondary CTA class. Default "hero-cta--outline" (module CSS). */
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
