import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, mkdir, readdir, stat, symlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os"; import path from "node:path";
import { createHash } from "node:crypto";
import { buildTaxonomy, checkTaxonomy, resolveProduct, productsFromContent, normTerm } from "../src/library/taxonomy.js";
import { validateTagLine, mergeTags, missingFields, canUseForSocial, parseJsonl } from "../src/library/tags.js";
import { catalogEntryToTags, importCatalog } from "../src/library/catalog.js";
import { syncIndex, loadIndex, loadTags, saveTags, saveAssetMeta, writeUntagged, scanGalleries } from "../src/library/indexer.js";
import { imageSize } from "../src/library/imagesize.js";
import { checkStudioConfig, loadStudioConfig } from "../src/library/studio-config.js";
import { GallerySource } from "../src/library/gallery-source.js";
import { checkSlots } from "../src/slots.js";
import { createHandler } from "../src/server/handler.js";
import { LocalStore } from "../src/server/local-store.js";
import { makeAuth } from "../src/server/auth.js";

const run = promisify(execFile);
const tmp = () => mkdtemp(path.join(os.tmpdir(), "lib-"));
const sha = (b) => createHash("sha1").update(b).digest("hex");
const png = (w, h, n = 0) => { const b = Buffer.alloc(33 + n); Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]).copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b.fill(n, 33); return b; };
const TAX = buildTaxonomy({ workspace: "moba", products: [
  { code: "p17", name: "Coppa", slug: "coppa", synonyms: ["копа"] },
  { code: "p03", name: "Doctor sausage", slug: "doctor-sausage", synonyms: ["doktorskaya", "докторская"] },
] , settings: ["studio-white", "venue", "lifestyle"] });

test("taxonomy: valid, duplicate codes and synonyms pointing at two products are errors, resolve by synonym", () => {
  assert.deepEqual(checkTaxonomy(TAX), []);
  assert.equal(resolveProduct(TAX, "Doktorskaya"), "p03");
  assert.equal(resolveProduct(TAX, "докторская"), "p03");
  assert.equal(resolveProduct(TAX, "P17"), "p17");
  assert.equal(resolveProduct(TAX, "salami"), null);
  assert.equal(normTerm("Dóctor  Sausage!"), "doctor sausage");
  const bad = structuredClone(TAX); bad.products.push({ code: "p17", name: "x" }); bad.products.push({ code: "p99", name: "Other", synonyms: ["coppa"] });
  const p = checkTaxonomy(bad);
  assert.ok(p.some((x) => /duplicate code p17/.test(x)));
  assert.ok(p.some((x) => /"coppa" points at both p17 and p99/.test(x)));
  assert.ok(checkTaxonomy({ ...TAX, products: [{ code: "unknown", name: "x" }] }).some((x) => /reserved/.test(x)));
});

test("taxonomy: products read from content/products (read-only)", async () => {
  const d = await tmp();
  await writeFile(path.join(d, "coppa.json"), JSON.stringify({ code: "p17", name: "Coppa", category: "Cured" }));
  await writeFile(path.join(d, "jerky.json"), "\u0000" + JSON.stringify({ name: "Jerky" }).replace(/^\u0000/, ""));
  const ps = await productsFromContent(d);
  assert.deepEqual(ps.map((p) => [p.code, p.name]), [["p17", "Coppa"], ["jerky", "Jerky"]]);
});

test("tag line validator: codes only, never a guessed name; unknown allowed alone", () => {
  const ok = validateTagLine({ assetId: "a".repeat(40), product: ["p17"], setting: "venue", shot: "plated", people: { kind: "none" }, quality: 2, stock: false }, TAX);
  assert.ok(ok.ok, ok.errors.join());
  assert.equal(ok.tags.fields.people.consent, "yes");
  const names = validateTagLine({ assetId: "a".repeat(40), product: ["Coppa"] }, TAX);
  assert.ok(!names.ok); assert.match(names.errors[0], /not a code.*did you mean p17/);
  assert.ok(validateTagLine({ assetId: "a".repeat(40), product: "unknown" }, TAX).ok);
  assert.ok(!validateTagLine({ assetId: "a".repeat(40), product: ["unknown", "p17"] }, TAX).ok);
  const e = validateTagLine({ assetId: "zz", setting: "moon", shot: "x", quality: 7, stock: "no", colour: "red", people: { kind: "unknown" } }, TAX).errors.join("|");
  for (const w of ["sha1", "setting", "shot", "quality", "stock", 'unknown field "colour"', "people.kind"]) assert.match(e, new RegExp(w));
  assert.ok(!validateTagLine({ assetId: "a".repeat(40) }, TAX).ok, "empty line rejected");
  assert.ok(!validateTagLine({ assetId: "a".repeat(40), product: ["p17"] }, TAX, { known: () => false }).ok, "asset must be in the index");
});

