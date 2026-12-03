// =============================================================================
// heroOverlay.ts — canonical hero text-overlay logic for @site-kit/hero.
// Pure functions, no Astro/DOM dependency. Palette-agnostic: every colour comes
// from a --hero-* CSS variable with a baked-in fallback.
//
// This is the ONE merged version of:
//   • "Apply Hero Overlay Control" v2.0 (26STU/library/Web/hero-overlay)   — per-group
//     colour/size, transparency layer (0 = see-through), imageOpacity, 2-/3-stop scrims
//   • Noob District src/lib/heroOverlay.ts                                  — "custom"
//     theme + textColor, the legacy "brand" scrim (0 = brand gradient), measure
//     tokens (heroMeasureVars), block alignment (heroBlockAlign), heroTheme()
// Every export from both lives here. The only name that meant two different things
// is heroScrim(): the v2 meaning is the default; Noob's meaning is style "brand".
// See CHANGELOG.md (hero-v1.0.0) for the merge notes.
//
// ── CSS variables a site may define (all optional) ──
//   --hero-scrim-rgb        scrim colour "R,G,B"        e.g. "26,16,9"        (fallback 16,18,24)
//   --hero-scrim-dir        gradient direction          e.g. "to bottom"      (fallback to bottom)
//   --hero-scrim-light-rgb  light wash for dark-on-light "245,240,232"        (fallback 245,245,245)
//   --hero-kicker / --hero-on-dark-head / --hero-on-dark-sub          (light-on-dark)
//   --hero-kicker-alt / --hero-on-light-head / --hero-on-light-sub    (dark-on-light)
// ── Fields ──
//   kickerColor, kickerSize (px) · headlineColor, headlineSize (px) · subColor, subSize (px)
//   textPosition (9 anchors, shared) · textTheme (light-on-dark | dark-on-light | custom) · textColor
//   overlay (0–100) · overlayStyle (brand | 2-stop | 3-stop) · imageOpacity (0–100)
// =============================================================================

export type HeroGroup = "kicker" | "headline" | "sub";

export interface HeroPos {
  /** cross-axis (vertical) alignment for a flex container */
  v: string;
  /** main-axis (horizontal) alignment for a flex container */
  h: string;
  /** text-align */
  t: string;
}

/** The 9 anchor points -> flex alignment + text-align. */
export const HERO_POS: Record<string, HeroPos> = {
  "bottom-left": { v: "flex-end", h: "flex-start", t: "left" },
  "bottom-center": { v: "flex-end", h: "center", t: "center" },
  "bottom-right": { v: "flex-end", h: "flex-end", t: "right" },
  "center-left": { v: "center", h: "flex-start", t: "left" },
  center: { v: "center", h: "center", t: "center" },
  "center-right": { v: "center", h: "flex-end", t: "right" },
  "top-left": { v: "flex-start", h: "flex-start", t: "left" },
  "top-center": { v: "flex-start", h: "center", t: "center" },
  "top-right": { v: "flex-start", h: "flex-end", t: "right" },
};

/** Position options — mirrored by tina.ts so labels match. */
export const HERO_POSITION_OPTIONS = Object.keys(HERO_POS);

/** Theme options — mirrored by tina.ts. ("custom" = use textColor for every group.) */
export const HERO_THEME_OPTIONS = ["light-on-dark", "dark-on-light", "custom"];

/**
 * Scrim shape options.
 *  "brand"  — Noob's original: overlay 0 = the base brand gradient (.30/.62/.97), raising it deepens it.
 *  "2-stop" — v2 default: simple linear, overlay 0 = fully see-through.
 *  "3-stop" — v2 cinematic light→mid→dark, overlay 0 = see-through; at 100 equals the brand gradient.
 */
export const HERO_OVERLAY_STYLE_OPTIONS = ["brand", "2-stop", "3-stop"];

export function heroIsSet(v: unknown): boolean {
  return v !== undefined && v !== null && v !== "";
}

export function heroPos(position?: string | null): HeroPos {
  return HERO_POS[(position as string) || "bottom-left"] || HERO_POS["bottom-left"];
}

// ── Colours ───────────────────────────────────────────────────────────────────
export interface HeroColors { kicker: string; headline: string; sub: string }

