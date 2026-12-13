// @ts-check
// Tags record (MW V1 s.4) with a validator and a merge (V1 s.5.2 step 3).
// Rules: product = a taxonomy code or "unknown" (never a guessed name); a person's edit always wins over
// Claude's and the API's, which win over the catalogue; rejects are returned (and written by the CLI), never dropped.
import { resolveProduct } from "./taxonomy.js";

export const TAGGERS = ["catalogue", "claude-chat", "api", "person"];
const RANK = { catalogue: 0, "claude-chat": 1, api: 1, person: 2 };
/** Fields a tagging pass can fill (everything except identity and bookkeeping). */
export const TAG_FIELDS = ["product", "setting", "people", "shot", "quality", "textInImage", "stock", "notes", "extra"];
/** Fields that must be filled before an asset leaves the tag queue. `people.kind` must not stay "unknown". */
export const REQUIRED_FIELDS = ["product", "setting", "people", "shot", "quality", "stock"];

const isBool = (/** @type {unknown} */ v) => typeof v === "boolean";

/** Validate one tagging line {assetId, taggedBy, ...fields}. Unknown keys are errors (typos must not pass silently). */
export function validateTagLine(/** @type {any} */ line, /** @type {import("./taxonomy.js").Taxonomy} */ tax, /** @type {{known?: (id:string)=>boolean}} */ o = {}) {
  /** @type {string[]} */ const errors = [];
  if (!line || typeof line !== "object" || Array.isArray(line)) return { ok: false, errors: ["line is not an object"], tags: null };
  const allowed = new Set(["assetId", "taggedBy", "taggedAt", ...TAG_FIELDS]);
  for (const k of Object.keys(line)) if (!allowed.has(k)) errors.push(`unknown field "${k}"`);
  if (typeof line.assetId !== "string" || !/^[0-9a-f]{40}$/.test(line.assetId)) errors.push("assetId must be a sha1 (40 hex)");
  else if (o.known && !o.known(line.assetId)) errors.push("assetId is not in the index");
  const by = line.taggedBy || "claude-chat";
  if (!TAGGERS.includes(by)) errors.push(`taggedBy must be one of ${TAGGERS.join(", ")}`);
  /** @type {any} */ const t = {};
  if (line.product !== undefined) {
    const list = Array.isArray(line.product) ? line.product : [line.product];
    const codes = new Set(tax.products.map((p) => p.code));
    const out = [];
    for (const c of list) {
      if (c === "unknown") { out.push("unknown"); continue; }
      if (typeof c === "string" && codes.has(c)) out.push(c);
      else errors.push(`product "${c}" is not a code in the taxonomy` + (typeof c === "string" && resolveProduct(tax, c) ? ` (did you mean ${resolveProduct(tax, c)}?)` : ""));
    }
    if (!out.length) errors.push("product is empty (use a code or \"unknown\")");
    t.product = [...new Set(out)];
    if (t.product.includes("unknown") && t.product.length > 1) errors.push('"unknown" cannot be combined with codes');
  }
  if (line.setting !== undefined) {
    if (typeof line.setting === "string" && tax.settings.includes(line.setting)) t.setting = line.setting; else errors.push(`setting "${line.setting}" is not in the taxonomy`);
  }
  if (line.shot !== undefined) {
    if (typeof line.shot === "string" && (tax.shots.includes(line.shot) || line.shot === "none")) t.shot = line.shot; else errors.push(`shot "${line.shot}" is not in the taxonomy`);
  }
  if (line.people !== undefined) {
    const p = typeof line.people === "string" ? { kind: line.people } : line.people;
    const kinds = by === "catalogue" ? ["none", "staff", "customer", "unknown"] : ["none", "staff", "customer"];
    if (!p || typeof p !== "object" || !kinds.includes(p.kind)) errors.push('people.kind must be none, staff or customer ("unknown" is only for the catalogue import)');
    else {
      const consent = p.kind === "none" ? "yes" : (p.consent ?? "unknown");
      if (!["yes", "no", "unknown"].includes(consent)) errors.push("people.consent must be yes, no or unknown");
      else t.people = { kind: p.kind, consent };
    }
  }
  if (line.quality !== undefined) { if ([1, 2, 3].includes(line.quality)) t.quality = line.quality; else errors.push("quality must be 1, 2 or 3"); }
  for (const k of ["textInImage", "stock"]) if (line[k] !== undefined) { if (isBool(line[k])) t[k] = line[k]; else errors.push(`${k} must be true or false`); }
  if (line.notes !== undefined) { if (typeof line.notes === "string" && line.notes.length <= 500) t.notes = line.notes; else errors.push("notes must be text up to 500 characters"); }
  if (line.extra !== undefined) { if (line.extra && typeof line.extra === "object" && !Array.isArray(line.extra)) t.extra = line.extra; else errors.push("extra must be an object"); }
  if (!Object.keys(t).length && !errors.length) errors.push("no tag fields in the line");
  return { ok: errors.length === 0, errors, tags: errors.length ? null : { assetId: line.assetId, taggedBy: by, taggedAt: line.taggedAt, fields: t } };
}

