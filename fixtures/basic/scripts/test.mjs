// Build test for @site-kit/hero. Builds this fixture site, then checks the built HTML.
//   npm test   (from the repo root or from fixtures/basic)
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const here = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Wherever @site-kit/hero resolves from (workspace symlink here; a real node_modules copy in test:install).
const pkgSrc = join(dirname(fileURLToPath(import.meta.resolve("@site-kit/hero/package.json"))), "src");
let failures = 0;
let passes = 0;
const ok = (cond, msg) => {
  if (cond) { passes++; console.log(`  ok   ${msg}`); }
  else { failures++; console.log(`  FAIL ${msg}`); }
};
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// ── 1. build the fixture ────────────────────────────────────────────────────
console.log("build");
execFileSync("npx", ["astro", "build"], { cwd: here, stdio: "pipe", env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" } });
console.log("  ok   astro build");

const page = (name) => {
  const html = readFileSync(join(here, "dist", name, "index.html"), "utf8");
  // Markup only: CSS text mentions class names (hero-nav) that are not elements.
  const markup = html.replace(/<style[\s\S]*?<\/style>/g, "");
  return { html, markup };
};
const count = (s, re) => (s.match(re) || []).length;
const heroImgs = (markup) => markup.match(/<img\b[^>]*>/g) || [];

// ── 2. page checks ──────────────────────────────────────────────────────────
const slideshowPages = { two: 2, six: 6, overrides: 3, external: 2 };

console.log("one (1 slide: static)");
{
  const { markup } = page("one");
  eq(count(markup, /<h1\b/g), 1, "exactly one <h1>");
  eq(count(markup, /<script\b(?![^>]*ld\+json)/g), 0, "no <script> at all");
  eq(count(markup, /hero-nav|hero-prev|hero-next|hero-dot|data-hero-slideshow/g), 0, "no arrows, dots or slideshow marker");
  const imgs = heroImgs(markup);
  eq(imgs.length, 1, "one <img>");
  ok(/fetchpriority="high"/.test(imgs[0]) && /loading="eager"/.test(imgs[0]), 'first image has fetchpriority="high" + loading="eager"');
  ok(/<picture\b/.test(markup) && /<source\b[^>]*media="\(max-width: 768px\)"/.test(markup), "slide 1 is a responsive <picture> with a phone source");
}

for (const [name, n] of Object.entries(slideshowPages)) {
  console.log(`${name} (${n} slides: slideshow)`);
  const { markup } = page(name);
  eq(count(markup, /<h1\b/g), 1, "exactly one <h1>");
  ok(count(markup, /<script\b(?![^>]*ld\+json)/g) >= 1, "slideshow <script> present");
  ok(/data-hero-slideshow/.test(markup), "data-hero-slideshow marker present");
  ok(/hero-prev/.test(markup) && /hero-next/.test(markup), "prev and next arrows present");
  eq(count(markup, /<button[^>]*class="[^"]*hero-dot\b/g), n, `${n} dots`);
  const imgs = heroImgs(markup);
  eq(imgs.length, n, `${n} image layers`);
  eq(imgs.filter((t) => /fetchpriority="high"/.test(t)).length, 1, 'exactly one <img> has fetchpriority="high"');
  ok(/fetchpriority="high"/.test(imgs[0]), 'the FIRST image has fetchpriority="high"');
  for (let i = 1; i < imgs.length; i++) {
    ok(/data-src=/.test(imgs[i]) && !/ src=/.test(imgs[i]), `slide ${i + 1} is lazy (data-src only, no src)`);
  }
  eq(count(markup, /<picture[^>]*class="hero-layer"[^>]*aria-hidden="true"|<img[^>]*aria-hidden="true"/g), n - 1, `${n - 1} later image layers are aria-hidden`);
}

console.log("overrides (per-slide text layers)");
{
  const { markup } = page("overrides");
  const textLayers = count(markup, /class="hero-layer[^"]*"[^>]*inert/g);
  eq(textLayers, 2, "inactive text layers are inert (2 of 3)");
  ok(/Second slide headline/.test(markup), "per-slide headline rendered");
  ok(/color:#ff0066/.test(markup), "per-group colour override applied");
  ok(/font-size:48px/.test(markup), "per-group size override applied");
  ok(/--hero-photo-opacity:0\.800/.test(markup), "image opacity override applied");
}

console.log("external (URL / path images)");
{
  const { markup } = page("external");
  const imgs = heroImgs(markup);
  ok(/src="https:\/\/example\.com\/photo\.jpg"/.test(imgs[0]) && /fetchpriority="high"/.test(imgs[0]), "first slide: plain URL img, fetchpriority high");
  ok(/data-src="\/images\/local\.jpg"/.test(imgs[1]), "second slide: path kept as data-src");
}

console.log("page-hero");
{
  const { markup } = page("page-hero");
  eq(count(markup, /<h1\b/g), 1, "exactly one <h1>");
  eq(count(markup, /<script\b(?![^>]*ld\+json)/g), 0, "no <script>");
  eq(count(markup, /hero-nav|hero-dot/g), 0, "no arrows or dots");
  ok(/fetchpriority="high"/.test(markup) && /loading="eager"/.test(markup), "image is eager + fetchpriority high");
  const p = page("page-hero-plain").markup;
  eq(count(p, /<h1\b/g), 1, "plain panel: exactly one <h1>");
  eq(count(p, /<img\b/g), 0, "plain panel: no <img>");
}

console.log("flow (v1.1.0: in-flow, aside, glow, custom scrim, icon slot, site typography)");
{
  const { markup, html } = page("flow");
  eq(count(markup, /<h1\b/g), 1, "exactly one <h1>");
  eq(count(markup, /<script\b(?![^>]*ld\+json)/g), 0, "no <script> (1 slide)");
  ok(/class="[^"]*site-hero--flow/.test(markup), "section has site-hero--flow");
  ok(!/min-height/.test(markup.match(/<section[^>]*>/)[0]), "flow: no min-height on the section");
  ok(!/<div style="position:absolute;inset:0;display:flex/.test(markup), "flow: no absolute text container");
  ok(/class="container hero-flow hero-flow--split my-inner"/.test(markup), "flow container: wrap + hero-flow + split + inner class");
  ok(/<aside slot="aside"|<aside class="panel"/.test(markup) && /class="panel"/.test(markup), "aside slot content rendered");
  ok(markup.indexOf('class="hero-copy my-copy"') < markup.indexOf('class="panel"'), "aside comes after the copy (second column)");
  eq(count(markup, /class="hero-glow hero-glow--/g), 2, "two glow blobs");
  ok(/width:460px;height:460px;background:#14539e;top:-160px;right:-120px/.test(markup), "glow blob a styles");
  ok(/background:linear-gradient\(120deg, rgba\(7,21,40,.55\), rgba\(7,21,40,.25\)\)/.test(markup), "custom scrim applied (overlay blank)");
  ok(/<svg class="arrow"/.test(markup) && /Primary with icon <svg/.test(markup), "cta-icon slot after the primary label (with a space)");
  eq(count(markup, /<svg class="arrow"/g), 1, "icon only on the primary CTA");
  ok(/class="btn btn-p"/.test(markup) && !/hero-cta/.test(markup), "site classes replace the module CTA classes (no .hero-cta size/case rules)");
  ok(!/href="#"/.test(markup) && !/Secondary without href/.test(markup), "CTA without href is omitted (no href=#)");
  ok(/class="hero-kicker my-eyebrow"/.test(markup) && /class="hero-headline"/.test(markup) && /class="hero-sub my-lead"/.test(markup) && /class="hero-actions my-actions"/.test(markup), "hook classes + site classes emitted");
  const hs = markup.match(/<h1[^>]*>/)[0];
  ok(!/style=/.test(hs), "site typography: <h1> has no inline style");
  ok(!/letter-spacing|text-transform|font-weight|line-height/.test(markup.replace(/<picture[\s\S]*?<\/picture>/, "")), "site typography: no inline font weight / line-height / tracking / case");
  ok(/object-position:center 55%/.test(markup), "objectPosition applied to the photo");
  ok(/w_1200[^"]*\/sample 1200w/.test(markup) && /src="[^"]*w_1200[^"]*"/.test(markup), "sourcesConfig.srcWidth sets the plain src");
  ok(/--hero-flow-pad/.test(html) && /@media \(width<=900px\)|@media \(max-width:\s*900px\)/.test(html), "flow CSS (stack at 900px) shipped");
}
console.log("flow-plain (flow, module typography, no aside)");
{
  const { markup } = page("flow-plain");
  ok(/class="hero-wrap hero-flow"/.test(markup) && !/hero-flow--split/.test(markup), "no aside = single column (no split class)");
  ok(!/hero-glow/.test(markup), "no glow unless asked");
  ok(/font-weight:500/.test(markup), "module typography still applies by default");
}
console.log("CTA with a label but no href");
{
  const a = page("nohref").markup;
  eq(count(a, /<a\b/g), 0, "no href, no fallback: no buttons rendered");
  ok(!/hero-cta/.test(a.replace(/<style[\s\S]*?<\/style>/g, "")) || !/class="[^"]*hero-cta/.test(a), "no CTA row");
  const b = page("nohref-fallback").markup;
  ok(/<a href="\/contact\/rfq"[^>]*>Primary no href<\/a>/.test(b), "fallbackHrefs.primary used");
  ok(!/Secondary no href/.test(b), "secondary without fallback is omitted");
  eq(count(b, /href="#"/g), 0, 'never href="#"');
}
console.log("page-hero flow (v1.1.0)");
{
  const { markup } = page("page-hero-flow");
  eq(count(markup, /<h1\b/g), 1, "exactly one <h1>");
  ok(!/min-height/.test(markup.match(/<section[^>]*>/)[0]), "no 50vh min-height");
  ok(/class="container hero-flow"/.test(markup), "content-height container");
  const img = markup.match(/<img\b[^>]*>/)[0];
  ok(!/h_\d+/.test(img) && !/ width=/.test(img) && /480w/.test(img) && /1200w/.test(img), "ratio null: no forced crop height, no width/height attrs, custom widths");
  ok(/object-position:center 55%/.test(img), "objectPosition on the photo");
  ok(/linear-gradient\(120deg, rgba\(7,21,40,.55\)/.test(markup), "custom scrim over the photo");
  ok(!/hero-glow/.test(markup), "glowFallback not drawn when there is an image");
  ok(/class="hero-kicker eyebrow"/.test(markup), "kicker site class");
  const p = page("page-hero-flow-plain").markup;
  eq(count(p, /<img\b/g), 0, "plain: no <img>");
  eq(count(p, /class="hero-glow hero-glow--a"/g), 1, "plain: glow fallback drawn");
  ok(!/linear-gradient\(red, blue\)/.test(p), "plain: custom scrim not drawn without a photo");
}


// ── v1.2.0 ──────────────────────────────────────────────────────────────────
const h1s = (m) => count(m, /<h1\b/g);
const strip = (m) => m.replace(/<script[\s\S]*?<\/script>/g, "");
console.log("headlineAs (v1.2.0): h2 / p / div, one-h1 rules");
{
  for (const tag of ["h2", "p", "div"]) {
    const { markup } = page(`as-${tag}`);
    eq(h1s(markup), 1, `as-${tag}: only the page's own <h1> (the module renders none)`);
    ok(/<h1>The page's own h1<\/h1>/.test(markup), `as-${tag}: that h1 is the page's`);
    ok(new RegExp(`<${tag}\\b[^>]*>A hero that works<br>with any number of slides</${tag}>`).test(markup), `as-${tag}: headline is a <${tag}> with its <br> line break`);
    eq(count(markup, /A hero that works/g), 1, `as-${tag}: headline rendered exactly once`);
  }
  const f = page("as-flow").markup;
  eq(h1s(f), 1, "flow + 2 slides: only the page's h1");
  ok(/<h2 class="hero-headline my-head"/.test(f), "flow: <h2> keeps hook + site classes");
  const o = page("as-overrides").markup;
  eq(h1s(o), 1, "per-slide text: only the page's h1");
  eq(count(o, /<h2\b/g), 1, "per-slide text: exactly ONE <h2> (slide 1); the other slides' headlines stay <div>");
  eq(count(o, /<div style="font-family:var\(--hero-font-head/g), 2, "per-slide text: slides 2 and 3 headlines are styled <div>s");
  const p = page("page-hero-as").markup;
  eq(h1s(p), 1, "PageHero headlineAs=h2: only the page's h1");
  ok(/<h2 [^>]*>Section title<\/h2>/.test(p), "PageHero title is an <h2>");
  eq(count(page("one").markup, /<h1\b/g), 1, "default (no headlineAs): still one <h1>");
}

console.log("richHeadline (v1.2.0): lines, accent word, hostile input stays text");
{
  const { markup, html } = page("rich");
  eq(h1s(markup), 1, "exactly one <h1>");
  ok(/<h1 class="hero-headline my-head">\s*<span class="hero-line">Paul Fara<\/span>\s*<span class="hero-line">Kemp <em class="hero-accent">M&#39;Bow<\/em>\s*<\/span>\s*<\/h1>/.test(markup), "newline = .hero-line spans, *word* = <em class=hero-accent>");
  ok(!/<br>/.test(markup.match(/<h1[\s\S]*?<\/h1>/)[0]), "no <br> inside the rich headline");
  ok(/:where\(\.site-hero \.hero-line\)\{display:block\}/.test(html), "rich headline CSS: .hero-line is a block (zero-specificity, inline, only on pages that use it)");
  ok(!/hero-line/.test(page("one").html), "no rich-headline CSS on a hero that does not use it");
  const e = page("rich-evil").markup;
  ok(!/<script>alert|<b onclick|<img src=x onerror/.test(e), "hostile input: no <script>, <b onclick> or <img onerror> element survives");
  ok(/&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; <strong class="hero-strong">bold<\/strong> 5 \* 3 \*lit\* \*unclosed/.test(e), "hostile input: tags escaped as text, **bold** works, '5 * 3', escaped \\* and an unclosed * stay literal");
  ok(/&lt;b onclick=x&gt;Line <em class="hero-accent">two<\/em>&lt;\/b&gt;/.test(e), "hostile input: second line, accent word still parsed, blank line dropped");
  eq(count(e, /class="hero-line"/g), 4, "hostile input: 2 lines in Hero + 2 in PageHero");
  ok(/<p [^>]*>\s*<span class="hero-line">Page <em class="hero-accent">accent<\/em><\/span>\s*<span class="hero-line"><strong class="hero-strong">strong<\/strong> &lt;img src=x onerror=y&gt;<\/span>\s*<\/p>/.test(e), "PageHero richHeadline + headlineAs=p");
  eq(h1s(e), 1, "hostile page: only the page's own h1");
  const pl = page("rich-plain").markup;
  ok(/<h1[^>]*>Paul Fara<br>Kemp \*M&#39;Bow\*<\/h1>/.test(pl), "richHeadline OFF: plain headline unchanged (<br>, literal asterisks)");
  ok(!/hero-line|hero-accent/.test(pl), "richHeadline OFF: no rich markup");
}

console.log("headline slot (v1.2.0)");
{
  const { markup } = page("slot");
  ok(!/DATA HEADLINE MUST NOT RENDER|PAGE TITLE MUST NOT RENDER/.test(markup), "slot wins over the data headline / title (and over richHeadline)");
  ok(/<h1 class="hero-headline my-head">Hanira<br>\s*<span class="given">Halim<\/span>\s*<\/h1>/.test(markup), "slot content inside the module's headline element, with its classes");
  ok(/<h1 class="hero-headline">Slot <em>title<\/em>\s*<\/h1>/.test(markup), "PageHero headline slot");
  eq(h1s(page("slot").markup), 2, "two heroes on the fixture page, one h1 each (fixture only; real pages have one)");
  const o = page("slot-overrides").markup;
  ok(/<h1\b[^>]*>First <b>slide<\/b> via slot<\/h1>/.test(o), "per-slide text: the slot replaces slide 1's headline");
  ok(/Second slide headline/.test(o), "per-slide text: slide 2 keeps its own data headline");
  eq(h1s(o), 1, "per-slide text: still exactly one h1");
}

console.log("media=\"frame\" (v1.2.0): 1 slide");
{
  const { markup, html } = page("frame");
  const head = html.slice(0, html.indexOf("<body"));
  eq(h1s(markup), 1, "exactly one <h1>");
  eq(count(markup, /<script\b(?![^>]*ld\+json)/g), 0, "no <script> (1 slide)");
  eq(count(markup, /hero-nav|hero-dot|data-hero-slideshow/g), 0, "no arrows, dots or slideshow marker");
  ok(!/<div class="hero-images"[^>]*style=/.test(markup) && !/position:absolute;inset:0;background:var\(--hero-bg/.test(markup), "no full-bleed background layer with inline styles");
  ok(!/linear-gradient\(red/.test(markup), "scrim is not drawn in frame mode (no full-bleed photo)");
  ok(/class="hero-wrap hero-flow hero-flow--split hero-flow--frame"/.test(markup), "frame sits in the split content grid");
  ok(markup.indexOf('class="hero-copy"') < markup.indexOf('class="hero-frame ') && markup.indexOf('class="hero-frame ') < markup.indexOf('class="panel"'), "order: copy, frame, aside");
  ok(/<div class="hero-frame hero-frame--circle">\s*<div class="hero-images hero-frame__media">/.test(markup), "frame + media element (circle)");
  ok(/<i class="my-ring">/.test(markup.match(/<div class="hero-frame[\s\S]*?<aside/)[0]), "`frame` slot content sits inside the frame element");
  const imgs = heroImgs(markup);
  eq(imgs.length, 1, "one <img>");
  ok(/fetchpriority="high"/.test(imgs[0]) && /loading="eager"/.test(imgs[0]), 'slide 1: fetchpriority="high" + loading="eager"');
  ok(/alt="Framed portrait"/.test(imgs[0]), "alt text kept");
  ok(/<picture class="hero-layer is-active">\s*<source media="\(max-width: 768px\)"/.test(markup), "slide 1 is a responsive <picture> with a phone source");
  ok(/sizes="\(max-width: 900px\) 80vw, 480px"/.test(imgs[0]) && /imagesizes="\(max-width: 900px\) 80vw, 480px"/.test(head), "img sizes and the HeroPreload imagesizes match");
  ok(/h_720/.test(imgs[0]) && /w_360,h_360/.test(head), "square crops (frame sources) in both the img and the preload");
  ok(/:where\(\.site-hero \.hero-frame\)/.test(html) && /--hero-frame-size/.test(html) && /--hero-frame-ring/.test(html), "frame CSS (size + ring variables) is shipped, zero-specificity");
  ok(!/hero-frame/.test(page("one").html) && !/hero-frame/.test(page("flow").html), "no frame CSS on heroes that do not use media=frame");
  ok(/:where\(\.site-hero \.hero-frame__media \.hero-layer\)\{position:absolute;inset:0;opacity:0/.test(html) && /:where\(\.site-hero \.hero-frame__media \.hero-img\)\{width:100%;height:100%;object-fit:cover/.test(html), "frame layer CSS shipped (Hero.astro's scoped layer rules do not reach a child component's elements)");
}
console.log("media=\"frame\" (v1.2.0): 3 slides, rounded");
{
  const { markup } = page("frame-three");
  eq(h1s(markup), 1, "exactly one <h1>");
  ok(/class="hero-frame hero-frame--rounded"/.test(markup), "rounded frame");
  ok(/<section[^>]*data-hero-slideshow/.test(markup), "slideshow marker on the section");
  const imgs = heroImgs(markup);
  eq(imgs.length, 3, "3 image layers");
  eq(imgs.filter((t) => /fetchpriority="high"/.test(t)).length, 1, 'exactly one <img> has fetchpriority="high"');
  ok(/fetchpriority="high"/.test(imgs[0]) && /loading="eager"/.test(imgs[0]), "the FIRST is eager + high");
  for (let i = 1; i < 3; i++) ok(/data-src=/.test(imgs[i]) && !/ src=/.test(imgs[i]) && !/loading=/.test(imgs[i]), `slide ${i + 1} is lazy (data-src only)`);
  eq(count(markup, /<picture[^>]*class="hero-layer"[^>]*aria-hidden="true"/g), 2, "later layers are aria-hidden");
  eq(count(markup, /<button[^>]*class="[^"]*hero-dot\b/g), 3, "3 dots");
  const frameBlock = markup.match(/<div class="hero-frame[\s\S]*<\/section>/)[0];
  ok(/hero-prev/.test(frameBlock) && /hero-next/.test(frameBlock) && /hero-dots/.test(frameBlock), "arrows and dots are inside the frame");
  eq(count(markup, /class="hero-nav hero-prev"/g), 1, "arrows rendered once");
  ok(count(markup, /<script\b(?![^>]*ld\+json)/g) === 1 && /\.hero-images > \.hero-layer/.test(markup), "one slideshow script that targets .hero-images > .hero-layer (the frame media carries that class)");
  eq(count(markup, /class="hero-copy" style="max-width:800px"/g), 1, "module typography still applies to the copy");
}
console.log("media=\"frame\" (v1.2.0): URL images, frame=none, headlineAs=h2");
{
  const { markup } = page("frame-ext");
  eq(h1s(markup), 1, "only the page's own h1");
  ok(/class="hero-frame hero-frame--none"/.test(markup), "frame=none");
  const imgs = heroImgs(markup);
  ok(/src="https:\/\/example\.com\/portrait\.jpg"/.test(imgs[0]) && /fetchpriority="high"/.test(imgs[0]) && /loading="eager"/.test(imgs[0]), "slide 1: URL img, eager + high");
  ok(/data-src="\/images\/two\.jpg"/.test(imgs[1]) && /aria-hidden="true"/.test(imgs[1]), "slide 2: path kept as data-src, aria-hidden");
}

// ── 3. unit checks (no build) ───────────────────────────────────────────────
console.log("heroOverlay / heroImages / cloudinary / tina");
// Node refuses to strip types under node_modules, so bundle each TS module with esbuild first.
const { build } = await import("esbuild");
const tmp = mkdtempSync(join(tmpdir(), "sitekit-"));
const imp = async (f) => {
  const out = join(tmp, f.replace(/\.ts$/, ".mjs"));
  await build({ entryPoints: [join(pkgSrc, f)], bundle: true, format: "esm", outfile: out, logLevel: "silent" });
  return import(pathToFileURL(out).href);
};
const o = await imp("heroOverlay.ts");
eq(o.heroScrim("light-on-dark", 0), "none", "v2 scrim: overlay 0 = see-through");
ok(/rgba\(var\(--hero-scrim-rgb, 16,18,24\),0\.300\) 0%/.test(o.heroScrim("light-on-dark", 0, "brand")), "brand scrim: overlay 0 = base brand gradient (.30/.62/.97)");
ok(/0\.970\) 100%/.test(o.heroScrim("light-on-dark", 100, "3-stop")), "3-stop at 100 = .97 end stop");
eq(o.heroScrim("dark-on-light", 0, "brand"), "none", "brand dark-on-light: 0 = none");
eq(o.heroTheme("custom", "#123456").head, "#123456", "custom theme uses textColor");
eq(o.heroMeasureVars("default"), "", "measure default emits nothing");
ok(/--hero-box:1140px/.test(o.heroMeasureVars("wide")), "measure wide");
eq(o.heroBlockAlign("bottom-right"), "margin-left:auto;margin-right:0", "block align right");
const r = o.resolveHeroOverlay({ textTheme: "light-on-dark", kickerColor: "#f06", headlineSize: 40, imageOpacity: 50 });
eq(r.groups.kicker.color, "#f06", "resolve: group colour override");
eq(r.groups.headline.size, "40px", "resolve: group size");
eq(r.imageOpacity, "0.500", "resolve: image opacity");
eq(r.overlaySet, false, "resolve: blank overlay is 'not set'");

const im = await imp("heroImages.ts");
const cl = await imp("cloudinary.ts");
const url = cl.cloudinaryUrl("demo");
eq(url("a/b", { w: 100, h: 50 }), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_100,h_50,c_fill,g_auto/a/b", "cloudinaryUrl format");
const src = im.heroSources("a/b", url);
ok(!src.external && /480w/.test(src.mobileSrcset) && /1920w/.test(src.desktopSrcset) && /h_853/.test(src.mobileSrcset), "heroSources: widths and 9:16 phone crop");
ok(im.heroSources("https://x/y.jpg", url).external && im.heroSources("/p.jpg", url).external, "heroSources: URLs/paths pass through");
eq(im.heroSlides({ slides: [{ image: "b", order: 2 }, { image: "", order: 0 }, { image: "a", order: 1 }] }).map((s) => s.image).join(), "a,b", "heroSlides: filters empty, sorts by order");


const rh = await imp("richHeadline.ts");
const segs = (str) => JSON.stringify(rh.parseRichHeadline(str));
eq(segs("a\nb"), '[[{"kind":"text","text":"a"}],[{"kind":"text","text":"b"}]]', "richHeadline: newline = new line");
eq(segs("Kemp *M'Bow*"), '[[{"kind":"text","text":"Kemp "},{"kind":"accent","text":"M\'Bow"}]]', "richHeadline: *word* = accent");
eq(segs("a **b** c"), '[[{"kind":"text","text":"a "},{"kind":"strong","text":"b"},{"kind":"text","text":" c"}]]', "richHeadline: **word** = strong");
eq(rh.plainHeadline("Paul Fara\nKemp *M'Bow*"), "Paul Fara Kemp M'Bow", "plainHeadline strips the mark-up (for <title>, og:title)");
eq(rh.plainHeadline("5 * 3 * 2"), "5 * 3 * 2", "richHeadline: space-padded asterisks stay literal");
eq(rh.plainHeadline("a \\*b\\* c"), "a *b* c", "richHeadline: \\* is a literal asterisk");
eq(rh.plainHeadline("*open"), "*open", "richHeadline: unclosed marker stays literal");
eq(rh.plainHeadline("** **"), "** **", "richHeadline: empty/space-only emphasis stays literal");
eq(rh.plainHeadline("<b>x</b> & y"), "<b>x</b> & y", "richHeadline: HTML is just text (Astro escapes it on render)");
eq(rh.parseRichHeadline("\n  \r\n a \r\n\n").length, 1, "richHeadline: blank lines dropped, CRLF handled, lines trimmed");
eq(rh.parseRichHeadline(undefined).length + rh.parseRichHeadline(null).length + rh.parseRichHeadline("").length, 0, "richHeadline: empty input = no lines");
ok(im.HERO_FRAME_SOURCES.desktopRatio[0] === im.HERO_FRAME_SOURCES.desktopRatio[1] && !im.heroSources("a/b", url, im.HERO_FRAME_SOURCES).external && /w_480,h_480,/.test(im.heroSources("a/b", url, im.HERO_FRAME_SOURCES).mobileSrcset) && /w_960,h_960,/.test(im.heroSources("a/b", url, im.HERO_FRAME_SOURCES).desktopSrcset), "HERO_FRAME_SOURCES: square crops on phones and desktop");

const gl = await imp("heroGlow.ts");
eq(gl.heroGlowStyles(false, gl.HERO_GLOW_DEFAULT).length, 0, "glow: off by default");
eq(gl.heroGlowStyles(true, gl.HERO_GLOW_DEFAULT).length, 2, "glow: true = two default blobs");
eq(gl.heroGlowStyles(true, gl.PAGE_HERO_GLOW_DEFAULT).length, 1, "glow: page default = one blob");
ok(/top:-160px;right:-120px/.test(gl.heroGlowStyles(true, gl.HERO_GLOW_DEFAULT)[0]), "glow: numbers become px");
ok(/left:-10%/.test(gl.heroGlowStyles([{ left: "-10%" }], [])[0]), "glow: strings pass through");
ok(/\/sample 1200w/.test(im.heroSources("sample", url, { desktopWidths: [480, 1200] }).desktopSrcset) && /w_480,/.test(im.heroSources("sample", url, { desktopWidths: [480, 1200], srcWidth: 480 }).src), "heroSources: srcWidth picks the plain src");
const tina = await imp("tina.ts");
rmSync(tmp, { recursive: true, force: true });
const hf = tina.heroField();
const names = (f) => f.fields.map((x) => x.name);
eq(hf.name, "hero", "heroField name");
ok(["timing", "default", "slides"].every((n) => names(hf).includes(n)), "heroField: timing, default, slides");
const slide = hf.fields.find((f) => f.name === "slides");
ok(slide.list === true && ["image", "alt", "order", "kicker", "headline", "subheadline", "ctaPrimary", "ctaSecondary", "textPosition", "textTheme", "textColor", "overlay", "link"].every((n) => names(slide).includes(n)), "heroField: every Noob slide field is present");
const def = hf.fields.find((f) => f.name === "default");
ok(["kicker", "headline", "subheadline", "ctaPrimary", "ctaSecondary", "textPosition", "textTheme", "textColor", "overlay"].every((n) => names(def).includes(n)), "heroField: every Noob default field is present");
ok(["kickerColor", "headlineSize", "subColor", "overlayStyle", "imageOpacity"].every((n) => names(slide).includes(n)), "heroField: v2 overlay fields present");
eq(slide.ui.itemProps({ order: 3, headline: "H" }).label, "3 · H", "slide itemProps label");
ok(!names(tina.heroField({ overlayControls: false }).fields.find((f) => f.name === "default") ? tina.heroField({ overlayControls: false }).fields.find((f) => f.name === "default") : { fields: [] }).includes("kickerColor"), "heroField({overlayControls:false}) drops v2 fields");
// v1.2.0 Tina: richHeadline is opt-in; the plain schema is unchanged.
const hfd = (f) => f.fields.find((x) => x.name === "default").fields.find((x) => x.name === "headline");
eq(hfd(tina.heroField()).label, "Headline", "heroField(): headline label unchanged (1.1.0)");
ok(hfd(tina.heroField()).description === undefined, "heroField(): no description added by default");
ok(/\*word\* = accent/.test(hfd(tina.heroField({ richHeadline: true })).label) && /Enter for a new line/.test(hfd(tina.heroField({ richHeadline: true })).description), "heroField({ richHeadline: true }): label + help text explain the mark-up");
ok(/\(override\)/.test(tina.heroField({ richHeadline: true }).fields.find((f) => f.name === "slides").fields.find((x) => x.name === "headline").label), "heroField({ richHeadline: true }): per-slide headline too");
eq(tina.pageHeroField().fields.find((x) => x.name === "title").label, "Title (the page's one H1)", "pageHeroField(): title label unchanged (1.1.0)");
ok(/\*word\*/.test(tina.pageHeroField({ richHeadline: true }).fields.find((x) => x.name === "title").label), "pageHeroField({ richHeadline: true }) explains the mark-up");
ok(names(tina.pageHeroField()).includes("title") && names(tina.pageHeroField()).includes("image"), "pageHeroField: title + image");

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
