# @site-kit/hero

The hero for every Astro + TinaCMS site: one module, fixed once, updated everywhere by version bump.

- `Hero.astro`: home hero, 1 to N slides. **1 slide = static** (no arrows, dots, slideshow CSS or JS). 2+ = cross-fade slideshow.
- `PageHero.astro`: inner-page header (one optional image, one `<h1>`, no JS).
- v1.2.0: the headline element is yours to choose (`headlineAs`), a headline can carry line layout and an accent word (`richHeadline` / `headline` slot), and the photo can sit in a frame in the content grid (`media="frame"`).
- `heroOverlay`: text position, theme, per-group colour/size, transparency layer, image opacity, headline measure.
- `tina`: the Tina schema (`heroField()`, `pageHeroField()`), so CMS fields can't drift from the component.
- Image host adapter: you pass `imageUrl(id, {w, h})`; `cloudinaryUrl(cloudName)` is provided.

Ships source (`.astro` / `.ts`). Astro compiles it from `node_modules` (the package has the `astro-component` keyword). Peer deps: `astro ^7`, `tinacms ^3` (optional, only for your own `tina/config.ts`).

## Install

```json
"dependencies": { "@site-kit/hero": "github:Terraeclat/site-kit#hero-v1.2.0" }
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
| `headlineAs` (1.2.0) | `"h1"` | `"h1"` \| `"h2"` \| `"p"` \| `"div"`. Not `h1` = the module renders **no** h1; your page must have exactly one elsewhere |
| `richHeadline` (1.2.0) | off | headline text uses the mark-up in "Rich headline" below |
| slot `headline` (1.2.0) | | replaces the headline content (wins over the data text and over `richHeadline`) |
| `media` (1.2.0) | `"background"` | `"frame"`: slides inside a frame in the content grid. Needs `layout="flow"` (throws otherwise) |
| `frame` (1.2.0) | `"circle"` | `"circle"` \| `"rounded"` \| `"none"` (`media="frame"` only) |
| slot `frame` (1.2.0) | | decoration inside the frame element (ring, badge), positioned against the frame |
| `sourcesConfig.sizes` (1.2.0) | `"100vw"` | `sizes` of the slide images; pass the same config to `HeroPreload` |

`PageHero.astro`: `title` (the h1 unless `headlineAs`), `kicker`, `lead`, `image`, `alt`, `imageUrl`, every overlay field, `heroMeasure`, `overlayStyle` (default `2-stop`), `defaultPosition` (default `center-left`; none in flow), `minHeight` (default `var(--hero-page-min-height,50vh)`; none in flow), `classes`, `class`. v1.1.0 adds `layout` (`"flow"` = height follows content), `typography`, `ratio` (default `[16,9]`; `null` = no forced crop height and no width/height attrs), `widths` (default `[768,1280,1920]`), `srcWidth` (default 1920), `objectPosition`, `scrim`, `glowFallback` (blobs drawn only when there is no image).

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

## v1.2.0: headline element, rich headline, framed image

Everything below is opt-in. With none of the new props, a hero renders exactly the same HTML as 1.1.0 (checked on the real sites: markup outside `<style>` byte-identical, home hero 0 pixels different at 375/768/1440; see the CHANGELOG).

### `headlineAs`: which element is the headline

```astro
<Hero hero={home.hero} imageUrl={imageUrl} headlineAs="p" />      <!-- h1 (default) | h2 | p | div -->
<PageHero title="Sourcing" headlineAs="h2" />
```
- Use it when the page's one `<h1>` lives elsewhere (a lead story, the site name). **Then the site owns the h1: the module will not render one.** The module cannot check this for you; the fixture pages show the pattern.
- Only the first slide's headline is that element. Other slides' headlines (per-slide text, `layout="overlay"`) stay styled `<div>`s, so there is never a second heading.
- The hook classes (`hero-headline` + `classes.headline`) are unchanged, so a site rule like `.home-hero .hero-headline{...}` keeps working when the tag changes.

### Rich headline: line layout and an accent word

Two ways, both safe by construction:

**1. `richHeadline` (data stays one plain string; editors get a convention, not HTML).** Turn it on in the page and say so in Tina:

```astro
<Hero hero={home.hero} imageUrl={imageUrl} richHeadline classes={{ headline: "disp" }} />
```
```ts
heroField({ richHeadline: true })      // pageHeroField({ richHeadline: true }) for PageHero
```
| Editor types | Output |
|---|---|
| a new line (Enter) | `<span class="hero-line">` per line (block by default) |
| `*word*` | `<em class="hero-accent">word</em>` (accent colour, not italic) |
| `**word**` | `<strong class="hero-strong">word</strong>` |
| `\*` | a literal `*` |

`Paul Fara⏎Kemp *M'Bow*` renders `<h1 class="hero-headline"><span class="hero-line">Paul Fara</span> <span class="hero-line">Kemp <em class="hero-accent">M&#39;Bow</em></span></h1>`. Rules: lines are trimmed, blank lines dropped, no nesting, an unclosed or space-padded `*` (`5 * 3`) stays literal. **HTML is never parsed**: `<script>`, `<b onclick>` or `<img onerror>` typed into the field come out as visible, escaped text. That is why this is a mark-up convention and not an allow-listed `headlineHtml` field: there is nothing to sanitise, and an editor cannot leave a tag unclosed and break the layout.
- Default CSS (inline, only emitted when `richHeadline` is on, zero specificity so any site rule wins): `.hero-line{display:block}`, `.hero-accent{font-style:normal;color:var(--hero-headline-accent, var(--hero-accent))}`, `.hero-strong{font-weight:700}`. Per-line layout is your CSS: `.hero-line:first-child{...}`, `.hero-line{display:inline}`, a flex column, and so on.
- `plainHeadline(text)` (from `@site-kit/hero`) strips the mark-up for `<title>`, `og:title`, JSON-LD.
- Changing the text of an existing site: add the asterisks in the content (`Kemp *M'Bow*`). Without `richHeadline` a plain headline keeps `<br>` line breaks and literal asterisks.

