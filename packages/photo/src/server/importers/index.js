// @ts-check
// Catalogue importers. Each one lists photos at a source; the runner copies new or changed ones into
// <site>/library/<source>-<id> with tags source:<name>, status:new and context
// source, source_id, source_updated, source_url, caption. IDs are deterministic, so a re-run skips
// what it already has and re-imports only what changed at the source.
import { slugify, nowIso } from "../util.js";
import { drive } from "./drive.js";
import { instagram } from "./instagram.js";
import { metaCatalog } from "./meta-catalog.js";

/** @typedef {{sourceId:string, url:string, updatedAt:string, caption?:string, sourceUrl?:string, filename?:string, folder?:string}} SourcePhoto */
/** @typedef {{driveFolders?:string[]}} Extra */
/** @typedef {{name:string, label:string, configured:(env:Record<string,string|undefined>, extra?:Extra)=>boolean, list:(env:Record<string,string|undefined>, f:typeof fetch, extra?:Extra)=>Promise<SourcePhoto[]>}} Importer */

/** @type {Importer[]} */
export const IMPORTERS = [drive, instagram, metaCatalog];

export function configuredImporters(/** @type {Record<string,string|undefined>} */ env, /** @type {Extra} */ extra = {}) {
  return IMPORTERS.filter((i) => i.configured(env, extra)).map((i) => ({ name: i.name, label: i.label }));
}

/**
 * @param {import("../../types").Store} store
 * @param {{env:Record<string,string|undefined>, fetch?:typeof fetch, only?:string, maxItems?:number, deadlineMs?:number, extra?:Extra}} o
 */
export async function runImport(store, o) {
  const f = o.fetch || globalThis.fetch.bind(globalThis);
  const deadline = o.deadlineMs ? Date.now() + o.deadlineMs : Infinity;
  const max = o.maxItems ?? Infinity;
  const rep = { sources: /** @type {Record<string, {found:number, added:number, updated:number, skipped:number}>} */ ({}), errors: /** @type {string[]} */ ([]), remaining: 0 };
  let done = 0;
  for (const imp of IMPORTERS) {
    if (o.only && imp.name !== o.only) continue;
    if (!imp.configured(o.env, o.extra)) continue;
    const r = (rep.sources[imp.name] = { found: 0, added: 0, updated: 0, skipped: 0 });
    let list = [];
    try { list = await imp.list(o.env, f, o.extra); } catch (e) { rep.errors.push(`${imp.name}: ${/** @type {Error} */ (e).message}`); continue; }
    r.found = list.length;
    for (const p of list) {
      if (done >= max || Date.now() > deadline) { rep.remaining++; continue; }
      const id = `${store.site}/library/${imp.name}-${slugify(p.sourceId, 80)}`;
      try {
        const have = await store.getItem(id);
        if (have && have.ctx?.source_updated === p.updatedAt) { r.skipped++; continue; }
        await store.putItem({
          id, url: p.url, filename: p.filename,
          tags: [`source:${imp.name}`, have ? (have.tags.find((t) => t.startsWith("status:")) || "status:new") : "status:new"],
          ctx: { source: imp.name, source_id: p.sourceId, source_updated: p.updatedAt || "", source_url: p.sourceUrl || "", caption: (p.caption || "").slice(0, 300), imported_at: nowIso(), ...(p.folder ? { source_folder: p.folder } : {}) },
        });
        have ? r.updated++ : r.added++;
        done++;
      } catch (e) { rep.errors.push(`${imp.name} ${p.sourceId}: ${/** @type {Error} */ (e).message}`); }
    }
  }
  return rep;
}
