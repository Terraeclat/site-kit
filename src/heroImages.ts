// Responsive source sets for the hero (B5.4). Phones get a portrait crop (the hero is
// ~92vh tall, so a landscape crop would be downloaded full size then cropped by
// object-fit). Shared by Hero.astro and HeroPreload.astro so both always ask for the
// same URLs. No image-host code here: sites pass an ImageUrlFn.
import type { HeroData, HeroSlide, HeroSources, HeroSourcesConfig, ImageUrlFn } from "./types";

export const HERO_MOBILE_MEDIA = "(max-width: 768px)";
export const HERO_DESKTOP_MEDIA = "(min-width: 769px)";
const MOBILE_W = [480, 768, 1080];
const DESKTOP_W = [1280, 1600, 1920];
export const HERO_DESKTOP_RATIO: [number, number] = [1920, 900];

const isExternal = (image: string) => image.startsWith("/") || image.startsWith("http");

export function heroSources(image: string, imageUrl: ImageUrlFn, cfg: HeroSourcesConfig = {}): HeroSources {
  if (!image) return { external: true, src: "" };
  if (isExternal(image)) return { external: true, src: image };
  const [dw, dh] = cfg.desktopRatio ?? HERO_DESKTOP_RATIO;
  const [mw, mh] = cfg.mobileRatio ?? [9, 16];
  const mobileWidths = cfg.mobileWidths ?? MOBILE_W;
  const desktopWidths = cfg.desktopWidths ?? DESKTOP_W;
  const m = (w: number) => imageUrl(image, { w, h: Math.round((w * mh) / mw) });
  const d = (w: number) => imageUrl(image, { w, h: Math.round((w * dh) / dw) });
  return {
    external: false,
    mobileMedia: cfg.mobileMedia ?? HERO_MOBILE_MEDIA,
    mobileSrcset: mobileWidths.map((w) => `${m(w)} ${w}w`).join(", "),
    desktopSrcset: desktopWidths.map((w) => `${d(w)} ${w}w`).join(", "),
    src: d(cfg.srcWidth ?? desktopWidths[desktopWidths.length - 1]),
  };
}

/** Slides that have an image, sorted by `order` (same rule as Noob's Hero Builder). */
export function heroSlides(hero?: HeroData | null): HeroSlide[] {
  return (Array.isArray(hero?.slides) ? hero!.slides! : [])
    .filter((s) => s && s.image)
    .slice()
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
}

/**
 * Data for the two <link rel="preload"> tags for the first slide (null when the first
 * slide is a plain URL/path or there are no slides). Use HeroPreload.astro for markup.
 */
export function heroPreload(hero: HeroData | null | undefined, imageUrl: ImageUrlFn, cfg: HeroSourcesConfig = {}) {
  const first = heroSlides(hero)[0];
  if (!first) return null;
  const s = heroSources(first.image, imageUrl, cfg);
  if (s.external) return null;
  return {
    mobile: { media: s.mobileMedia, imagesrcset: s.mobileSrcset },
    desktop: { media: HERO_DESKTOP_MEDIA, imagesrcset: s.desktopSrcset },
  };
}

/**
 * A ready `sourcesConfig` for `<Hero media="frame">` with a square-ish frame up to ~480px wide (v1.2.0):
 * square crops (also on phones, so a circle is not a cropped portrait), small widths, and a `sizes`
 * that matches. Pass the SAME object to `Hero` and `HeroPreload`. Spread it to tweak:
 * `{ ...HERO_FRAME_SOURCES, desktopRatio: [4, 5], mobileRatio: [4, 5] }`.
 */
export const HERO_FRAME_SOURCES: HeroSourcesConfig = {
  desktopRatio: [960, 960],
  mobileRatio: [1, 1],
  desktopWidths: [480, 720, 960],
  mobileWidths: [360, 480, 720],
  srcWidth: 720,
  sizes: "(max-width: 900px) 80vw, 480px",
};
