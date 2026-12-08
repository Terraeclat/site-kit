// @ts-check
// Online store: Cloudinary is the source of truth for the live sites.
// Library photos: <site>/library/*   (never modified by an assign)
// Slot photos:    <site>/slots/*     (a copy of a library photo; overwritten + CDN-invalidated on assign)
// Slot state (source, who, when, history) is kept in the slot asset's context: no database.
import { photoUrl, originalUrl } from "../url.js";
import { signParams, contextString, encodeHist, decodeHist, nowIso, pushHist } from "./util.js";

/** @implements {import("../types").Store} */
export class CloudinaryStore {
  /**
   * @param {{cloudName:string, apiKey:string, apiSecret:string, site:string, fetch?:typeof fetch}} o
   */
  constructor(o) {
    this.kind = /** @type {const} */ ("cloudinary");
    this.site = o.site;
    this.cloud = o.cloudName;
    this.key = o.apiKey;
    this.secret = o.apiSecret;
    this.fetch = o.fetch || globalThis.fetch.bind(globalThis);
    this.api = `https://api.cloudinary.com/v1_1/${o.cloudName}`;
  }

  get auth() { return "Basic " + Buffer.from(`${this.key}:${this.secret}`).toString("base64"); }

  async #json(/** @type {Response} */ r, /** @type {string} */ what) {
    const t = await r.text();
    let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
    if (!r.ok) throw new Error(`Cloudinary ${what} failed (${r.status}): ${j?.error?.message || t.slice(0, 200)}`);
    return j;
  }

  /** Signed Upload API call (upload / explicit). */
  async #signed(/** @type {string} */ path, /** @type {Record<string, any>} */ params, /** @type {Blob|string|undefined} */ file) {
    const p = { ...params, timestamp: Math.floor(Date.now() / 1000) };
    const fd = new FormData();
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== "") fd.append(k, String(v));
    fd.append("api_key", this.key);
    fd.append("signature", signParams(p, this.secret));
    if (file !== undefined) fd.append("file", file);
    return this.#json(await this.fetch(`${this.api}/image/${path}`, { method: "POST", body: fd }), path);
  }

  async #search(/** @type {string} */ expression, /** @type {{limit?:number,cursor?:string}} */ o = {}) {
    const body = { expression, with_field: ["context", "tags"], max_results: Math.min(o.limit || 60, 500), sort_by: [{ created_at: "desc" }], next_cursor: o.cursor };
    const r = await this.fetch(`${this.api}/resources/search`, { method: "POST", headers: { Authorization: this.auth, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return this.#json(r, "search");
  }

  /** @param {any} r @returns {import("../types").LibraryItem} */
  toItem(r) {
    const ctx = (r.context && (r.context.custom || r.context)) || {};
    return {
      id: r.public_id,
      thumb: photoUrl(this.cloud, r.public_id, { w: 360, ratio: "1:1" }),
      full: photoUrl(this.cloud, r.public_id, { w: 1600 }),
      tags: r.tags || [],
      ctx,
      updatedAt: ctx.updated_at || r.uploaded_at || r.created_at || "",
    };
  }

  async listLibrary(o = {}) {
    const q = String(o.q || "").replace(/["\\]/g, "").trim();
    let expr = `public_id:${this.site}/library/*`;
    if (o.tag) expr += ` AND tags="${String(o.tag).replace(/["\\]/g, "")}"`;
    if (q) expr += ` AND (public_id:*${q}* OR context.caption:*${q}*)`;
    const j = await this.#search(expr, o);
    return { items: (j.resources || []).map((/** @type {any} */ r) => this.toItem(r)), next: j.next_cursor || undefined };
  }

  async getItem(/** @type {string} */ id) {
    const r = await this.fetch(`${this.api}/resources/image/upload/${id.split("/").map(encodeURIComponent).join("/")}`, { headers: { Authorization: this.auth } });
    if (r.status === 404) return null;
    return this.toItem(await this.#json(r, "get"));
  }

  async putItem(/** @type {any} */ o) {
    const updatedAt = o.updatedAt || nowIso();
    const ctx = { ...(o.ctx || {}), updated_at: updatedAt };
    const file = o.bytes ? new Blob([o.bytes]) : o.url;
    if (!file) throw new Error("putItem needs bytes or url");
    const j = await this.#signed("upload", {
      public_id: o.id, overwrite: "true", invalidate: "true", phash: "true",
      tags: (o.tags || []).join(","), context: contextString(ctx),
    }, file);
    if (j.phash && !ctx.phash) {
      ctx.phash = j.phash;
      await this.#signed("explicit", { public_id: o.id, type: "upload", context: contextString(ctx) });
    }
    return this.toItem({ ...j, context: { custom: ctx } });
  }

  async itemBytes(/** @type {string} */ id) {
    const r = await this.fetch(originalUrl(this.cloud, id));
    if (!r.ok) throw new Error(`download ${id} failed (${r.status})`);
    return new Uint8Array(await r.arrayBuffer());
  }

  /** @returns {Promise<Record<string, import("../types").SlotState>>} */
  async listSlotStates() {
    /** @type {Record<string, any>} */
    const out = {};
    let cursor;
    do {
      const j = await this.#search(`public_id:${this.site}/slots/*`, { limit: 500, cursor });
      for (const r of j.resources || []) {
        const c = (r.context && (r.context.custom || r.context)) || {};
        if (!c.source_id) continue;
        out[r.public_id] = { sourceId: c.source_id, assignedAt: c.assigned_at || "", assignedBy: c.assigned_by || "", sourceVer: c.source_ver || undefined, hist: decodeHist(c.hist) };
      }
      cursor = j.next_cursor;
    } while (cursor);
    return out;
  }

  async #slotState(/** @type {string} */ slotId) {
    const r = await this.fetch(`${this.api}/resources/image/upload/${slotId.split("/").map(encodeURIComponent).join("/")}`, { headers: { Authorization: this.auth } });
    if (r.status === 404) return null;
    const j = await this.#json(r, "get slot");
    const c = (j.context && (j.context.custom || j.context)) || {};
    return c.source_id ? { sourceId: c.source_id, assignedAt: c.assigned_at || "", assignedBy: c.assigned_by || "", sourceVer: c.source_ver, hist: decodeHist(c.hist) } : null;
  }

  /** Copy the library original onto the slot ID (explicit copy, overwrite, invalidate). */
  async assign(/** @type {string} */ slotId, /** @type {string} */ sourceId, /** @type {any} */ o) {
    const prev = o.hist ? null : await this.#slotState(slotId);
    const hist = o.hist || pushHist(prev, prev?.hist);
    const state = { sourceId, assignedAt: o.at || nowIso(), assignedBy: o.by || "admin", sourceVer: o.sourceVer, hist };
    await this.#signed("upload", {
      public_id: slotId, overwrite: "true", invalidate: "true",
      tags: "slot", context: contextString({ source_id: sourceId, assigned_at: state.assignedAt, assigned_by: state.assignedBy, source_ver: state.sourceVer, hist: encodeHist(hist) }),
    }, originalUrl(this.cloud, sourceId));
    return state;
  }

  async undo(/** @type {string} */ slotId, /** @type {{by:string}} */ o) {
    const cur = await this.#slotState(slotId);
    if (!cur || !cur.hist.length) return null;
    const [back, ...rest] = cur.hist;
    return this.assign(slotId, back.sourceId, { by: o.by, hist: rest });
  }

  /** Finished story image (PNG from the browser renderer). Returns a cache-busted URL. */
  async putRender(/** @type {string} */ publicId, /** @type {Uint8Array} */ bytes) {
    const j = await this.#signed("upload", { public_id: publicId, overwrite: "true", invalidate: "true", tags: "story-render" }, new Blob([bytes], { type: "image/png" }));
    return `${originalUrl(this.cloud, publicId)}?v=${j.version || Date.now()}`;
  }

  /** Browser uploads go straight to Cloudinary (no function size limit): we only sign. */
  signUpload(/** @type {string} */ filename) {
    const base = String(filename || "photo").replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "photo";
    const id = `${this.site}/library/upload-${base}-${Date.now().toString(36)}`;
    const params = { public_id: id, tags: "source:upload,status:new", context: contextString({ source: "upload", updated_at: nowIso() }), phash: "true", timestamp: Math.floor(Date.now() / 1000) };
    return { url: `${this.api}/image/upload`, fields: { ...params, api_key: this.key, signature: signParams(params, this.secret) }, id };
  }
}
