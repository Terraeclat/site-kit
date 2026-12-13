#!/usr/bin/env node
// @ts-check
// site-kit-photo — the offline half of the photo tool. Run inside a site repo.
//   init  --site <slug>      create photos/slots.json, photos/.gitignore, the 2 Netlify function files (never overwrites)
//   check                    validate photos/slots.json
//   dev   [--port 4747] [--offline]
//                            local admin at http://127.0.0.1:4747/admin/photos (no password; localhost only).
//                            With CLOUDINARY_URL set and online: sync at start, after every change, and every 60 s.
//   sync  [--download]       two-way sync photos/ <-> Cloudinary (newer wins, tie = online; nothing deleted)
//   pull | push              sync, reported as one direction (same rules)
//   import [--source drive|instagram|catalog] [--local]
//                            run catalogue importers (to Cloudinary when CLOUDINARY_URL is set, else into photos/)
//   ig-refresh               print a refreshed Instagram token (put it in .env and in Netlify)
// Studio (for Claude's routine; online when PHOTO_SITE_URL + PHOTO_TOKEN are set, else the local copy):
//   jobs                     list jobs waiting for Claude (JSON)
//   job-done <id> <result>   mark a job done with a one-line result
//   stories [--status s]     list stories (JSON)
//   story-add <file.json>    add draft stories (one object or an array: fields, template, photo, source)
//   export                   save everything (stories, requests, sources) to photos/studio-export.json
// Library index (read-only galleries; files go to photos/index/; V3):
//   taxonomy init --from-content <dir> [--workspace moba] [--force]   products from content/products/*.json -> photos/index/taxonomy.json
//   taxonomy check                                                      validate taxonomy.json
//   index [--galleries "<dir>;<dir>"] [--catalog <catalog.json>] [--limit 60]
//                            scan galleries (never written), hash new files, import catalog.json tags, write
//                            photos/index/{assets,tags}.json and untagged.jsonl (<= 60 per batch)
//   tags-merge [file.jsonl ...]   validate tags-*.jsonl against the taxonomy and merge into tags.json; rejects are listed
//   dev --galleries "<dir>;<dir>"   (or galleryDirs in photos/studio.json + --projects-root) show the galleries read-only
// Settings come from the environment or a git-ignored .env file in the repo root.
import http from "node:http";
import { promises as fs, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { loadSlots, checkSlots } from "../src/slots.js";
import { LocalStore } from "../src/server/local-store.js";
import { CloudinaryStore } from "../src/server/cloudinary-store.js";
import { syncStores } from "../src/server/sync.js";
import { createHandler } from "../src/server/handler.js";
import { makeAuth } from "../src/server/auth.js";
import { runImport } from "../src/server/importers/index.js";
import { refreshInstagramToken } from "../src/server/importers/instagram.js";
import { parseCloudinaryUrl } from "../src/server/util.js";
import { fileDocs } from "../src/server/docs.js";
import { loadStudioConfig } from "../src/library/studio-config.js";
import { buildTaxonomy, checkTaxonomy, productsFromContent } from "../src/library/taxonomy.js";
import { syncIndex, loadIndex, loadTags, saveTags, saveAssetMeta, writeUntagged } from "../src/library/indexer.js";
import { importCatalog } from "../src/library/catalog.js";
import { mergeTags, parseJsonl } from "../src/library/tags.js";
import { GallerySource } from "../src/library/gallery-source.js";

const argv = process.argv.slice(2);
const cmd = argv[0] || "help";
const flag = (/** @type {string} */ n) => argv.includes(`--${n}`);
const opt = (/** @type {string} */ n, /** @type {string} */ d = "") => { const i = argv.indexOf(`--${n}`); return i > -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const root = path.resolve(opt("root", process.cwd()));
const dir = path.join(root, "photos");

function loadEnv() {
  /** @type {Record<string,string|undefined>} */
  const env = { ...process.env };
  const f = path.join(root, ".env");
  if (existsSync(f)) for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

async function readSlots() {
  const raw = await fs.readFile(path.join(dir, "slots.json"), "utf8").catch(() => { throw new Error("photos/slots.json not found: run `site-kit-photo init --site <slug>` first"); });
  return loadSlots(JSON.parse(raw.replace(/\u0000/g, "")));
}

function stores(/** @type {any} */ slots, /** @type {any} */ env) {
  const c = parseCloudinaryUrl(env.CLOUDINARY_URL);
  const local = new LocalStore({ dir, site: slots.site, cloudName: c?.cloudName });
  const remote = c ? new CloudinaryStore({ ...c, site: slots.site }) : null;
  return { local, remote };
}

function printRep(/** @type {any} */ r) {
  console.log(`items: ${r.pushedItems} up, ${r.pulledItems} down, ${r.indexedItems} indexed · slots: ${r.pushedSlots} up, ${r.pulledSlots} down`);
  for (const c of r.conflicts) console.log("conflict:", c);
  for (const e of r.errors) console.log("error:", e);
}

const STARTER = (/** @type {string} */ site) => JSON.stringify({ site, slots: [
  { id: `${site}/slots/home-hero`, label: "Home: hero", page: "/", ratio: "16:9", required: true },
  { id: `${site}/slots/about-team`, label: "About: team photo", page: "/about/", ratio: "4:3" },
] }, null, 2) + "\n";

const FN_ADMIN = `import slots from "../../photos/slots.json" with { type: "json" };
import { photoAdmin } from "@site-kit/photo/netlify";
export default photoAdmin({ slots });
export const config = { path: ["/admin/photos", "/api/photos/*"] };
`;
const FN_IMPORT = `import slots from "../../photos/slots.json" with { type: "json" };
import { photoImport } from "@site-kit/photo/netlify";
export default photoImport({ slots });
export const config = { schedule: "@daily" };
`;

async function writeNew(/** @type {string} */ p, /** @type {string} */ s) {
  if (existsSync(p)) { console.log("kept (exists):", path.relative(root, p)); return; }
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, s);
  console.log("created:", path.relative(root, p));
}


/** Gallery folders for the library index: --galleries "a;b" or photos/studio.json galleryDirs under --projects-root. */
async function galleryDirs(/** @type {any} */ studio, /** @type {any} */ env) {
  const labels = (studio?.galleryDirs || []).map((/** @type {string} */ x) => x.replace(/\/+$/, ""));
  const explicit = opt("galleries");
  const labelFor = (/** @type {string} */ d) => { const n = d.replace(/\\/g, "/").replace(/\/+$/, ""); return labels.find((/** @type {string} */ l) => n.endsWith("/" + l) || n === l) || path.basename(n); };
  if (explicit) return explicit.split(";").map((x) => x.trim()).filter(Boolean).map((d) => ({ label: labelFor(d), dir: path.resolve(d) }));
  const pr = opt("projects-root") || env.PHOTO_PROJECTS_ROOT;
  if (pr && labels.length) return labels.map((/** @type {string} */ l) => ({ label: l, dir: path.resolve(pr, ...l.split("/")) }));
  return [];
}
async function loadTaxonomy(/** @type {any} */ studio, /** @type {string} */ site) {
  const f = path.join(root, studio?.taxonomyFile || "photos/index/taxonomy.json");
  try { return { tax: JSON.parse((await fs.readFile(f, "utf8")).replace(/\u0000/g, "")), file: f }; }
  catch { return { tax: buildTaxonomy({ workspace: site || "site", products: [] }), file: null }; }
}
async function readLibraryCtx() {
  const env = loadEnv();
  const studio = await loadStudioConfig(root);
  let site = studio?.site || opt("workspace");
  if (!site) { try { site = JSON.parse(readFileSync(path.join(dir, "slots.json"), "utf8").replace(/\u0000/g, "")).site; } catch { /* none */ } }
  return { env, studio, site: site || "", indexDir: path.join(dir, "index"), dirs: await galleryDirs(studio, env) };
}

async function libraryCommand() {
  if (cmd === "taxonomy") {
    const sub = argv[1];
    const { studio, site, indexDir } = await readLibraryCtx();
    const file = path.join(indexDir, "taxonomy.json");
    if (sub === "init") {
      const from = opt("from-content"); if (!from) throw new Error("--from-content <dir with product .json files> needed");
      if (existsSync(file) && !flag("force")) { console.log("kept (exists, use --force):", path.relative(root, file)); return; }
      const t = buildTaxonomy({ workspace: opt("workspace") || site, products: await productsFromContent(path.resolve(from)) });
      const p = checkTaxonomy(t); if (p.length) { for (const x of p) console.log("problem:", x); process.exitCode = 1; return; }
      await fs.mkdir(indexDir, { recursive: true });
      await fs.writeFile(file, JSON.stringify(t, null, 2) + "\n");
      console.log(`created: ${path.relative(root, file)} (${t.products.length} products, ${t.settings.length} settings, ${t.shots.length} shots). Add synonyms (e.g. Russian/Indonesian names) by hand.`);
      return;
    }
    if (sub === "check") {
      const { tax, file: f } = await loadTaxonomy(studio, site);
      if (!f) throw new Error("photos/index/taxonomy.json not found: run `taxonomy init --from-content <dir>`");
      const p = checkTaxonomy(tax);
      if (p.length) { for (const x of p) console.log("problem:", x); process.exitCode = 1; } else console.log(`ok: ${tax.products.length} products for ${tax.workspace}`);
      return;
    }
    throw new Error("taxonomy init|check");
  }
  if (cmd === "index") {
    const { studio, site, indexDir, dirs } = await readLibraryCtx();
    if (!dirs.length) throw new Error('no galleries: pass --galleries "<dir>;<dir>" or set galleryDirs in photos/studio.json and pass --projects-root');
    const rep = await syncIndex({ dirs, indexDir });
    console.log(`scanned ${rep.stats.files} files in ${dirs.map((d) => d.label).join(", ")}: ${rep.stats.added} new, ${rep.stats.hashed} hashed, ${rep.stats.reused} cached, ${rep.stats.changed} changed, ${rep.stats.missing} missing, ${rep.stats.duplicates} duplicates`);
    const { tax } = await loadTaxonomy(studio, site);
    const catName = opt("catalog") || studio?.catalogFile || "catalog.json";
    let catFile = path.isAbsolute(catName) && existsSync(catName) ? catName : "";
    for (const g of dirs) if (!catFile && existsSync(path.join(g.dir, catName))) catFile = path.join(g.dir, catName);
    let tags = await loadTags(indexDir);
    if (catFile) {
      const cat = JSON.parse(readFileSync(catFile, "utf8").replace(/\u0000/g, ""));
      const imp = importCatalog(cat, Object.values(rep.assets), { taxonomy: tax });
      const m = mergeTags(tags, imp.lines, { taxonomy: tax });
      tags = m.tags; await saveTags(indexDir, tags);
      await saveAssetMeta(indexDir, imp.assetMeta);
      console.log(`catalogue ${path.basename(catFile)}: ${imp.matched} matched, ${imp.unmatched.length} not in the galleries, ${m.rejects.length} rejected`);
      for (const r of m.rejects.slice(0, 5)) console.log("  reject:", r.assetId, r.errors.join("; "));
    } else console.log("no catalog.json found (fine: everything goes to the tag queue)");
    const q = await writeUntagged({ index: await loadIndex(indexDir), tags, dirs, indexDir, limit: Number(opt("limit", "60")) });
    console.log(`tag queue: ${q.pending} assets need tags (${q.batches} batches); wrote ${q.written} lines to photos/index/untagged.jsonl`);
    return;
  }
  if (cmd === "tags-merge") {
    const { studio, site, indexDir, dirs } = await readLibraryCtx();
    const { tax, file } = await loadTaxonomy(studio, site);
    if (!file) console.log("note: no taxonomy.json yet: only product \"unknown\" will validate");
    const probs = checkTaxonomy(tax); if (probs.length) throw new Error("taxonomy: " + probs.join("; "));
    const names = []; for (const a of argv.slice(1)) { if (a.startsWith("--")) break; names.push(a); } // files come before any --option
    const files = names.length ? names.map((n) => path.resolve(n)) : (await fs.readdir(indexDir).catch(() => [])).filter((n) => /^tags-.*\.jsonl$/.test(n) && !/^tags-rejects/.test(n)).sort().map((n) => path.join(indexDir, n));
    if (!files.length) { console.log("no tags-*.jsonl files to merge"); return; }
    const ix = await loadIndex(indexDir);
    let tags = await loadTags(indexDir);
    const all = []; let bad = 0;
    for (const f of files) { const { lines, bad: b } = parseJsonl(readFileSync(f, "utf8")); all.push(...lines); bad += b.length; for (const x of b) console.log(`${path.basename(f)} line ${x.n}: not JSON (${x.error})`); }
    const m = mergeTags(tags, all, { taxonomy: tax, known: (id) => !!ix.assets[id] });
    await saveTags(indexDir, m.tags);
    console.log(`merged ${m.accepted} of ${all.length} lines from ${files.length} file(s); ${m.rejects.length} rejected, ${m.skipped.length} fields kept from a person's edit${bad ? `, ${bad} unreadable lines` : ""}`);
    for (const r of m.rejects) console.log(`  reject line ${r.n} ${r.assetId || ""}: ${r.errors.join("; ")}`);
    if (m.rejects.length) {
      const out = path.join(indexDir, `tags-rejects-${new Date().toISOString().slice(0, 10)}.jsonl`);
      await fs.writeFile(out, m.rejects.map((r) => JSON.stringify({ errors: r.errors, line: r.line })).join("\n") + "\n");
      console.log("rejects saved:", path.relative(root, out)); process.exitCode = 1;
    }
    if (dirs.length) { const q = await writeUntagged({ index: ix, tags: m.tags, dirs, indexDir }); console.log(`tag queue: ${q.pending} still open (${q.batches} batches)`); }
    return;
  }
}

async function main() {
  const env = loadEnv();
  if (cmd === "init") {
    const site = opt("site");
    if (!/^[a-z0-9-]+$/.test(site)) throw new Error("--site <slug> needed (lower-case letters, digits, -)");
    await writeNew(path.join(dir, "slots.json"), STARTER(site));
    await writeNew(path.join(dir, ".gitignore"), "library/\nstate.json.tmp\nstudio/renders/\nstudio-export.json\nindex/untagged.jsonl\nindex/*.tmp\n");
    await writeNew(path.join(root, "netlify/functions/photos.mts"), FN_ADMIN);
    await writeNew(path.join(root, "netlify/functions/photos-import.mts"), FN_IMPORT);
    console.log(`\nNext: edit photos/slots.json, then set in Netlify (Site settings → Environment variables):\n  CLOUDINARY_URL, PHOTO_ADMIN_PASSWORD, PHOTO_ADMIN_SECRET (32+ random chars)\n  optional: GOOGLE_API_KEY + PHOTO_DRIVE_FOLDER_ID, PHOTO_IG_TOKEN, PHOTO_META_CATALOG_ID + PHOTO_META_TOKEN\nLocally the same keys go in .env (git-ignored).`);
    return;
  }
  if (cmd === "check") {
    const raw = JSON.parse(await fs.readFile(path.join(dir, "slots.json"), "utf8"));
    const p = checkSlots(raw);
    if (p.length) { for (const x of p) console.log(`[${x.index}] ${x.id || ""} ${x.problem}`); process.exitCode = 1; }
    else console.log(`ok: ${raw.slots.length} slots for ${raw.site}`);
    return;
  }
  if (cmd === "ig-refresh") {
    if (!env.PHOTO_IG_TOKEN) throw new Error("PHOTO_IG_TOKEN not set");
    const r = await refreshInstagramToken(env.PHOTO_IG_TOKEN);
    console.log(`new token (valid ~${Math.round(r.expiresIn / 86400)} days):\n${r.token}`);
    return;
  }
  if (["taxonomy", "index", "tags-merge"].includes(cmd)) { await libraryCommand(); return; }
  const slots = await readSlots();
  const { local, remote } = stores(slots, env);

  if (["sync", "pull", "push"].includes(cmd)) {
    if (!remote) throw new Error("CLOUDINARY_URL not set: nothing to sync with");
    printRep(await syncStores(local, remote, { download: flag("download"), slotIds: slots.slots.map((s) => s.id), log: flag("verbose") ? console.log : undefined }));
    return;
  }
  if (cmd === "import") {
    const target = remote && !flag("local") ? remote : local;
    const rep = await runImport(target, { env, only: opt("source") || undefined });
    console.log(JSON.stringify(rep, null, 2));
    if (target === remote) console.log("Imported online. Run `site-kit-photo sync` to mirror into photos/.");
    return;
  }
  if (["jobs", "job-done", "stories", "story-add", "export"].includes(cmd)) {
    const call = await apiClient(env, slots, local);
    let r;
    if (cmd === "jobs") r = (await call("GET", "/jobs")).jobs.filter((/** @type {any} */ j) => j.status === "queued");
    if (cmd === "job-done") r = await call("POST", `/jobs/${argv[1]}/done`, { result: argv.slice(2).join(" ") });
    if (cmd === "stories") { r = (await call("GET", "/stories")).stories; const st = opt("status"); if (st) r = r.filter((/** @type {any} */ s) => s.status === st); r = r.map((/** @type {any} */ s) => ({ id: s.id, status: s.status, title: s.title, template: s.template, photo: s.photo, fields: s.fields, comments: s.comments })); }
    if (cmd === "story-add") { const list = [].concat(JSON.parse(readFileSync(path.resolve(argv[1]), "utf8"))); r = []; for (const s of list) r.push((await call("POST", "/stories", s)).story.id); }
    if (cmd === "export") { r = await call("GET", "/export"); await fs.writeFile(path.join(dir, "studio-export.json"), JSON.stringify(r, null, 2)); r = `saved photos/studio-export.json (${Object.keys(r.docs).length} docs)`; }
    console.log(typeof r === "string" ? r : JSON.stringify(r, null, 2));
    return;
  }
  if (cmd === "dev") {
    const port = Number(opt("port", "4747"));
    const online = remote && !flag("offline");
    let syncing = Promise.resolve();
    const doSync = () => (syncing = syncing.then(async () => {
      if (!online) return;
      try { const r = await syncStores(local, /** @type {any} */ (remote), { slotIds: slots.slots.map((s) => s.id) }); if (r.pushedItems + r.pulledItems + r.pushedSlots + r.pulledSlots + r.indexedItems) printRep(r); for (const e of r.errors) console.log("sync error:", e); }
      catch (e) { console.log("offline? sync skipped:", /** @type {Error} */ (e).message); }
    }));
    await local.scanInbox();
    if (online) { console.log("syncing with Cloudinary…"); await doSync(); }
    const docs = await fileDocs(path.join(dir, "studio"));
    let gallery;
    if (flag("galleries") || opt("projects-root") || env.PHOTO_PROJECTS_ROOT) {
      const lc = await readLibraryCtx();
      if (lc.dirs.length) { await syncIndex({ dirs: lc.dirs, indexDir: lc.indexDir }); gallery = new GallerySource({ dirs: lc.dirs, indexDir: lc.indexDir }); console.log(`galleries (read-only): ${lc.dirs.map((d) => d.label).join(", ")}`); }
      else console.log("--galleries given but no folder found: not shown");
    }
    const handle = createHandler({ store: local, slots, env, docs, secret: env.PHOTO_ADMIN_SECRET || "local-only-secret-not-for-live-use", mode: "offline", gallery, ownerName: env.PHOTO_OWNER_NAME || "You", auth: makeAuth({ disabled: true, secure: false }), afterWrite: doSync, readFile: (p) => fs.readFile(p) });
    const server = http.createServer(async (req, res) => {
      try {
        const chunks = []; for await (const c of req) chunks.push(c);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        const r = await handle(new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: /** @type {any} */ (req.headers), body: ["GET", "HEAD"].includes(String(req.method)) ? undefined : body, duplex: "half" }));
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) { res.writeHead(500); res.end(String(/** @type {Error} */ (e).message)); }
    });
    server.listen(port, "127.0.0.1", () => console.log(`photo admin (${online ? "local + live sync" : "offline"}): http://127.0.0.1:${port}/admin/photos`));
    if (online) setInterval(doSync, 60_000).unref();
    return;
  }
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(2, 34).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
}

/** Studio API: the live site (PHOTO_SITE_URL + PHOTO_TOKEN, e.g. Claude's routine) or the local copy. */
async function apiClient(/** @type {any} */ env, /** @type {any} */ slots, /** @type {any} */ local) {
  if (env.PHOTO_SITE_URL && env.PHOTO_TOKEN) {
    const base = String(env.PHOTO_SITE_URL).replace(/\/+$/, "");
    return async (/** @type {string} */ method, /** @type {string} */ p, /** @type {any} */ body) => {
      const r = await fetch(`${base}/api/photos${p}`, { method, headers: { authorization: `Bearer ${env.PHOTO_TOKEN}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j;
    };
  }
  const docs = await fileDocs(path.join(dir, "studio"));
  const handle = createHandler({ store: local, slots, env, docs, mode: "offline", ownerName: "Claude (local)", auth: makeAuth({ disabled: true, secure: false }) });
  return async (/** @type {string} */ method, /** @type {string} */ p, /** @type {any} */ body) => {
    const r = await handle(new Request(`http://127.0.0.1/api/photos${p}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }));
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j;
  };
}

main().catch((e) => { console.error("error:", e.message); process.exitCode = 1; });
