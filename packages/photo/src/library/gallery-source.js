// @ts-check
// Read-only gallery source for the offline Studio (`site-kit-photo dev --galleries ...`): lists indexed assets with their
// tags and serves a file by asset id. Never copies, writes, moves or deletes anything in a gallery.
import { promises as fs } from "node:fs";
import path from "node:path";
import { loadIndex, loadTags } from "./indexer.js";
import { missingFields, canUseForSocial } from "./tags.js";
import { normTerm } from "./taxonomy.js";

export class GallerySource {
  /** @param {{dirs: import("./indexer.js").GalleryDir[], indexDir: string}} o */
  constructor(o) { this.kind = /** @type {const} */ ("gallery"); this.dirs = o.dirs.map((g) => ({ label: g.label, dir: path.resolve(g.dir) })); this.indexDir = o.indexDir; }

  /** @param {{q?:string, gallery?:string, untagged?:boolean, product?:string, cursor?:string, limit?:number}} [o] */
  async list(o = {}) {
    const ix = await loadIndex(this.indexDir); const tags = await loadTags(this.indexDir);
    const q = normTerm(o.q || "");
    let all = Object.values(ix.assets).filter((/** @type {any} */ a) => !a.missing).filter((/** @type {any} */ a) => {
      const t = tags[a.id];
      if (o.gallery && a.gallery !== o.gallery) return false;
      if (o.untagged && !missingFields(t).length) return false;
      if (o.product && !(t?.product || []).includes(o.product)) return false;
      if (q) { const hay = normTerm([a.rel, a.title, t?.notes, ...(t?.product || []), t?.setting, ...Object.values(t?.extra || {}).flat()].join(" ")); if (!hay.includes(q)) return false; }
      return true;
    }).sort((/** @type {any} */ a, /** @type {any} */ b) => (a.gallery + a.rel).localeCompare(b.gallery + b.rel));
    const start = Number(o.cursor || 0), limit = o.limit || 60;
    const items = all.slice(start, start + limit).map((/** @type {any} */ a) => ({
      id: a.id, gallery: a.gallery, rel: a.rel, width: a.width, height: a.height, orientation: a.orientation, bytes: a.bytes,
      file: `/api/photos/gallery/file/${a.id}`, tags: tags[a.id] || null, open: missingFields(tags[a.id]), socialOk: canUseForSocial(tags[a.id]),
      dupes: a.paths.filter((/** @type {any} */ p) => !p.missing).length > 1,
    }));
    return { items, total: all.length, next: start + limit < all.length ? String(start + limit) : undefined };
  }

  /** Absolute file path for an asset id, only when it resolves inside a registered gallery dir (no traversal, no symlink escape). */
  async filePath(/** @type {string} */ id) {
    if (!/^[0-9a-f]{40}$/.test(id)) return null;
    const a = (await loadIndex(this.indexDir)).assets[id];
    if (!a || a.missing) return null;
    for (const p of a.paths) {
      if (p.missing) continue;
      const g = this.dirs.find((d) => d.label === p.gallery); if (!g) continue;
      const abs = path.resolve(g.dir, ...String(p.rel).split("/"));
      if (!abs.startsWith(g.dir + path.sep)) continue;
      try { const real = await fs.realpath(abs); const rg = await fs.realpath(g.dir); if (real.startsWith(rg + path.sep)) return real; } catch { /* try next path */ }
    }
    return null;
  }
}
