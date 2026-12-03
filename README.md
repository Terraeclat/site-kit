# @site-kit/hero

The hero for every Astro + TinaCMS site: one module, fixed once, updated everywhere by version bump.

- `Hero.astro`: home hero, 1 to N slides. **1 slide = static** (no arrows, dots, slideshow CSS or JS). 2+ = cross-fade slideshow.
- `PageHero.astro`: inner-page header (one optional image, one `<h1>`, no JS).
- `heroOverlay`: text position, theme, per-group colour/size, transparency layer, image opacity, headline measure.
- `tina`: the Tina schema (`heroField()`, `pageHeroField()`), so CMS fields can't drift from the component.
- Image host adapter: you pass `imageUrl(id, {w, h})`; `cloudinaryUrl(cloudName)` is provided.

Ships source (`.astro` / `.ts`). Astro compiles it from `node_modules` (the package has the `astro-component` keyword). Peer deps: `astro ^7`, `tinacms ^3` (optional, only for your own `tina/config.ts`).

## Install

```json
"dependencies": { "@site-kit/hero": "github:Terraeclat/site-kit#hero-v1.1.0" }
```

then `npm install`. Pin the tag; Renovate proposes bumps by pull request.

## Use

`src/lib/image.ts`
```ts
import { cloudinaryUrl } from "@site-kit/hero/cloudinary";
export const imageUrl = cloudinaryUrl("your-cloud-name");
```

`src/pages/index.astro`
```astro
---
import Hero from "@site-kit/hero/Hero.astro";
import HeroPreload from "@site-kit/hero/HeroPreload.astro";
import home from "../../content/pages/home.json";
import { imageUrl } from "../lib/image";
---
<Layout>
  <Fragment slot="head"><HeroPreload hero={home.hero} imageUrl={imageUrl} /></Fragment>  <!-- LCP preload, B5.4 -->
  <Hero hero={home.hero} imageUrl={imageUrl} />
</Layout>
```