**2. The `headline` slot (full freedom, markup written in the page).**
```astro
<Hero hero={home.hero} imageUrl={imageUrl} layout="flow" typography="site">
  <Fragment slot="headline">Hanira<br /><span class="given">Halim</span></Fragment>
</Hero>
```
The slot content goes inside the headline element (with its classes and styles); it wins over the data headline and over `richHeadline`. Use it when the headline is not editable in the CMS or needs real markup. In per-slide mode it replaces slide 1's headline only.

### `media="frame"`: the photo inside a frame, not full-bleed

```astro
import { HERO_FRAME_SOURCES } from "@site-kit/hero/heroImages";
<HeroPreload hero={home.hero} imageUrl={imageUrl} sourcesConfig={HERO_FRAME_SOURCES} />
<Hero hero={home.hero} imageUrl={imageUrl} layout="flow" typography="site" media="frame" frame="circle"
      sourcesConfig={HERO_FRAME_SOURCES} class="hero">
  <span slot="frame" class="my-ring"></span>          <!-- optional: decoration inside the frame -->
  <aside slot="aside">...</aside>                     <!-- optional: still works -->
</Hero>
```
```html
<section class="site-hero site-hero--flow hero">
  <div class="hero-wrap hero-flow hero-flow--split hero-flow--frame">
    <div class="hero-copy">…kicker, headline, sub, actions…</div>
    <div class="hero-frame hero-frame--circle">
      <div class="hero-images hero-frame__media"> …slide layers… </div>
      …slot "frame"… arrows + dots (2+ slides)
    </div>
    …slot "aside"…
  </div>
</section>
```
- Needs `layout="flow"` (an overlay hero has no content grid; the build throws a clear error). The frame is the second column of the split grid, after the copy (reading order), so it is a plain grid item you can place with `grid-area`, `order`, `align-self`. With an `aside` too, the aside's children follow the frame and are stacked in column 2 by default.
- Same rules as the background image: slide 1 is a responsive `<picture>` (or a plain `<img>` for URLs/paths) with `fetchpriority="high"`, `loading="eager"` and width/height; slides 2+ are `data-src` and fetched after window load; inactive layers are `aria-hidden`; the alt text is the slide's. 2+ slides: the same cross-fade slideshow (arrows, dots, swipe, autoplay, reduced motion), with the arrows and dots **inside the frame**. A 1-slide frame ships no JavaScript.
- No scrim (there is no full-bleed photo); `glow` still works; `imageOpacity` applies to the photo.
- Crops: pass `sourcesConfig={HERO_FRAME_SOURCES}` (square crops on phones and desktop, 480-960 px widths, matching `sizes`) to **both** `Hero` and `HeroPreload`, or your own; otherwise a circle shows the middle of a 1920x900 landscape crop.
- Styling is variables and zero-specificity rules (`:where`), so a plain site rule wins **without `!important`** and without fighting inline styles (the frame has none, apart from the per-slide image opacity / `objectPosition` that background layers already had):

| Variable | Default | |
|---|---|---|
| `--hero-frame-size` | `min(420px,100%)` | width of the frame |
| `--hero-frame-ratio` | circle `1`, others `4 / 5` | aspect-ratio |
| `--hero-frame-radius` | `24px` | `frame="rounded"` (use `0` for a square frame with a ring) |
| `--hero-frame-ring` | `0px` | ring thickness (a `box-shadow` spread outside the photo) |
| `--hero-frame-ring-color` | `--hero-accent` | |
| `--hero-frame-shadow` | none | a `box-shadow` value |
| `--hero-frame-bg` | `--hero-bg` | colour behind the photo |
| `--hero-headline-accent` | `--hero-accent` | rich headline accent word |

`frame="none"` = no radius, ring or shadow classes at all; style `.hero-frame` / `.hero-frame__media` yourself. Hook classes: `hero-frame`, `hero-frame--circle|rounded|none`, `hero-frame__media` (also carries `hero-images`, which the slideshow script looks for), `hero-flow--frame`.

### Before / after on the real sites

