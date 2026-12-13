// @ts-check
// Library index: read-only scan of gallery folders, sha1 per file (cached, lazy), tags store, untagged queue.
// The galleries are NEVER written (V1 s.3, T19 D-T19-4): files are only read; everything written goes to indexDir
// (photos/index/ in the site repo), and indexDir must not sit inside a gallery.
import { promises as fs, createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { imageSize, orientationOf } from "./imagesize.js";
import { missingFields } from "./tags.js";

export const IMG_EXT = /\.(jpe?g|png|webp|gif|avif|heic)$/i;
const SKIP_DIR = /^(\.|_to_delete$|__pycache__$|node_modules$|\$RECYCLE)/i;
const SKIP_FILE = /^(\.|desktop\.ini$|thumbs\.db$)/i;
export const BATCH = 60;

/** @typedef {{label:string, dir:string}} GalleryDir */

const readJson = async (/** @type {string} */ p, /** @type {any} */ dflt) => { try { return JSON.parse((await fs.readFile(p, "utf8")).replace(/\u0000/g, "")); } catch { return dflt; } };
const sortKeys = (/** @type {Record<string, any>} */ o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
async function writeJson(/** @type {string} */ p, /** @type {any} */ v) {
  await fs.mkdir(path.dirname(p), { recursive: true });
  const tmp = p + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(v, null, 2) + "\n");
  await fs.rename(tmp, p);
}

/** Refuse an index folder inside a gallery (the galleries are read-only sources). */
export function assertOutsideGalleries(/** @type {string} */ indexDir, /** @type {GalleryDir[]} */ dirs) {
  const ix = path.resolve(indexDir) + path.sep;
  for (const g of dirs) {
    const gd = path.resolve(g.dir) + path.sep;
    if (ix.startsWith(gd)) throw new Error(`index folder ${indexDir} is inside gallery "${g.label}": galleries are read-only`);
  }
}

/** Walk the gallery dirs (read-only). Returns files sorted by gallery label then relative path. */
export async function scanGalleries(/** @type {GalleryDir[]} */ dirs) {
  /** @type {{gallery:string, rel:string, abs:string, bytes:number, mtimeMs:number}[]} */ const out = [];
  for (const g of dirs) {
    /** @param {string} d @param {string} relDir */
    const walk = async (d, relDir) => {
      let ents;
      try { ents = await fs.readdir(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.isDirectory()) { if (!SKIP_DIR.test(e.name)) await walk(path.join(d, e.name), relDir ? `${relDir}/${e.name}` : e.name); continue; }
        if (!e.isFile() || SKIP_FILE.test(e.name) || !IMG_EXT.test(e.name)) continue;
        const abs = path.join(d, e.name);
        const st = await fs.stat(abs);
        out.push({ gallery: g.label, rel: relDir ? `${relDir}/${e.name}` : e.name, abs, bytes: st.size, mtimeMs: Math.round(st.mtimeMs) });
      }
    };
    await walk(g.dir, "");
  }
  return out.sort((a, b) => (a.gallery + "\u0000" + a.rel).localeCompare(b.gallery + "\u0000" + b.rel));
}

/** sha1 of a file by streaming; also returns the first 64 KB for the size sniff. */
export function hashFile(/** @type {string} */ abs) {
  return new Promise((resolve, reject) => {
    const h = createHash("sha1"); let head = Buffer.alloc(0);
    const s = createReadStream(abs);
    s.on("data", (/** @type {Buffer} */ c) => { if (head.length < 65536) head = Buffer.concat([head, c]).subarray(0, 65536); h.update(c); });
    s.on("error", reject);
    s.on("end", () => resolve({ sha1: h.digest("hex"), head }));
  });
}

/**
 * Scan, hash (only new or changed files), and write photos/index/assets.json. Nothing is deleted: files that
 * disappeared stay in the index with `missing: true`.
 * @param {{dirs: GalleryDir[], indexDir: string, now?: string, hash?: typeof hashFile}} o
 */
export async function syncIndex(o) {
  assertOutsideGalleries(o.indexDir, o.dirs);
  const now = o.now || new Date().toISOString();
  const hash = o.hash || hashFile;
  const file = path.join(o.indexDir, "assets.json");
  const prev = await readJson(file, { version: 1, files: {}, assets: {} });
  const files = await scanGalleries(o.dirs);
  /** @type {Record<string, any>} */ const nextFiles = {};
  /** @type {Record<string, any>} */ const assets = {};
  for (const [id, a] of Object.entries(prev.assets || {})) assets[id] = { .../** @type {any} */ (a), paths: (/** @type {any} */ (a).paths || []).map((/** @type {any} */ p) => ({ ...p, missing: true })) };
  const stats = { files: files.length, hashed: 0, reused: 0, added: 0, changed: 0, missing: 0, duplicates: 0, galleries: o.dirs.map((g) => g.label) };
  for (const f of files) {
    const key = `${f.gallery}|${f.rel}`;
    const old = prev.files?.[key];
    let sha1; let head = null;
    if (old && old.bytes === f.bytes && old.mtimeMs === f.mtimeMs) { sha1 = old.sha1; stats.reused++; }
    else { const h = await hash(f.abs); sha1 = h.sha1; head = h.head; stats.hashed++; if (old) stats.changed++; }
    nextFiles[key] = { sha1, bytes: f.bytes, mtimeMs: f.mtimeMs };
    let a = assets[sha1];
    if (!a) {
      if (!head) head = (await hashFile(f.abs)).head;
      const sz = imageSize(head);
      a = assets[sha1] = { id: sha1, bytes: f.bytes, ...(sz ? { width: sz.width, height: sz.height, orientation: orientationOf(sz.width, sz.height) } : {}), firstSeen: now, paths: [] };
      stats.added++;
    }
    const existing = a.paths.find((/** @type {any} */ p) => p.gallery === f.gallery && p.rel === f.rel);
    if (existing) delete existing.missing; else a.paths.push({ gallery: f.gallery, rel: f.rel });
    a.lastSeen = now;
  }
  for (const a of Object.values(assets)) {
    a.paths.sort((/** @type {any} */ x, /** @type {any} */ y) => (x.gallery + x.rel).localeCompare(y.gallery + y.rel));
    a.paths = a.paths.filter((/** @type {any} */ p, /** @type {number} */ i, /** @type {any[]} */ arr) => i === arr.findIndex((q) => q.gallery === p.gallery && q.rel === p.rel));
    const live = a.paths.filter((/** @type {any} */ p) => !p.missing);
    if (live.length) delete a.missing; else a.missing = true;
    if (live.length > 1) stats.duplicates++;
    if (a.missing) stats.missing++;
    // primary path = first live path, else first known
    const prim = live[0] || a.paths[0];
    if (prim) { a.gallery = prim.gallery; a.rel = prim.rel; }
  }
  await writeJson(file, { version: 1, updatedAt: now, files: sortKeys(nextFiles), assets: sortKeys(assets) });
  return { assets, stats, scanned: files };
}

export async function loadIndex(/** @type {string} */ indexDir) {
  return readJson(path.join(indexDir, "assets.json"), { version: 1, files: {}, assets: {} });
}
export async function loadTags(/** @type {string} */ indexDir) {
  return (await readJson(path.join(indexDir, "tags.json"), { version: 1, tags: {} })).tags || {};
}
export async function saveTags(/** @type {string} */ indexDir, /** @type {Record<string, any>} */ tags, /** @type {string} */ now = new Date().toISOString()) {
  await writeJson(path.join(indexDir, "tags.json"), { version: 1, updatedAt: now, tags: sortKeys(tags) });
}
export async function saveAssetMeta(/** @type {string} */ indexDir, /** @type {Record<string, any>} */ meta) {
  const ix = await loadIndex(indexDir);
  let n = 0;
  for (const [id, m] of Object.entries(meta)) {
    const a = ix.assets[id]; if (!a) continue;
    for (const [k, v] of Object.entries(m)) if (v !== undefined && v !== "" && a[k] === undefined) { a[k] = v; n++; }
    if (!a.orientation) a.orientation = orientationOf(a.width, a.height);
  }
  if (n) await writeJson(path.join(indexDir, "assets.json"), { ...ix, assets: sortKeys(ix.assets) });
  return n;
}

/**
 * Queue of assets that still need tagging (no record, or required fields open), at most `limit` per batch, written to
 * photos/index/untagged.jsonl. Each line says which fields are missing and what is already known (catalogue).
 * @param {{index:any, tags:Record<string,any>, dirs:GalleryDir[], indexDir:string, limit?:number}} o
 */
export async function writeUntagged(o) {
  const limit = o.limit || BATCH;
  const byLabel = Object.fromEntries(o.dirs.map((g) => [g.label, g.dir]));
  const pending = Object.values(o.index.assets)
    .filter((/** @type {any} */ a) => !a.missing && missingFields(o.tags[a.id]).length)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => (a.gallery + a.rel).localeCompare(b.gallery + b.rel));
  const batch = pending.slice(0, limit);
  const lines = batch.map((/** @type {any} */ a) => {
    const t = o.tags[a.id];
    const known = {};
    if (t) for (const k of ["setting", "people", "quality", "notes", "extra"]) if (t[k] !== undefined) /** @type {any} */ (known)[k] = t[k];
    return JSON.stringify({ assetId: a.id, path: `${a.gallery}/${a.rel}`, file: byLabel[a.gallery] ? path.join(byLabel[a.gallery], ...a.rel.split("/")) : undefined, width: a.width, height: a.height, orientation: a.orientation, missing: missingFields(t), known });
  });
  await fs.mkdir(o.indexDir, { recursive: true });
  await fs.writeFile(path.join(o.indexDir, "untagged.jsonl"), lines.length ? lines.join("\n") + "\n" : "");
  return { pending: pending.length, written: lines.length, batches: Math.ceil(pending.length / limit) };
}
