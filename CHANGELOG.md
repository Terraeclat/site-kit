# Changelog

All notable changes, per package. Tags: `<package>-v<version>` (e.g. `hero-v1.1.0`).

## hero-v1.1.0 — 2026-12-03

Task SS-3a2. Backward compatible with 1.0.0: with no new prop the rendered markup is identical (checked on Noob's 47 built pages: markup outside `<style>` byte-identical to 1.0.0; home hero 0 pixels different from Noob's original local hero at 375/768/1440). Goal: MyTrip's home hero and PageHero reproduce pixel-for-pixel (0 differing pixels, same page heights, at 375/768/1440 on home, about, credits).

### Added
- `Hero` props: `layout="flow"` (in-flow, height follows content, stacks on mobile; `aside` slot for a second column), `typography="site"` (no inline font/spacing/case; hook classes), `scrim` (custom CSS background for blank overlay), `glow` (decorative blurred blobs), `objectPosition`, `fallbackHrefs`, `sourcesConfig.srcWidth`, slot `cta-icon`, `classes.inner/copy/kicker/headline/sub/actions`.
- `PageHero` props: `layout="flow"`, `typography`, `ratio` (`null` = no forced crop), `widths`, `srcWidth`, `objectPosition`, `scrim`, `glowFallback`.
- `@site-kit/hero/heroGlow` (`heroGlowStyles`, defaults), CSS variables listed in the README (`--hero-flow-pad*`, `--hero-split-*`, `--hero-object-position`, `--hero-page-*`, `--hero-glow-*`, `--hero-headline-max`).
- Fixtures and 46 new test assertions (134 total).

### Changed (behaviour)
- **A CTA with a label but no href is no longer rendered** (1.0.0 rendered `href="#"`). Give `fallbackHrefs` to keep a button. Noob's content has hrefs on every CTA, so nothing changes there.
- `.hero-img` gets `object-position: var(--hero-object-position, center)` (same as the default). `PageHero` falls back to `--hero-object-position` via `--hero-page-object-position`.
- Internal: `HeroText` split into `HeroText` + `HeroCopy`; new internal `HeroGlow`.

## hero-v1.0.0 — 2026-12-03

First release. Extracted from Noob District's Hero Builder (`noob-district-site`, branch `v2`, commit `ae4041d`) and the "Apply Hero Overlay Control" v2.0 library (`26STU/library/Web/hero-overlay`). Task SS-3a.