/** Which of the required fields are still open for a record (missing, or people.kind "unknown"). */
export function missingFields(/** @type {any} */ rec) {
  if (!rec) return [...REQUIRED_FIELDS];
  return REQUIRED_FIELDS.filter((f) => {
    const v = rec[f];
    if (f === "people") return !v || v.kind === "unknown";
    if (f === "product") return !Array.isArray(v) || !v.length;
    return v === undefined || v === null || v === "";
  });
}

/**
 * Merge validated lines into the record map. Field level: the higher source rank wins, equal rank = later line wins.
 * A person's field is never replaced by claude/api/catalogue; that attempt is listed in `skipped`.
 * @param {Record<string, any>} existing assetId -> record
 * @param {any[]} lines raw lines
 * @param {{taxonomy: import("./taxonomy.js").Taxonomy, known?: (id:string)=>boolean, now?: string}} o
 */
export function mergeTags(existing, lines, o) {
  const now = o.now || new Date().toISOString();
  /** @type {Record<string, any>} */ const out = structuredClone(existing || {});
  /** @type {{n:number, assetId?:string, errors:string[], line:any}[]} */ const rejects = [];
  /** @type {{n:number, assetId:string, field:string, reason:string}[]} */ const skipped = [];
  let accepted = 0;
  lines.forEach((line, i) => {
    const v = validateTagLine(line, o.taxonomy, { known: o.known });
    if (!v.ok || !v.tags) { rejects.push({ n: i + 1, assetId: line?.assetId, errors: v.errors, line }); return; }
    const { assetId, taggedBy, fields } = v.tags;
    const rank = RANK[/** @type {keyof typeof RANK} */ (taggedBy)];
    const rec = out[assetId] || (out[assetId] = { assetId, src: {}, version: 0 });
    rec.src ||= {};
    let changed = false;
    for (const [f, val] of Object.entries(fields)) {
      const cur = rec.src[f] ? RANK[/** @type {keyof typeof RANK} */ (rec.src[f])] : -1;
      if (cur > rank) { skipped.push({ n: i + 1, assetId, field: f, reason: `kept ${rec.src[f]} value` }); continue; }
      if (JSON.stringify(rec[f]) === JSON.stringify(val) && rec.src[f] === taggedBy) continue;
      rec[f] = val; rec.src[f] = taggedBy; changed = true;
    }
    if (changed) { rec.taggedBy = Object.values(rec.src).includes("person") ? "person" : taggedBy; rec.taggedAt = v.tags.taggedAt || now; rec.version = (rec.version || 0) + 1; }
    accepted++;
  });
  return { tags: out, accepted, rejects, skipped };
}

/** Social use: nothing with people but no consent = yes (V1 s.12). Untagged people state also blocks. */
export function canUseForSocial(/** @type {any} */ rec) {
  const p = rec?.people;
  if (!p) return false;
  if (p.kind === "none") return true;
  return p.kind !== "unknown" && p.consent === "yes";
}

/** Parse a .jsonl text: returns {lines, bad:[{n,error}]}. Blank lines are skipped, NUL bytes stripped (Drive-synced files). */
export function parseJsonl(/** @type {string} */ text) {
  /** @type {any[]} */ const lines = []; /** @type {{n:number,error:string}[]} */ const bad = [];
  text.replace(/\u0000/g, "").split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    try { lines.push(JSON.parse(l)); } catch (e) { bad.push({ n: i + 1, error: /** @type {Error} */ (e).message }); }
  });
  return { lines, bad };
}
