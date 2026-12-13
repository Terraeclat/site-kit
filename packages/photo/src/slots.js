// @ts-check
// Checks for slots.json. Used by sites (build time), the admin API (assign/undo only accept listed
// slot IDs) and the CLI (`site-kit-photo check`).
import { parseRatio } from "./url.js";

// <site>/slots/<name>, or <site>/<v2>/slots/<name> when two versions of a site need different photos in one slot (T19 D-T19-3).
const ID_RE = /^[a-z0-9-]+\/(?:v\d+\/)?slots\/[a-z0-9][a-z0-9/_-]*$/;
export const SITE_RE = /^[a-z0-9-]+$/;

/** @param {unknown} data @returns {{index:number,id?:string,problem:string}[]} */
export function checkSlots(data) {
  /** @type {{index:number,id?:string,problem:string}[]} */
  const out = [];
  const f = /** @type {any} */ (data);
  if (!f || typeof f !== "object") return [{ index: -1, problem: "not an object" }];
  if (typeof f.site !== "string" || !SITE_RE.test(f.site)) out.push({ index: -1, problem: "site must be a lower-case slug" });
  if (!Array.isArray(f.slots)) return [...out, { index: -1, problem: "slots must be an array" }];
  const seen = new Set();
  f.slots.forEach((/** @type {any} */ s, /** @type {number} */ i) => {
    const id = s?.id;
    if (typeof id !== "string" || !ID_RE.test(id)) out.push({ index: i, id, problem: "id must look like <site>/slots/<name>" });
    else {
      if (f.site && !(id.startsWith(`${f.site}/slots/`) || new RegExp(`^${f.site}/v\\d+/slots/`).test(id))) out.push({ index: i, id, problem: `id must start with "${f.site}/slots/"` });
      if (seen.has(id)) out.push({ index: i, id, problem: "duplicate id" });
      seen.add(id);
    }
    if (!s?.label) out.push({ index: i, id, problem: "label missing" });
    if (typeof s?.page !== "string" || !s.page.startsWith("/")) out.push({ index: i, id, problem: "page must start with /" });
    try { parseRatio(s?.ratio); } catch { out.push({ index: i, id, problem: "ratio must look like 4:3" }); }
  });
  return out;
}

/** @param {unknown} data @returns {import("./types").SlotsFile} */
export function loadSlots(data) {
  const p = checkSlots(data);
  if (p.length) throw new Error("slots.json: " + p.map((x) => `[${x.index}${x.id ? " " + x.id : ""}] ${x.problem}`).join("; "));
  return /** @type {any} */ (data);
}

/** @param {import("./types").SlotsFile} file @param {string} id */
export function getSlot(file, id) {
  const s = file.slots.find((x) => x.id === id);
  if (!s) throw new Error(`unknown slot "${id}" for site "${file.site}"`);
  return s;
}

/** True only for an ID listed in this site's slots.json: the admin refuses anything else. */
export function isAllowedSlot(/** @type {import("./types").SlotsFile} */ file, /** @type {unknown} */ id) {
  return typeof id === "string" && file.slots.some((x) => x.id === id);
}

/** @param {import("./types").SlotsFile} file @param {string} page */
export function slotsForPage(file, page) {
  return file.slots.filter((x) => x.page === page);
}

/** Library IDs live under <site>/library/. */
export function isLibraryId(/** @type {string} */ site, /** @type {unknown} */ id) {
  return typeof id === "string" && id.startsWith(`${site}/library/`) && /^[a-z0-9/_.-]+$/i.test(id) && !id.includes("..");
}
