# Changelog

All notable changes, per package. Tags: `<package>-v<version>` (e.g. `hero-v1.1.0`).

## photo-v0.3.0 — 2026-12-09

Task MW T12b (install of T12). New package `packages/photo` (`@site-kit/photo` 0.3.0, Photo Studio), copied unchanged from the 4 Dec draft `26PTU/MW-MOBA-Web/outputs/scripts/2026-12-04_MW_draft_t12-photo-studio/`. Package tests 28 passed (rebuilt `src/admin/ui.js` byte-identical); hero fixture suite still 228 passed. Root `package-lock.json` gains `@netlify/blobs`. Not tagged or pushed yet: `bash scripts/release.sh photo` creates `photo-v0.3.0`. See `packages/photo/README.md` and `packages/photo/CHANGELOG.md`.

## hero-v1.2.1 — 2026-12-09

Task MW T25 (MOBA final check, axe critical). Patch release; no prop or API change.

### Fixed
- Slide dots: the wrapper was `role="tablist"` with plain buttons (axe critical `aria-required-children`). Now `role="group"` (label "Choose slide"); the active dot carries `aria-current="true"`, kept in sync by the slideshow script; dot labels read "Slide N of M".
- Dot hit area 24x24 px (WCAG 2.5.8) around the same 9 px visible dot (drawn by `::after`); visible focus ring on keyboard focus. Dots sit 8 px lower and closer together so the row looks as before.

Tested: fixture suite 228 passed; axe (wcag2a/aa, wcag22aa, best-practice) on `/two/` and `/frame/` at 390 and 1280 px: no dot or ARIA violations (the fixture's own placeholder text colour still flags `color-contrast`, as on pages without dots); clicking dot 2 moves `aria-current`; no sideways scroll, 0 page errors.

## hero-v1.2.0 — 2026-12-04

Task SS-3a3. Backward compatible with 1.1.0 (and 1.0.0): with none of the new props the rendered HTML is identical. Proof, built from `git archive` of each site with the module swapped in `node_modules` (1.0.0 for Noob `v2`, 1.1.0 for the rest): markup outside `<style>` byte-identical on every page (Noob 46, MyTrip `v3` 17, HEKP 187, HPW 2, EA 2, PA 2); Playwright pixel comparison of the home hero (viewport and hero element) at 375/768/1440 on each site, every look (HPW 3, EA 4, PA 3), plus MyTrip's `/about`, `/credits`, `/for-operators` PageHeros: 0 differing pixels in a matching render pair for every capture (Chromium has a few pixels of run-to-run noise on HPW; each capture was taken 3 times per side).

Why: three rebuilt previews fought the module with `!important` over inline layer styles, `display:contents` wrappers and a hidden `<h1>` + `aria-hidden` copy of the headline, because a headline could not contain markup, was always an `<h1>`, and the photo could only be a full-bleed background.

### Added
- `headlineAs` (`Hero`, `PageHero`): `"h1"` (default) | `"h2"` | `"p"` | `"div"`. Not `h1` = the module renders no `<h1>`; the site must have exactly one elsewhere. Only the first slide's headline is that element.
- Rich headline: `richHeadline` prop (+ `heroField({ richHeadline: true })` / `pageHeroField({ richHeadline: true })` labels and help text). Mark-up in the plain headline string: newline = `<span class="hero-line">`, `*word*` = `<em class="hero-accent">`, `**word**` = `<strong class="hero-strong">`, `\*` = literal. HTML is never parsed (escaped as text), so no sanitiser is needed. `parseRichHeadline`, `plainHeadline` exported from `@site-kit/hero` (and `@site-kit/hero/richHeadline`).
- Slot `headline` (`Hero`, `PageHero`): replaces the headline content; wins over the data text and `richHeadline`.
- `media="frame"` + `frame="circle" | "rounded" | "none"` (`Hero`, `layout="flow"` only): slides inside `.hero-frame > .hero-frame__media` in the content grid, after the copy, before the `aside`. Same LCP, alt, lazy-slide and slideshow rules as the background image (arrows and dots inside the frame, no JS for 1 slide). Slot `frame` for decoration inside the frame. Variables `--hero-frame-size|ratio|radius|ring|ring-color|shadow|bg`, `--hero-headline-accent`; all rules zero-specificity.
- `sourcesConfig.sizes` (default `"100vw"`, also read by `HeroPreload`) and `HERO_FRAME_SOURCES` (square crops, small widths, matching `sizes`).
- Fixtures `as-h2|p|div|flow|overrides`, `page-hero-as`, `rich`, `rich-evil`, `rich-plain`, `slot`, `slot-overrides`, `frame`, `frame-three`, `frame-ext`; 94 new assertions (228 total).

### Changed (behaviour)
- None for existing usage. `media="frame"` with `layout="overlay"` throws a build error naming the fix. An invalid `headlineAs`, `media` or `frame` value throws.

### Notes
- The CSS for rich headlines and frames is emitted as `is:inline` styles, only where used. A bundled `<style>` would be added to every page that imports `Hero`, and past Astro's 4 kB inline threshold it adds a stylesheet request to every existing home page (seen in the first test build, fixed).
- The frame's layer rules repeat `Hero.astro`'s scoped layer rules: scoped CSS does not reach elements rendered by a child component.
- Prototypes (workspace only, not committed to any site): HPW with `media="frame"` + `richHeadline` drops all 7 hero `!important`s, 0 differing pixels in matching render pairs at 375/768/1440 in all three looks; EA with `richHeadline` + `media="frame"` drops the hidden h1, the `aria-hidden` copy and the 3 glass `!important`s, 0 differing pixels in gallery/classic/showcase, and in glass with `.hero-frame__media{overflow:visible}`. `display:contents` on HPW's `.hero-in`/`.hero-copy` stays (the site's `script` line sits between the module's name and tagline).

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