### Added
- `Hero.astro`: props `{ hero, imageUrl, sources?, sourcesConfig?, overlayStyle?, minHeight?, classes?, id?, class? }`. Data shape = Noob `home.json` `hero` (`timing`, `default`, `slides[]`). 1 slide renders static markup: no arrows, dots, slideshow CSS or JavaScript. 2+ slides render Noob's slideshow (autoplay, arrows, dots, swipe, `prefers-reduced-motion`, `aria-hidden` + `inert`, first slide `fetchpriority="high"`, later slides lazy via `data-*`). One real `<h1>`.
- `PageHero.astro`: inner-page header (one optional image, one `<h1>`, no JS, same overlay controls). New; Noob's service-page heroes and MyTrip's `PageHero` were site-specific markup.
- `HeroPreload.astro` + `heroPreload()`: the two LCP `<link rel="preload">` tags, using the same URLs as the hero.
- `@site-kit/hero/cloudinary`: `cloudinaryUrl(cloudName)` default image adapter (same URLs as Noob's `cld()`). The component has no Cloudinary import: sites pass any `imageUrl(id, {w, h})` function.
- `@site-kit/hero/tina`: `heroField(opts)`, `pageHeroField(opts)`, plus the overlay field helpers `heroGroupFields`, `heroSharedFields`, `heroOverlayFields`. Field names and labels match Noob's HERO BUILDER block, so existing content stays valid.
- `@site-kit/hero/types`, `@site-kit/hero/heroImages` (`heroSources`, `heroSlides`, `heroPreload`).
- Site colours and fonts only through `--hero-*` CSS variables (table in `packages/hero/README.md`).
- `fixtures/basic` build test, `scripts/release.sh`, `scripts/test-install.sh`.

### One canonical `heroOverlay.ts` (merge of Noob's copy and library v2.0)
Both versions were diffed; every export of both is kept.

| Feature | Noob `src/lib/heroOverlay.ts` | Library v2.0 | Canonical v1.0.0 |
|---|---|---|---|
| `HERO_POS`, `heroPos`, 9 anchors | yes | yes | kept (identical) |
| Theme `custom` + `textColor` | yes | no | kept (also in `resolveHeroOverlay`) |
| Per-group colour + size (`kickerColor`, `headlineSize`, ...) | no | yes | kept |
| `imageOpacity` | no | yes | kept |
| `resolveHeroOverlay`, `heroGroupStyle`, `heroSize`, `heroImageOpacity`, `heroIsSet` | no | yes | kept |
| Measure: `heroMeasureVars`, `HERO_MEASURE_OPTIONS` | yes | no | kept |
| `heroBlockAlign` | yes | no | kept |
| `heroTheme(theme, textColor)` returning `{kicker, head, sub}` | yes, literal hex | no (`heroThemeColors` returns `{kicker, headline, sub}`) | both kept; both now emit `var(--hero-..., fallback)` |
| `HERO_BRAND_SCRIM` | yes, literal | no | kept (computed, var-based) |
| Scrim colours | hard-coded `26,16,9` / `245,240,232` | `--hero-scrim-rgb` / `--hero-scrim-light-rgb` | CSS variables (library way) |
| `heroScrim`: overlay 0 means | **brand gradient** | **fully see-through** | **both**, chosen by `overlayStyle` (see below) |
| Scrim shapes | brand only | `2-stop`, `3-stop` | `brand`, `2-stop`, `3-stop` |

**The one real conflict is `heroScrim` and `overlay: 0`.** Noob's live home hero has `overlay: 0` and relies on the brand gradient for legibility; library v2 deliberately made 0 see-through. Resolution: a new shape value `brand` reproduces Noob's maths exactly (0 = base gradient `.30/.62/.97`, higher = deeper). `Hero.astro` defaults `overlayStyle` to `brand`, so Noob's existing content renders identically; `PageHero.astro` defaults to `2-stop` (library/MyTrip behaviour). A site can flip the Hero default with the `overlayStyle` prop, and any slide can override it with the `overlayStyle` field. `heroScrim(theme, overlay)` called without a style keeps the v2 meaning.

### Fixed (vs Noob's Hero.astro)
- **Slides 2+ were not actually deferred.** The slideshow's initial `show(0)` called `loadRest()`, so slides 2-6 downloaded as soon as the script ran, defeating the "fetch after window load" rule of B5.4 and competing with the LCP image. Measured on the Noob home page with a headless browser: 7 image requests by DOMContentLoaded+60 ms in Noob's version, 2 in the module (slide 1 only); all 7 by 1 s after load in both.
- The script now handles every `.site-hero[data-hero-slideshow]` on the page (Noob's selected only the first `.nd-hero`).
- Slideshow CSS, arrows, dots and script only ship on pages whose hero has 2+ slides.

### Changed (vs Noob's Hero.astro; no visual change)
- Root class `nd-hero` is now `site-hero`; the section carries `data-hero-slideshow` when it has 2+ slides.
- Colours, fonts and the hero background are `--hero-*` variables (with fallbacks) instead of hex literals. A site that wants its old look defines the variables once (table in the package README). Noob needs: `--hero-scrim-rgb:26,16,9; --hero-scrim-light-rgb:245,240,232; --hero-kicker:#E8956A; --hero-on-dark-sub:rgba(240,232,218,.82); --hero-kicker-alt:#C87941; --hero-on-light-head:#1A1009; --hero-on-light-sub:rgba(26,16,9,.82); --hero-accent:var(--amber); --hero-bg:#1A1009; --hero-font-head:var(--serif); --hero-kicker-size:var(--fs-2xs)`.
- Hard-coded Noob CTA defaults (`/contact/rfq`, `#how-it-works`) are gone: a CTA with a label and no `href` links to `#`.
- Noob's global classes (`.wrap`, `.btn-primary`, `.btn-outline-light`) are now optional: pass `classes={{ wrap, primary, secondary }}` to keep them, otherwise the module's own `.hero-wrap` / `.hero-cta--primary` / `.hero-cta--outline` are used. CTA size/padding moved from inline styles into the `.hero-cta` CSS rule (same values).
- The slideshow script is TypeScript, inline-bundled by Astro (same as before: `<script type="module">`).

### Known gaps / follow-ups
- `timing.transition` (`slide`, `kenburns`) and the slide `link` field exist in the Tina schema (matching Noob) but, as in Noob, only `crossfade` is rendered and `link` is ignored.
- `PageHero` is new and has not been compared against a live page; Noob's service pages and MyTrip's `PageHero` (glow background, `CloudImage`) still need their own migration pass (SS-5a/5b decide).
- Embla Carousel (spec section 3) was not adopted: no bugs in Noob's slideshow needed it, only the deferral bug above.