**Excess Art (EA)**: per-line display headline with an accent last word. 1.1: a visually hidden module `<h1>` plus an `aria-hidden` copy built in the page.
```astro
<!-- 1.1.0 -->
const headLines = String(home.hero.default.headline).split("\n")…; const cut = lastLine.lastIndexOf(" ") + 1;
<Hero … classes={{ wrap: "wrap", … }}>
  <div slot="aside" class="vh disp" aria-hidden="true">{headLines.map((l, i) => …<span>{l.slice(0, cut)}<i>{l.slice(cut)}</i></span>…)}</div>
</Hero>
<!-- 1.2.0 -->  content: "Paul Fara\nKemp *M'Bow*"
<Hero … richHeadline media="frame" frame="rounded" classes={{ wrap: "wrap", headline: "disp", … }} />
```
```css
/* 1.1.0 */ .hero .hero-headline{position:absolute;width:1px;height:1px;clip-path:inset(50%)…}   .hero .vh i{color:var(--b)}
            html[data-look=glass] .hero .hero-images{position:relative!important;inset:auto!important;background:none!important;…}
/* 1.2.0 */ .hero{--hero-headline-accent:var(--b)}   html[data-look=glass] .hero .hero-line:first-child{text-align:left}
            html[data-look=glass] .hero .hero-frame{--hero-frame-size:min(300px,52vw);--hero-frame-ratio:1202 / 1400;--hero-frame-radius:0;--hero-frame-ring:10px;--hero-frame-ring-color:var(--k);…}
```
Result: one real `<h1>` that is also the visible headline (no hidden copy, no `aria-hidden` duplicate, no code in the page to build it) and the 3 glass `!important`s are gone. Gallery and showcase render pixel-identical; classic needs `.hero-line{display:inline}` (the old copy was inline spans). The glass look's unclipped square frame needs `.hero-frame__media{overflow:visible}` to match the old edge anti-aliasing exactly (without it ~1,300 px of a 1440x900 screenshot differ by up to 58/255, at the rotated edge).

**Honey / HPW**: the portrait in a ring beside the name, two-line name. 1.1: the image layer restyled with `!important` over its inline styles, name styled with `::first-line`.
```astro
<!-- 1.1.0 -->  <Hero … layout="flow" typography="site" class="hero" classes={…}> …aside: portrait ring, script, meta… </Hero>
<!-- 1.2.0 -->  <Hero … layout="flow" typography="site" media="frame" richHeadline class="hero" classes={…}> …same aside… </Hero>
```
```css
/* 1.1.0 */ .hero .hero-images{grid-area:1/2/-1/3;position:relative!important;inset:auto!important;width:min(426.4px,82%);aspect-ratio:1;border-radius:50%;overflow:hidden;background:#a8876a!important;box-shadow:var(--shadow)}
            .name::first-line{color:var(--gold);font-weight:700}
/* 1.2.0 */ .hero{--hero-frame-size:min(426.4px,82%);--hero-frame-ratio:1;--hero-frame-bg:#a8876a;--hero-frame-shadow:var(--shadow)}   .hero .hero-frame{grid-area:1/2/-1/3;align-self:center}
            .name .hero-line:first-child{color:var(--gold);font-weight:700}
```
All 7 hero `!important`s go (linen circle, espresso panel, studio arch). The `display:contents` on `.hero-in` / `.hero-copy` stays in HPW: it exists to put the site's own `script` line (aside) between the module's name and tagline in the site's grid, which a module slot cannot do yet. Note: `::first-line` ignored `-webkit-text-stroke:0` in the studio look, a span applies it: keep the stroke to stay pixel-identical (done in the prototype) or drop it for a thinner first line.

**HEKP**: the page's h1 is the lead story, the hero band is a tagline. 1.1: the module forced an `<h1>`, so the lead story was demoted to `<h2>`.
```astro
<!-- 1.1.0 --> <Hero … class="home-hero" />            …  <h2>{lead.title}</h2>
<!-- 1.2.0 --> <Hero … class="home-hero" headlineAs="p" />  …  <h1>{lead.title}</h1>
```
`.home-hero .hero-headline{…}` keeps styling the `<p>` (same hook class). Optional: an editorial choice, not needed for the upgrade.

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
| `--hero-headline-accent` (1.2.0) | rich headline accent word | `--hero-accent` |
| `--hero-frame-*` (1.2.0) | framed image, see the table above | |
| `--measure-display-tight`, `--measure-display-wide` | headline measure (`ch`) when `heroMeasure` is set | none (define in site CSS) |

## Behaviour you can rely on (B5.1-B5.5)

- Slide 1: responsive `<picture>` (phone portrait crop), `fetchpriority="high"`, `loading="eager"`, explicit width/height, no CSS background image. Slides 2+: `data-src`/`data-srcset`, fetched after `window.load` (or when the visitor navigates).
- Inactive image layers `aria-hidden="true"`; inactive text layers also `inert`.
- `prefers-reduced-motion`: no autoplay, no transition. Arrows, dots, swipe still work.
- One `<h1>` (default): the first slide's headline; other slides use a styled `<div>`. With `headlineAs` set to anything but `"h1"` the module renders no `<h1>` at all, and the first slide's headline is that element (other slides stay `<div>`).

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