`tina/config.ts` (inside the `page` collection's `fields`)
```ts
import { heroField } from "@site-kit/hero/tina";
fields: [ heroField(), /* ... */ ]
```

Inner pages:
```astro
import PageHero from "@site-kit/hero/PageHero.astro";
<PageHero title="Sourcing" kicker="Services" lead="..." image="folder/photo" alt="..." imageUrl={imageUrl} />
<PageHero {...page.pageHero} imageUrl={imageUrl} />     <!-- fields from pageHeroField() -->
```
`PageHero` throws a clear error if `image` is a public id and `imageUrl` is missing. The prop is `image`, never `slot` (reserved by Astro).

## Data shape (Noob `home.json` `hero`)

```jsonc
{
  "timing":  { "slideSeconds": 6, "transition": "crossfade", "autoplay": true },
  "default": { "kicker": "", "headline": "Line one\nLine two", "subheadline": "",
               "ctaPrimary": { "label": "", "href": "" }, "ctaSecondary": { "label": "", "href": "" },
               "textPosition": "bottom-left", "textTheme": "light-on-dark", "textColor": "", "overlay": 0 },
  "slides":  [ { "image": "cloudinary/public-id | https://... | /path.jpg", "alt": "", "order": 1 /* + any default field to override */ } ]
}
```
- Slides without an `image` are ignored; slides are sorted by `order`.
- Per-slide fields override `default` field by field. If no slide overrides text, one static text block sits above the cross-fade (no flicker); otherwise each slide carries its own text layer.
- Optional v2 fields on `default` and any slide: `kickerColor/kickerSize`, `headlineColor/headlineSize`, `subColor/subSize` (px), `overlayStyle` (`brand` | `2-stop` | `3-stop`), `imageOpacity` (0-100), `heroMeasure` (`tight` | `default` | `wide`). All optional; blank = the default look.
- Not rendered yet (same as Noob): `timing.transition` other than crossfade, slide `link`.

## Props

`Hero.astro`

| Prop | Default | |
|---|---|---|
| `hero` | required | the object above |
| `imageUrl` | required | `(id, { w, h? }) => url`; URLs and `/paths` in the data bypass it |
| `sources` | | `(image) => HeroSources`, replaces the srcset builder |
| `sourcesConfig` | 480/768/1080 phone (9:16), 1280/1600/1920 desktop (1920x900) | widths and ratios for the default builder |
| `overlayStyle` | `"brand"` | scrim shape when a slide leaves it blank. `brand`: overlay 0 = base dark gradient (Noob). `2-stop`/`3-stop`: overlay 0 = see-through |
| `minHeight` | `max(680px,92vh)` | |
| `classes` | `{}` | `{ wrap, primary, secondary }` site classes to use instead of the module's; v1.1.0 adds `inner, copy, kicker, headline, sub, actions` (see below) |
| `id`, `class` | `hero` | |
| `layout` (1.1.0) | `"overlay"` | `"flow"`: content in the normal flow, height follows content, stacks on phones |
| `typography` (1.1.0) | `"module"` | `"site"`: no inline font weight/size/line-height/spacing, no uppercase/tracking CTAs |
| `scrim` (1.1.0) | | custom CSS background used when a slide's `overlay` is blank (an explicit overlay, even 0, wins) |
| `glow` (1.1.0) | off | `true` (two default blobs) or `[{ size, color, opacity, blur, top, right, bottom, left }]` |
| `objectPosition` (1.1.0) | | inline `object-position` of the photo. Responsive: set `--hero-object-position` in CSS |
| `fallbackHrefs` (1.1.0) | | `{ primary, secondary }` used when a CTA has a label but no href |
| `sourcesConfig.srcWidth` (1.1.0) | last desktop width | width for the plain `src` |
| `minHeight` | overlay `max(680px,92vh)`; flow: none | |
| slots (1.1.0) | | `aside` (second column, flow only), `cta-icon` (after the primary label) |

`PageHero.astro`: `title` (the h1), `kicker`, `lead`, `image`, `alt`, `imageUrl`, every overlay field, `heroMeasure`, `overlayStyle` (default `2-stop`), `defaultPosition` (default `center-left`; none in flow), `minHeight` (default `var(--hero-page-min-height,50vh)`; none in flow), `classes`, `class`. v1.1.0 adds `layout` (`"flow"` = height follows content), `typography`, `ratio` (default `[16,9]`; `null` = no forced crop height and no width/height attrs), `widths` (default `[768,1280,1920]`), `srcWidth` (default 1920), `objectPosition`, `scrim`, `glowFallback` (blobs drawn only when there is no image).

## v1.1.0: in-flow layout, aside column, site typography

For sites whose hero is content-height with its own typography (MyTrip):

```astro
<Hero hero={data} imageUrl={imageUrl} layout="flow" typography="site" overlayStyle="2-stop" class="hero"
  scrim="linear-gradient(120deg, rgba(7,21,40,.55), rgba(7,21,40,.25))"
  glow={[{ size: 460, color: "#14539e", opacity: .55, top: -160, right: -120 }]}
  classes={{ wrap: "container", inner: "hero__inner", copy: "hero__copy", kicker: "hero__eyebrow", sub: "hero__lead", actions: "hero__actions", primary: "btn btn--primary", secondary: "btn btn--ghost" }}>
  <Fragment slot="cta-icon"><Icon name="arrow" /></Fragment>
  <aside slot="aside" class="hero__panel" aria-label="At a glance">...</aside>
</Hero>
```
- `layout="flow"`: first slide's text only (per-slide text overrides are ignored; images still slide). With an `aside` slot the container gets `hero-flow--split` (2 columns, stacks at 900px). `textPosition` only sets `text-align` and the vertical alignment between columns.
- `typography="site"`: the module emits only what the CMS sets (group colour/size, measure, sub alignment) and does not force a theme. Hook classes `hero-kicker`, `hero-headline`, `hero-sub`, `hero-actions`, `hero-copy` plus your `classes.*` are emitted (hook classes appear only in flow/site mode, so v1.0.0 markup is unchanged). A CTA with your `classes.primary/secondary` does not get the module `.hero-cta` size/case rules.
- A CTA with a label and no href is not rendered (was `href="#"` in 1.0.0) unless `fallbackHrefs` gives one.
- New CSS variables (all optional): `--hero-flow-pad` / `-md` (<=900px) / `-sm` (<=560px) (defaults `92px 24px 96px` / `70px 24px 76px` / `56px 20px 60px`), `--hero-split-cols` (`1.35fr .9fr`), `--hero-split-gap` / `--hero-split-gap-md` (`56px` / `40px`), `--hero-headline-max` (zero-specificity, any site rule wins), `--hero-object-position`, `--hero-page-object-position` (falls back to the first), `--hero-glow-a`, `--hero-glow-b`, `--hero-page-flow-max` (`820px`), `--hero-page-flow-pad` / `-sm` (`76px 24px` / `56px 20px`, <=700px).
- Not matchable by the module: styles of site-scoped component CSS (Astro scoping): move rules for the hook classes into global CSS when migrating.

## CSS variables (the only way a site colours the hero)

Define in `:root`. Every variable has a fallback, so none is required.

| Variable | Used for | Fallback |
|---|---|---|
| `--hero-bg` | panel behind images (and PageHero with no image) | `#111` |
| `--hero-scrim-rgb` | scrim and arrow colour, `R,G,B` | `16,18,24` |
| `--hero-scrim-dir` | scrim gradient direction | `to bottom` |
| `--hero-scrim-light-rgb` | light wash for `dark-on-light` | `245,245,245` |
| `--hero-kicker` | kicker colour, `light-on-dark` | `#e8956a` |
| `--hero-on-dark-head`, `--hero-on-dark-sub` | headline / sub colour, `light-on-dark` | `#fff`, `rgba(255,255,255,.82)` |
| `--hero-kicker-alt` | kicker colour, `dark-on-light` | `--hero-kicker`, else `#b06a30` |
| `--hero-on-light-head`, `--hero-on-light-sub` | headline / sub, `dark-on-light` | `#1a1a1a`, `rgba(20,20,20,.75)` |
| `--hero-font-head` | headline font stack | Georgia, serif |
| `--hero-kicker-size` | kicker font size | `11px` |
| `--hero-accent`, `--hero-accent-hover`, `--hero-btn-text` | active dot, default primary CTA | `#c87941`, same, `#fff` |
| `--hero-wrap-max`, `--hero-wrap-pad`, `--hero-wrap-pad-sm` | default content wrapper | `1280px`, `48px`, `24px` |
| `--hero-btn-size`, `--hero-btn-pad` | CTA size | `.9rem`, `16px 36px` |
| `--hero-page-min-height` | PageHero height | `50vh` |
| `--measure-display-tight`, `--measure-display-wide` | headline measure (`ch`) when `heroMeasure` is set | none (define in site CSS) |

## Behaviour you can rely on (B5.1-B5.5)

- Slide 1: responsive `<picture>` (phone portrait crop), `fetchpriority="high"`, `loading="eager"`, explicit width/height, no CSS background image. Slides 2+: `data-src`/`data-srcset`, fetched after `window.load` (or when the visitor navigates).
- Inactive image layers `aria-hidden="true"`; inactive text layers also `inert`.
- `prefers-reduced-motion`: no autoplay, no transition. Arrows, dots, swipe still work.
- One `<h1>`: the first slide's headline; other slides use a styled `<div>`.

## Upgrade steps (site side)

1. Renovate PR bumps the tag (or edit it by hand), CI/`npm run build`.
2. Read the CHANGELOG entry. Breaking changes will be marked and the major version bumped (`hero-v2.0.0`).
3. Build locally (`npx tinacms build --local --skip-cloud-checks --skip-search-index && npx astro build`), eyeball the home hero at 375/768/1440.
4. Merge, push when credits allow.

## Migrating a site that has its own hero (e.g. Noob)

1. Add the variables from the table above to `:root` with the site's old hex values.
2. Replace the local `Hero.astro` with the 5-line wrapper that passes `home.hero`, `imageUrl` and `classes` for any site classes you want to keep.
3. In the Tina config replace the HERO BUILDER object with `heroField()`. Content stays valid; v2 fields appear as optional extras.
4. Service-page heroes that import `heroPos/heroTheme/heroScrim/heroMeasureVars/heroBlockAlign` can import them from `@site-kit/hero/heroOverlay`; call `heroScrim(theme, overlay, "brand")` to keep the old "0 = brand gradient" meaning, and `heroTheme()` still returns `{ kicker, head, sub }`.
5. Delete the site's `heroImages.ts` / `heroOverlay.ts` copies.
6. Build and compare `dist/index.html` before/after (expected: only inline-style formatting, `var()` colours, class `nd-hero` to `site-hero`).

## Release (maintainers)

See the root README: `bash scripts/release.sh hero` then push the tag.