test("merge: person beats claude beats catalogue, field by field; rejects listed not dropped; version bumps", () => {
  const id = "b".repeat(40), id2 = "c".repeat(40);
  let r = mergeTags({}, [{ assetId: id, taggedBy: "catalogue", setting: "venue", people: { kind: "unknown", consent: "unknown" }, notes: "from catalogue" }], { taxonomy: TAX, now: "2026-12-14T00:00:00Z" });
  assert.equal(r.tags[id].src.setting, "catalogue");
  assert.deepEqual(missingFields(r.tags[id]).sort(), ["people", "product", "quality", "shot", "stock"].sort());
  r = mergeTags(r.tags, [{ assetId: id, taggedBy: "claude-chat", product: ["p17"], setting: "studio-white", shot: "pack", people: { kind: "none" }, quality: 3, stock: false }, { assetId: id2, product: ["Coppa"] }, "garbage"], { taxonomy: TAX });
  assert.equal(r.tags[id].setting, "studio-white", "claude overrides catalogue");
  assert.deepEqual(missingFields(r.tags[id]), []);
  assert.equal(r.rejects.length, 2); assert.equal(r.accepted, 1);
  assert.equal(r.tags[id2], undefined, "rejected line creates no record");
  r = mergeTags(r.tags, [{ assetId: id, taggedBy: "person", setting: "venue" }], { taxonomy: TAX });
  assert.equal(r.tags[id].taggedBy, "person");
  r = mergeTags(r.tags, [{ assetId: id, taggedBy: "claude-chat", setting: "lifestyle", shot: "plated" }, { assetId: id, taggedBy: "catalogue", setting: "studio-white" }], { taxonomy: TAX });
  assert.equal(r.tags[id].setting, "venue", "person edit kept");
  assert.equal(r.tags[id].shot, "plated", "other fields still updated");
  assert.equal(r.skipped.length, 2);
  assert.ok(r.tags[id].version >= 3);
  const again = mergeTags(r.tags, [{ assetId: id, taggedBy: "claude-chat", shot: "plated" }], { taxonomy: TAX });
  assert.equal(again.tags[id].version, r.tags[id].version, "same value again changes nothing");
});

test("social consent: people without consent=yes are blocked; untagged blocked", () => {
  assert.equal(canUseForSocial(undefined), false);
  assert.equal(canUseForSocial({ people: { kind: "none", consent: "yes" } }), true);
  assert.equal(canUseForSocial({ people: { kind: "staff", consent: "unknown" } }), false);
  assert.equal(canUseForSocial({ people: { kind: "staff", consent: "yes" } }), true);
  assert.equal(canUseForSocial({ people: { kind: "unknown", consent: "yes" } }), false);
});

test("jsonl parser strips NUL and reports bad lines", () => {
  const r = parseJsonl('{"a":1}\n\u0000\n{bad\r\n{"b":2}\u0000');
  assert.equal(r.lines.length, 2); assert.equal(r.bad.length, 1); assert.equal(r.bad[0].n, 3);
});