/** Base colours for a theme preset (per group). Values reference CSS vars. */
export function heroThemeColors(theme?: string | null, textColor?: string | null): HeroColors {
  const th = theme || "light-on-dark";
  if (th === "custom") {
    const c = textColor || "#FFFFFF";
    return { kicker: c, headline: c, sub: c };
  }
  if (th === "dark-on-light") {
    return {
      kicker: "var(--hero-kicker-alt, var(--hero-kicker, #b06a30))",
      headline: "var(--hero-on-light-head, #1a1a1a)",
      sub: "var(--hero-on-light-sub, rgba(20,20,20,.75))",
    };
  }
  return {
    kicker: "var(--hero-kicker, #e8956a)",
    headline: "var(--hero-on-dark-head, #ffffff)",
    sub: "var(--hero-on-dark-sub, rgba(255,255,255,.82))",
  };
}

/** Noob-compatible shape of heroThemeColors ({ kicker, head, sub }). Now var()-based. */
export function heroTheme(theme?: string | null, textColor?: string | null): { kicker: string; head: string; sub: string } {
  const c = heroThemeColors(theme, textColor);
  return { kicker: c.kicker, head: c.headline, sub: c.sub };
}

/** Size field (px number) -> CSS font-size, or null when unset. */
export function heroSize(px?: number | string | null): string | null {
  if (!heroIsSet(px)) return null;
  const n = Number(px);
  return Number.isFinite(n) && n > 0 ? `${n}px` : null;
}

// ── Scrim (transparency layer) ───────────────────────────────────────────────
const clamp01 = (overlay?: number | string | null) => Math.max(0, Math.min(100, Number(overlay) || 0)) / 100;

/**
 * Background for the layer between photo and text.
 *   style "2-stop" (default) / "3-stop": overlay 0 or unset → "none" (see-through); > 0 darkens
 *     (dark-on-light: a light wash). Colour/direction come from CSS vars.
 *   style "brand": overlay 0 or unset → the base brand gradient (never "none" for light-on-dark);
 *     > 0 deepens it. dark-on-light shows a wash only when overlay > 0. (Noob's original maths.)
 */
export function heroScrim(
  theme?: string | null,
  overlay?: number | string | null,
  style?: string | null,
): string {
  const ov = clamp01(overlay);
  const st = style || "2-stop";
  const dir = "var(--hero-scrim-dir, to bottom)";
  const dark = (theme || "light-on-dark") !== "dark-on-light";
  if (st === "brand") {
    if (!dark) {
      const lrgb = "var(--hero-scrim-light-rgb, 245,245,245)";
      return ov > 0 ? `linear-gradient(${dir}, rgba(${lrgb},0) 0%, rgba(${lrgb},${(0.55 * ov + 0.25).toFixed(3)}) 100%)` : "none";
    }
    const rgb = "var(--hero-scrim-rgb, 16,18,24)";
    const a = (base: number, add: number) => Math.min(1, base + add * ov).toFixed(3);
    return `linear-gradient(${dir}, rgba(${rgb},${a(0.3, 0.3)}) 0%, rgba(${rgb},${a(0.62, 0.33)}) 55%, rgba(${rgb},${a(0.97, 0.03)}) 100%)`;
  }
  if (ov === 0) return "none";
  if (!dark) {
    const lrgb = "var(--hero-scrim-light-rgb, 245,245,245)";
    return `linear-gradient(${dir}, rgba(${lrgb},0) 0%, rgba(${lrgb},${(0.85 * ov).toFixed(3)}) 100%)`;
  }
  const rgb = "var(--hero-scrim-rgb, 16,18,24)";
  if (st === "3-stop") {
    return `linear-gradient(${dir}, rgba(${rgb},${(0.30 * ov).toFixed(3)}) 0%, rgba(${rgb},${(0.62 * ov).toFixed(3)}) 55%, rgba(${rgb},${(0.97 * ov).toFixed(3)}) 100%)`;
  }
  return `linear-gradient(${dir}, rgba(${rgb},${(0.45 * ov).toFixed(3)}) 0%, rgba(${rgb},${(0.85 * ov).toFixed(3)}) 100%)`;
}

/** The base brand gradient (Noob's overlay-0 look), as a var()-based string. */
export const HERO_BRAND_SCRIM = heroScrim("light-on-dark", 0, "brand");

/** Hero photo opacity (0–100) -> CSS opacity string, or null when unset. */
export function heroImageOpacity(pct?: number | string | null): string | null {
  if (!heroIsSet(pct)) return null;
  const v = Math.max(0, Math.min(100, Number(pct)));
  return (v / 100).toFixed(3);
}

// ── Display measure (Noob, B5.3) ──────────────────────────────────────────────
// Headline width as characters-per-line; line COUNT comes from measure +
// `text-wrap: balance`, never from "\n" in CMS content. The `ch` tokens
// (--measure-display-tight / --measure-display-wide) live in the site's global CSS.

