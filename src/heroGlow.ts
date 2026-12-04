// Decorative "glow" blobs (blurred circles) for Hero and PageHero. Pure functions, no Astro dependency.
// Added in v1.1.0 for MyTrip's hero__glow--a/b. Off unless a site passes `glow` / `glowFallback`.
import type { HeroGlowBlob } from "./types";

const px = (v: number | string | undefined): string | undefined =>
  v === undefined || v === null || v === "" ? undefined : typeof v === "number" ? `${v}px` : v;

/** The two default home-hero blobs (used when `glow={true}`). Colours come from --hero-glow-a / --hero-glow-b, else --hero-accent. */
export const HERO_GLOW_DEFAULT: HeroGlowBlob[] = [
  { size: 460, color: "var(--hero-glow-a, var(--hero-accent, #c87941))", opacity: 0.55, top: -160, right: -120 },
  { size: 380, color: "var(--hero-glow-b, var(--hero-accent, #c87941))", opacity: 0.32, bottom: -180, left: -100 },
];

/** The single default PageHero fallback blob (used when `glowFallback={true}`). */
export const PAGE_HERO_GLOW_DEFAULT: HeroGlowBlob[] = [
  { size: 420, color: "var(--hero-glow-a, var(--hero-accent, #c87941))", opacity: 0.5, top: -180, right: -80 },
];

/** Inline style strings, one per blob. `true` = defaults, `false`/undefined/[] = none. */
export function heroGlowStyles(glow: boolean | HeroGlowBlob[] | null | undefined, defaults: HeroGlowBlob[]): string[] {
  const blobs = glow === true ? defaults : Array.isArray(glow) ? glow : [];
  return blobs.map((b) => {
    const size = px(b.size ?? 420)!;
    const parts = [
      "position:absolute",
      "border-radius:50%",
      `filter:blur(${px(b.blur ?? 90)})`,
      `opacity:${b.opacity ?? 0.5}`,
      `width:${size}`,
      `height:${size}`,
      `background:${b.color ?? "var(--hero-glow-a, var(--hero-accent, #c87941))"}`,
    ];
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const v = px(b[side]);
      if (v) parts.push(`${side}:${v}`);
    }
    return parts.join(";");
  });
}
