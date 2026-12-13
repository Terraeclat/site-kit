// @ts-check
// Taxonomy file (photos/index/taxonomy.json): the one tag vocabulary per workspace (T19 D-T19-5).
// Base = the photo-sourcer catalogue taxonomy (catalog.py); product codes + synonyms are the extension.
// Pure functions + one reader for a site's content/products/*.json (read-only).
import { promises as fs } from "node:fs";
import path from "node:path";

export const SHOTS = ["pack", "sliced", "plated", "platter", "process", "venue"];
export const PEOPLE_KINDS = ["none", "staff", "customer", "unknown"]; // "unknown" only comes from the catalogue's yes/no flag
export const CONSENT = ["yes", "no", "unknown"];

/** Same lists as tools/photo-sourcer/scripts/catalog.py TAXONOMY (kept in step by hand; the file below carries them). */
export const CATALOGUE_BASE = {
  category: ["outdoor-furniture", "indoor-furniture", "kitchenware", "decor", "weaving-textiles", "lighting", "people", "process", "material", "interior"],
  type: ["dining-set", "dining-table", "chair", "lounge-chair", "sofa", "daybed", "sun-lounger", "bench", "stool", "coffee-table", "side-table", "bar-set", "cabinet", "sideboard", "shelf", "bed", "headboard", "mirror", "screen", "pendant-light", "floor-lamp", "table-lamp", "basket", "bowl", "tray", "vase", "sculpture", "planter", "tableware", "textile", "rug"],
  materials: ["teak", "reclaimed-teak", "mahogany", "suar", "ulin", "rattan", "cane", "bamboo", "seagrass", "water-hyacinth", "coconut", "stone", "marble", "metal", "glass", "ceramic", "stoneware", "leather", "fabric"],
  setting: ["studio-white", "studio-plain", "villa-terrace", "poolside", "garden", "interior-room", "showroom", "lifestyle", "outdoor", "workshop", "factory"],
  attributes: ["modern", "rustic", "carved", "woven", "minimal", "contract-grade", "close-up", "wide", "detail", "set", "single", "hero-quality"],
};

/** Normalise a term for synonym lookup: lower case, accents off, non-letters to one space (keeps Cyrillic). */
export function normTerm(/** @type {unknown} */ s) {
  return String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/**
 * @typedef {{code:string, name:string, slug?:string, category?:string, synonyms?:string[]}} Product
 * @typedef {{schema:number, workspace:string, products:Product[], settings:string[], shots:string[], people:string[], catalogue:Record<string,string[]>}} Taxonomy
 */

/** @param {{workspace:string, products?:Product[], settings?:string[], shots?:string[], catalogue?:Record<string,string[]>}} o @returns {Taxonomy} */
export function buildTaxonomy(o) {
  const catalogue = o.catalogue || CATALOGUE_BASE;
  return {
    schema: 1,
    workspace: o.workspace,
    products: (o.products || []).map((p) => ({ code: p.code, name: p.name, ...(p.slug ? { slug: p.slug } : {}), ...(p.category ? { category: p.category } : {}), synonyms: [...(p.synonyms || [])] })),
    settings: [...(o.settings || catalogue.setting || [])],
    shots: [...(o.shots || SHOTS)],
    people: [...PEOPLE_KINDS],
    catalogue,
  };
}

/** Problems with a taxonomy object (empty list = valid). Duplicate codes and synonyms that point at two products are errors. */
export function checkTaxonomy(/** @type {any} */ t) {
  /** @type {string[]} */ const out = [];
  if (!t || typeof t !== "object") return ["taxonomy is not an object"];
  if (t.schema !== 1) out.push("schema must be 1");
  if (!/^[a-z0-9-]+$/.test(String(t.workspace || ""))) out.push("workspace must be a lower-case slug");
  if (!Array.isArray(t.products)) out.push("products must be an array");
  const codes = new Set(); const terms = new Map();
  for (const [i, p] of (Array.isArray(t.products) ? t.products : []).entries()) {
    if (!p || typeof p.code !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(p.code)) { out.push(`products[${i}]: code must be lower-case letters, digits, - or _`); continue; }
    if (p.code === "unknown") out.push(`products[${i}]: "unknown" is reserved`);
    if (codes.has(p.code)) out.push(`products[${i}]: duplicate code ${p.code}`);
    codes.add(p.code);
    if (!p.name) out.push(`products[${i}] ${p.code}: name missing`);
    for (const term of [p.name, p.slug, ...(p.synonyms || [])].filter(Boolean)) {
      const k = normTerm(term);
      if (!k) continue;
      const prev = terms.get(k);
      if (prev && prev !== p.code) out.push(`term "${term}" points at both ${prev} and ${p.code}`);
      terms.set(k, p.code);
    }
  }
  for (const k of ["settings", "shots"]) if (!Array.isArray(t[k]) || !t[k].every((/** @type {any} */ x) => typeof x === "string" && x)) out.push(`${k} must be a list of words`);
  return out;
}

/** Product code for a code, slug, name or synonym; null when nothing matches (never guessed). */
export function resolveProduct(/** @type {Taxonomy} */ t, /** @type {unknown} */ term) {
  const k = normTerm(term);
  if (!k) return null;
  for (const p of t.products) if (normTerm(p.code) === k) return p.code;
  for (const p of t.products) if ([p.name, p.slug, ...(p.synonyms || [])].some((x) => x && normTerm(x) === k)) return p.code;
  return null;
}

/** Read content/products/*.json of a site (read-only) into products; code = the file's `code`, else the file name. */
export async function productsFromContent(/** @type {string} */ dir) {
  const names = (await fs.readdir(dir)).filter((n) => n.endsWith(".json")).sort();
  /** @type {Product[]} */ const out = [];
  for (const n of names) {
    const j = JSON.parse((await fs.readFile(path.join(dir, n), "utf8")).replace(/\u0000/g, ""));
    const slug = n.replace(/\.json$/, "");
    const code = String(j.code || slug).toLowerCase();
    out.push({ code, name: String(j.name || slug), slug, ...(j.category ? { category: String(j.category) } : {}), synonyms: [] });
  }
  return out;
}