/** Measure options — mirrored by tina.ts. */
export const HERO_MEASURE_OPTIONS = ["tight", "default", "wide"];

/** Wrapper max-width that must accompany each measure (measure + 96px padding, rounded up). */
const HERO_BOX: Record<string, string> = { tight: "820px", default: "820px", wide: "1140px" };

/** CSS custom properties for a measure; "" for the default so untouched pages emit nothing. */
export function heroMeasureVars(measure?: string | null): string {
  const m = (measure as string) || "default";
  if (!(m in HERO_BOX) || m === "default") return "";
  const token = m === "wide" ? "--measure-display-wide" : "--measure-display-tight";
  return `--hero-measure:var(${token});--hero-box:${HERO_BOX[m]}`;
}

/**
 * Auto-margin alignment for width-constrained text (a block with max-width no longer
 * fills its parent, so text-align alone cannot position it). "" when no position is set.
 */
export function heroBlockAlign(position?: string | null): string {
  if (!position) return "";
  const t = heroPos(position).t;
  if (t === "left") return "margin-left:0;margin-right:auto";
  if (t === "right") return "margin-left:auto;margin-right:0";
  return "margin-left:auto;margin-right:auto";
}

// ── One-call resolver ────────────────────────────────────────────────────────
export interface HeroOverlayInput {
  textPosition?: string | null;
  textTheme?: string | null;
  textColor?: string | null;      // used when textTheme = "custom"
  overlay?: number | string | null;
  overlayStyle?: string | null;   // "brand" | "2-stop" | "3-stop"
  imageOpacity?: number | string | null;
  kickerColor?: string | null;
  kickerSize?: number | string | null;
  headlineColor?: string | null;
  headlineSize?: number | string | null;
  subColor?: string | null;
  subSize?: number | string | null;
}
export interface HeroGroupStyle { color: string | null; size: string | null }
export interface HeroOverlayResolved {
  pos: HeroPos;
  hasPosition: boolean;
  subAlign: string;
  scrim: string;            // "none" when transparent
  hasScrim: boolean;        // scrim is something other than "none"
  overlaySet: boolean;      // overlay field is set at all (incl. 0): set 0 => force see-through; blank => keep CSS default
  imageOpacity: string | null;
  hasImageOpacity: boolean;
  groups: Record<HeroGroup, HeroGroupStyle>;
}

/**
 * Resolve a hero's overlay settings. Per-group colour = explicit override, else the
 * theme colour when a theme is set, else null (component keeps its CSS colour).
 * `defaults.overlayStyle` is used when the input leaves overlayStyle blank.
 */
export function resolveHeroOverlay(
  f: HeroOverlayInput = {},
  defaults: { overlayStyle?: string } = {},
): HeroOverlayResolved {
  const hasPosition = heroIsSet(f.textPosition);
  const themeSet = heroIsSet(f.textTheme);
  const themeCols = heroThemeColors(f.textTheme, f.textColor);
  const pos = heroPos(f.textPosition);
  const subAlign =
    hasPosition && pos.t === "left" ? "margin-left:0;margin-right:auto"
      : hasPosition && pos.t === "right" ? "margin-left:auto;margin-right:0"
      : "";
  const groupColor = (override: string | null | undefined, base: string): string | null =>
    heroIsSet(override) ? String(override) : themeSet ? base : null;
  const scrim = heroScrim(f.textTheme, f.overlay, heroIsSet(f.overlayStyle) ? f.overlayStyle : defaults.overlayStyle);
  return {
    pos,
    hasPosition,
    subAlign,
    scrim,
    hasScrim: scrim !== "none",
    overlaySet: heroIsSet(f.overlay),
    imageOpacity: heroImageOpacity(f.imageOpacity),
    hasImageOpacity: heroIsSet(f.imageOpacity),
    groups: {
      kicker: { color: groupColor(f.kickerColor, themeCols.kicker), size: heroSize(f.kickerSize) },
      headline: { color: groupColor(f.headlineColor, themeCols.headline), size: heroSize(f.headlineSize) },
      sub: { color: groupColor(f.subColor, themeCols.sub), size: heroSize(f.subSize) },
    },
  };
}

/** Build an inline style string for a group (color/size + optional extra), or undefined. */
export function heroGroupStyle(g: HeroGroupStyle, extra = ""): string | undefined {
  const s = [extra, g.color ? `color:${g.color}` : "", g.size ? `font-size:${g.size}` : ""]
    .filter(Boolean)
    .join(";");
  return s || undefined;
}
