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
ok(names(tina.pageHeroField()).includes("title") && names(tina.pageHeroField()).includes("image"), "pageHeroField: title + image");

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