test("image size from png/jpeg/gif/webp headers", () => {
  assert.deepEqual(imageSize(png(640, 480)), { width: 640, height: 480 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x01, 0xe0, 0x02, 0x80, 3, 1, 0x22, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageSize(jpg), { width: 640, height: 480 });
  const gif = Buffer.alloc(30); gif.write("GIF89a"); gif.writeUInt16LE(100, 6); gif.writeUInt16LE(50, 8);
  assert.deepEqual(imageSize(gif), { width: 100, height: 50 });
  const webp = Buffer.alloc(40); webp.write("RIFF", 0); webp.write("WEBP", 8); webp.write("VP8X", 12); webp.writeUIntLE(799, 24, 3); webp.writeUIntLE(399, 27, 3);
  assert.deepEqual(imageSize(webp), { width: 800, height: 400 });
  assert.equal(imageSize(Buffer.from("not an image at all, long enough....")), null);
});

test("catalogue entry maps to Studio tags per T19 s.4; people flag becomes unknown consent", () => {
  const e = { id: "x", rel: "Noob Catalog/a.png", w: 100, h: 80, description: "Glass pitchers", primary: "glass pitchers", category: ["kitchenware"], type: ["tableware"], materials: ["glass"], setting: "studio-plain", people: false, tags: ["glass"], quality: { resolution: "medium", usable_hero: false } };
  const t = catalogEntryToTags(e);
  assert.equal(t.setting, "studio-plain"); assert.deepEqual(t.people, { kind: "none", consent: "yes" });
  assert.equal(t.quality, 2); assert.equal(t.notes, "Glass pitchers");
  assert.deepEqual(t.extra.materials, ["glass"]); assert.equal(t.extra.usableHero, false);
  assert.deepEqual(catalogEntryToTags({ people: true }).people, { kind: "unknown", consent: "unknown" });
  assert.equal(catalogEntryToTags({ setting: "moon" }, TAX).setting, undefined, "setting outside the taxonomy is not imported");
});

async function makeGallery() {
  const root = await tmp();
  const g = path.join(root, "galleries");
  await mkdir(path.join(g, "Eric Factory"), { recursive: true });
  await mkdir(path.join(g, "_to_delete"), { recursive: true });
  await writeFile(path.join(g, "Eric Factory", "a.png"), png(400, 300, 1));
  await writeFile(path.join(g, "Eric Factory", "b.png"), png(300, 400, 2));
  await writeFile(path.join(g, "root.png"), png(300, 400, 2), { flag: "w" }); // same bytes as b.png: duplicate
  await writeFile(path.join(g, "desktop.ini"), "x");
  await writeFile(path.join(g, "notes.txt"), "x");
  await writeFile(path.join(g, "_to_delete", "old.png"), png(10, 10, 9));
  return { root, g, dirs: [{ label: "galleries", dir: g }] };
}
async function snapshot(dir) {
  const out = {};
  const walk = async (d) => { for (const e of await readdir(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) await walk(p); else { const s = await stat(p); out[p] = `${s.size}:${s.mtimeMs}`; } } };
  await walk(dir); return out;
}

test("index: hashes new files, caches by size+mtime, groups duplicates, skips junk, never writes the gallery", async () => {
  const { root, g, dirs } = await makeGallery();
  const indexDir = path.join(root, "repo", "photos", "index");
  const before = await snapshot(g);
  let hashed = 0;
  const { hashFile } = await import("../src/library/indexer.js");
  const counting = (abs) => { hashed++; return hashFile(abs); };
  const r1 = await syncIndex({ dirs, indexDir, hash: counting, now: "2026-12-14T01:00:00Z" });
  assert.equal(r1.stats.files, 3); assert.equal(r1.stats.added, 2); assert.equal(r1.stats.duplicates, 1);
  assert.equal(hashed, 3);
  const b = Object.values(r1.assets).find((a) => a.paths.length === 2);
  assert.equal(b.id, sha(png(300, 400, 2))); assert.equal(b.orientation, "portrait"); assert.equal(b.width, 300);
  const r2 = await syncIndex({ dirs, indexDir, hash: counting });
  assert.equal(hashed, 3, "second run hashes nothing"); assert.equal(r2.stats.reused, 3); assert.equal(r2.stats.added, 0);
  assert.deepEqual(await snapshot(g), before, "gallery untouched");
  const saved = JSON.parse(await readFile(path.join(indexDir, "assets.json"), "utf8"));
  assert.ok(!JSON.stringify(saved).includes(root), "no absolute paths in assets.json");
  assert.ok(!Object.keys(saved.files).some((k) => k.includes("_to_delete")));
});

test("index: changed bytes = new asset, vanished file stays marked missing (nothing deleted), index inside a gallery is refused", async () => {
  const { root, g, dirs } = await makeGallery();
  const indexDir = path.join(root, "repo", "index");
  await syncIndex({ dirs, indexDir });
  await writeFile(path.join(g, "Eric Factory", "a.png"), png(400, 300, 7));
  const { rm } = await import("node:fs/promises");
  await rm(path.join(g, "root.png"));
  const r = await syncIndex({ dirs, indexDir });
  assert.equal(r.stats.changed, 1); assert.ok(r.assets[sha(png(400, 300, 7))]);
  assert.equal(r.assets[sha(png(400, 300, 1))].missing, true, "old bytes kept as missing");
  const bAsset = r.assets[sha(png(300, 400, 2))];
  assert.equal(bAsset.paths.filter((p) => p.missing).length, 1); assert.ok(!bAsset.missing);
  await assert.rejects(() => syncIndex({ dirs, indexDir: path.join(g, "index") }), /read-only/);
  assert.equal((await scanGalleries(dirs)).length, 2);
});

test("untagged queue: batches of 60, lists missing fields and catalogue knowledge, finished assets leave it", async () => {
  const { root, g, dirs } = await makeGallery();
  for (let i = 0; i < 70; i++) await writeFile(path.join(g, `p${String(i).padStart(2, "0")}.png`), png(10, 10, 20 + i));
  const indexDir = path.join(root, "repo", "index");
  const r = await syncIndex({ dirs, indexDir });
  const ix = await loadIndex(indexDir);
  const q1 = await writeUntagged({ index: ix, tags: {}, dirs, indexDir });
  assert.equal(q1.pending, 72); assert.equal(q1.written, 60); assert.equal(q1.batches, 2);
  const lines = (await readFile(path.join(indexDir, "untagged.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 60); assert.ok(lines[0].file.startsWith(g)); assert.deepEqual(lines[0].missing.sort(), ["people", "product", "quality", "setting", "shot", "stock"]);
  const first = lines[0].assetId;
  const done = mergeTags({}, [{ assetId: first, product: ["p17"], setting: "venue", shot: "pack", people: { kind: "none" }, quality: 2, stock: false }], { taxonomy: TAX });
  const q2 = await writeUntagged({ index: ix, tags: done.tags, dirs, indexDir });
  assert.equal(q2.pending, 71);
  assert.ok(!(await readFile(path.join(indexDir, "untagged.jsonl"), "utf8")).includes(first));
  await saveTags(indexDir, done.tags); assert.ok((await loadTags(indexDir))[first]);
  assert.ok(r.assets);
});

test("catalog import: matches by rel path, seeds tags + asset meta, lists what is not in the gallery", async () => {
  const { root, g, dirs } = await makeGallery();
  const indexDir = path.join(root, "repo", "index");
  const r = await syncIndex({ dirs, indexDir });
  const cat = { photos: [
    { id: "a", rel: "Eric Factory/a.png", w: 400, h: 300, description: "Factory floor", setting: "factory", people: true, drive_url: "https://drive/x", category: ["process"], quality: { resolution: "high" } },
    { id: "gone", rel: "Maps/none.png", description: "x" },
  ] };
  const imp = importCatalog(cat, Object.values(r.assets));
  assert.equal(imp.matched, 1); assert.equal(imp.unmatched.length, 1);
  assert.equal(imp.lines[0].taggedBy, "catalogue");
  const m = mergeTags({}, imp.lines, { taxonomy: buildTaxonomy({ workspace: "noob", products: [] }) });
  assert.equal(m.rejects.length, 0, JSON.stringify(m.rejects));
  const id = imp.lines[0].assetId;
  assert.equal(m.tags[id].people.kind, "unknown");
  assert.ok(missingFields(m.tags[id]).includes("people"), "catalogue people flag still needs a chat decision");
  assert.equal(await saveAssetMeta(indexDir, imp.assetMeta), 2);
  assert.equal((await loadIndex(indexDir)).assets[id].catalogId, "a");
  assert.ok(g);
});

test("studio.json: valid, relative labels only, no secrets, absent = null", async () => {
  assert.deepEqual(checkStudioConfig({ schema: 1, site: "noob", cloudName: "demo", galleryDirs: ["26PTU/NW-Noob-Web/photos/galleries"], tagger: "chat", versionPrefix: "v2" }), []);
  const p = checkStudioConfig({ schema: 1, site: "Noob", galleryDirs: ["C:\\Users\\x\\g", "../up", "/abs"], tagger: "x", versionPrefix: "two", runProfile: "api_key" });
  assert.ok(p.length >= 6, p.join("|"));
  const d = await tmp();
  assert.equal(await loadStudioConfig(d), null);
  await mkdir(path.join(d, "photos"));
  await writeFile(path.join(d, "photos", "studio.json"), JSON.stringify({ schema: 1, site: "noob" }));
  const c = await loadStudioConfig(d);
  assert.equal(c.catalogFile, "catalog.json"); assert.equal(c.tagger, "chat");
  await writeFile(path.join(d, "photos", "studio.json"), JSON.stringify({ schema: 1, site: "noob", cloudName: "x", galleryDirs: ["D:\\bad"] }));
  await assert.rejects(() => loadStudioConfig(d), /project-relative/);
});

test("slot ids: version prefix <site>/v2/slots/<name> allowed, other prefixes not", () => {
  const f = (id) => checkSlots({ site: "noob", slots: [{ id, label: "x", page: "/", ratio: "4:3" }] });
  assert.deepEqual(f("noob/slots/home-hero"), []);
  assert.deepEqual(f("noob/v2/slots/home-hero"), []);
  assert.ok(f("noob/x2/slots/home-hero").length); assert.ok(f("other/v2/slots/home-hero").length); assert.ok(f("noob/v/slots/a").length);
});

test("gallery source: list with tags, filters, file by id inside the gallery only, no traversal", async () => {
  const { root, g, dirs } = await makeGallery();
  const indexDir = path.join(root, "repo", "index");
  const r = await syncIndex({ dirs, indexDir });
  const a = Object.values(r.assets).find((x) => x.rel === "a.png" || x.paths[0].rel.endsWith("a.png"));
  await saveTags(indexDir, mergeTags({}, [{ assetId: a.id, product: ["p17"], setting: "venue", shot: "pack", people: { kind: "none" }, quality: 2, stock: false, notes: "Coppa on a board" }], { taxonomy: TAX }).tags);
  const src = new GallerySource({ dirs, indexDir });
  const all = await src.list();
  assert.equal(all.total, 2); assert.ok(all.items.find((i) => i.dupes));
  assert.equal((await src.list({ untagged: true })).total, 1);
  assert.equal((await src.list({ q: "board" })).items[0].id, a.id);
  assert.equal((await src.list({ product: "p17" })).total, 1);
  assert.equal((await src.list({ limit: 1 })).next, "1");
  assert.equal(await src.filePath(a.id), await (await import("node:fs/promises")).realpath(path.join(g, "Eric Factory", "a.png")));
  assert.equal(await src.filePath("../../etc/passwd"), null);
  assert.equal(await src.filePath("f".repeat(40)), null);
  // an index entry pointing outside the gallery is refused
  const ix = JSON.parse(await readFile(path.join(indexDir, "assets.json"), "utf8"));
  ix.assets[a.id].paths = [{ gallery: "galleries", rel: "../../outside.png" }];
  await writeFile(path.join(indexDir, "assets.json"), JSON.stringify(ix));
  assert.equal(await src.filePath(a.id), null);
  const out = path.join(root, "outside.png"); await writeFile(out, png(1, 1));
  await symlink(out, path.join(g, "link.png")).catch(() => {});
  ix.assets[a.id].paths = [{ gallery: "galleries", rel: "link.png" }]; await writeFile(path.join(indexDir, "assets.json"), JSON.stringify(ix));
  assert.equal(await src.filePath(a.id), null, "symlink escape refused");
});

test("handler: /gallery lists, serves a file, pick copies into the library and leaves the gallery untouched", async () => {
  const { root, g, dirs } = await makeGallery();
  const indexDir = path.join(root, "repo", "photos", "index");
  const r = await syncIndex({ dirs, indexDir });
  const a = Object.values(r.assets).find((x) => x.paths[0].rel.endsWith("a.png"));
  const store = new LocalStore({ dir: path.join(root, "repo", "photos"), site: "moba" });
  const slots = { site: "moba", slots: [{ id: "moba/slots/hero", label: "Hero", page: "/", ratio: "16:9" }] };
  const h = createHandler({ store, slots, mode: "offline", auth: makeAuth({ disabled: true, secure: false }), readFile: (p) => readFile(p), gallery: new GallerySource({ dirs, indexDir }) });
  const before = await snapshot(g);
  const list = await (await h(new Request("http://127.0.0.1/api/photos/gallery"))).json();
  assert.equal(list.total, 2);
  const img = await h(new Request(`http://127.0.0.1${list.items.find((i) => i.id === a.id).file}`));
  assert.equal(img.status, 200); assert.equal(img.headers.get("content-type"), "image/png");
  assert.equal((await h(new Request("http://127.0.0.1/api/photos/gallery/file/..%2F..%2Fetc%2Fpasswd"))).status, 404);
  const pick = await (await h(new Request("http://127.0.0.1/api/photos/gallery/pick", { method: "POST", body: JSON.stringify({ id: a.id }) }))).json();
  assert.ok(pick.ok); assert.match(pick.item.id, /^moba\/library\/gallery-a-/);
  assert.equal((await store.getItem(pick.item.id)).local, true);
  assert.deepEqual(await snapshot(g), before, "gallery untouched after pick");
  assert.equal((await h(new Request("http://127.0.0.1/api/photos/gallery/pick", { method: "POST", body: JSON.stringify({ id: "e".repeat(40) }) }))).status, 404);
  const none = createHandler({ store, slots, mode: "offline", auth: makeAuth({ disabled: true, secure: false }) });
  assert.equal((await none(new Request("http://127.0.0.1/api/photos/gallery"))).status, 404, "no gallery route without --galleries");
});

test("CLI end to end: taxonomy init, index with catalog, tags-merge with rejects, rerun is a no-op", async () => {
  const { root, g } = await makeGallery();
  const repo = path.join(root, "repo");
  await mkdir(path.join(repo, "photos"), { recursive: true }); await mkdir(path.join(root, "content"), { recursive: true });
  await writeFile(path.join(repo, "photos", "slots.json"), JSON.stringify({ site: "moba", slots: [] }));
  await writeFile(path.join(root, "content", "coppa.json"), JSON.stringify({ code: "p17", name: "Coppa" }));
  await writeFile(path.join(g, "catalog.json"), JSON.stringify({ photos: [{ id: "a", rel: "Eric Factory/a.png", setting: "factory", people: false, description: "Factory" }] }));
  const bin = path.resolve("bin/site-kit-photo.js");
  const cli = (...a) => run(process.execPath, [bin, ...a, "--root", repo]).catch((e) => ({ stdout: e.stdout, stderr: e.stderr, code: e.code }));
  let o = await cli("taxonomy", "init", "--from-content", path.join(root, "content"), "--workspace", "moba");
  assert.match(o.stdout, /1 products/);
  assert.match((await cli("taxonomy", "check")).stdout, /ok: 1 products/);
  assert.match((await cli("taxonomy", "init", "--from-content", path.join(root, "content"))).stdout, /kept/);
  o = await cli("index", "--galleries", g);
  assert.match(o.stdout, /3 files|scanned 3/); assert.match(o.stdout, /catalogue catalog.json: 1 matched/); assert.match(o.stdout, /tag queue: 2 assets/);
  const ix = await loadIndex(path.join(repo, "photos", "index"));
  const aId = Object.values(ix.assets).find((x) => x.paths[0].rel.endsWith("a.png")).id;
  const bId = sha(png(300, 400, 2));
  await writeFile(path.join(repo, "photos", "index", "tags-2026-12-14.jsonl"), [
    JSON.stringify({ assetId: aId, product: ["p17"], shot: "process", people: { kind: "none" }, quality: 3, stock: false }),
    JSON.stringify({ assetId: bId, product: ["Coppa"], setting: "venue" }),
    "{broken",
  ].join("\n"));
  o = await cli("tags-merge");
  assert.match(o.stdout, /merged 1 of 2 lines/); assert.match(o.stdout, /1 rejected/); assert.match(o.stdout, /not JSON/); assert.equal(o.code, 1);
  assert.match(o.stdout, /did you mean p17/);
  const rej = (await readdir(path.join(repo, "photos", "index"))).find((n) => n.startsWith("tags-rejects-"));
  assert.ok(rej, "rejects file written, not dropped");
  const tags = await loadTags(path.join(repo, "photos", "index"));
  assert.equal(tags[aId].setting, "factory", "catalogue value kept where chat gave none"); assert.deepEqual(tags[aId].product, ["p17"]);
  assert.match((await cli("index", "--galleries", g)).stdout, /tag queue: 1 assets/);
  assert.equal((await cli("index")).code, 1, "no galleries given = clear error");
  const gi = await readFile(path.join(repo, "photos", "index", "untagged.jsonl"), "utf8");
  assert.equal(gi.trim().split("\n").length, 1);
});
