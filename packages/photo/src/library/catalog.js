// @ts-check
// catalog.json import (photo-sourcer catalogue -> Studio Asset + Tags), T19 s.4 mapping table.
// Matches by `rel` path inside the gallery, then by sha1 once known. Seeds tags only; never writes the catalogue.

const QUALITY = { low: 1, medium: 2, high: 3 };

/** catalog.json photo entry -> partial Tags fields (taggedBy "catalogue"). Product, shot, stock stay open for a chat pass. */
export function catalogEntryToTags(/** @type {any} */ e, /** @type {import("./taxonomy.js").Taxonomy|null} */ tax = null) {
  /** @type {any} */ const t = {};
  if (e.setting && (!tax || tax.settings.includes(e.setting))) t.setting = e.setting;
  if (typeof e.people === "boolean") t.people = { kind: e.people ? "unknown" : "none", consent: e.people ? "unknown" : "yes" };
  const q = QUALITY[/** @type {keyof typeof QUALITY} */ (String(e.quality?.resolution || "").toLowerCase())];
  if (q) t.quality = q;
  if (e.description) t.notes = String(e.description).slice(0, 500);
  const extra = {};
  for (const k of ["category", "type", "materials", "tags"]) if (Array.isArray(e[k]) && e[k].length) /** @type {any} */ (extra)[k] = e[k];
  if (e.primary) /** @type {any} */ (extra).primary = e.primary;
  if (e.quality?.usable_hero !== undefined) /** @type {any} */ (extra).usableHero = !!e.quality.usable_hero;
  if (Object.keys(extra).length) t.extra = extra;
  return t;
}

/**
 * @param {any} catalog parsed catalog.json ({photos:[...]} or a bare array)
 * @param {{id:string, gallery:string, rel:string}[]} assets index assets (id = sha1)
 * @param {{taxonomy?: import("./taxonomy.js").Taxonomy|null}} [o]
 * @returns {{lines:any[], matched:number, unmatched:any[], assetMeta:Record<string, any>}}
 */
export function importCatalog(catalog, assets, o = {}) {
  const photos = Array.isArray(catalog) ? catalog : Array.isArray(catalog?.photos) ? catalog.photos : [];
  const byRel = new Map(); const byShaPrefix = new Map();
  for (const a of assets) { byRel.set(String(a.rel).toLowerCase(), a); byRel.set(`${a.gallery}/${a.rel}`.toLowerCase(), a); }
  for (const e of photos) if (e.sha1) byShaPrefix.set(String(e.sha1), e);
  /** @type {any[]} */ const lines = []; /** @type {any[]} */ const unmatched = []; /** @type {Record<string, any>} */ const assetMeta = {};
  let matched = 0;
  for (const e of photos) {
    const a = byRel.get(String(e.rel || e.file || "").toLowerCase()) || assets.find((x) => e.sha1 && x.id === e.sha1);
    if (!a) { unmatched.push({ id: e.id, rel: e.rel }); continue; }
    matched++;
    const f = catalogEntryToTags(e, o.taxonomy || null);
    if (Object.keys(f).length) lines.push({ assetId: a.id, taggedBy: "catalogue", ...f });
    assetMeta[a.id] = { catalogId: e.id, width: e.w, height: e.h, ...(e.drive_url ? { driveUrl: e.drive_url } : {}), ...(e.cloudinary_id ? { cloudinaryId: e.cloudinary_id } : {}), title: e.primary || undefined };
  }
  return { lines, matched, unmatched, assetMeta };
}
