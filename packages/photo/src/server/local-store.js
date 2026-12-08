// @ts-check
// Offline store: the site repo's photos/ folder.
//   photos/slots.json   slot list (committed)
//   photos/state.json   slot assignments + library index (committed: the offline mirror of Cloudinary)
//   photos/library/     image files (git-ignored by default; synced with Cloudinary)
// Same interface as CloudinaryStore, so the admin page and sync work the same way on both.
import { promises as fs } from "node:fs";
import path from "node:path";
import { nowIso, pushHist, sha1Hex } from "./util.js";
import { photoUrl } from "../url.js";

const EXT = /\.(jpe?g|png|webp|gif|avif|heic)$/i;

export class LocalStore {
  /** @param {{dir:string, site:string, cloudName?:string, fetch?:typeof fetch}} o */
  constructor(o) {
    this.kind = /** @type {const} */ ("local");
    this.site = o.site;
    this.dir = o.dir;
    this.cloud = o.cloudName; // when known, remote-only items show their Cloudinary thumbnail
    this.fetch = o.fetch || globalThis.fetch?.bind(globalThis);
    this.libDir = path.join(o.dir, "library");
    this.statePath = path.join(o.dir, "state.json");
    /** @type {any} */ this.state = null;
  }

  async load() {
    if (this.state) return this.state;
    try { this.state = JSON.parse(await fs.readFile(this.statePath, "utf8")); }
    catch { this.state = { version: 1, site: this.site, lastSync: "", slots: {}, library: {} }; }
    this.state.slots ||= {}; this.state.library ||= {};
    return this.state;
  }

  async save() {
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = this.statePath + ".tmp";
    const sorted = { ...this.state, slots: sortKeys(this.state.slots), library: sortKeys(this.state.library) };
    await fs.writeFile(tmp, JSON.stringify(sorted, null, 2) + "\n");
    await fs.rename(tmp, this.statePath);
  }

  fileFor(/** @type {string} */ id, /** @type {string} */ ext) {
    return id.slice(`${this.site}/library/`.length).replace(/\//g, "__") + ext;
  }

  /** @returns {import("../types").LibraryItem} */
  toItem(/** @type {string} */ id, /** @type {any} */ e) {
    const local = !!e.file;
    const remote = this.cloud ? photoUrl(this.cloud, id, { w: 360, ratio: "1:1" }) : "";
    const file = `/api/photos/file/${encodeURIComponent(id)}`;
    return { id, thumb: local ? file : remote, full: local ? file : (this.cloud ? photoUrl(this.cloud, id, { w: 1600 }) : ""), tags: e.tags || [], ctx: e.ctx || {}, updatedAt: e.updatedAt || "", local };
  }

  /** Pick up image files dropped straight into photos/library/ (offline intake). */
  async scanInbox() {
    const st = await this.load();
    let names = [];
    try { names = await fs.readdir(this.libDir); } catch { return 0; }
    const known = new Set(Object.values(st.library).map((/** @type {any} */ e) => e.file).filter(Boolean));
    let added = 0;
    for (const n of names) {
      if (!EXT.test(n) || known.has(n)) continue;
      const base = n.replace(EXT, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "") || "photo";
      const id = `${this.site}/library/${base.replace(/__/g, "/")}`;
      if (st.library[id]) continue;
      const buf = await fs.readFile(path.join(this.libDir, n));
      st.library[id] = { file: n, tags: ["source:local", "status:new"], ctx: { source: "local", sha1: sha1Hex(buf) }, updatedAt: nowIso() };
      added++;
    }
    if (added) await this.save();
    return added;
  }

  async listLibrary(/** @type {any} */ o = {}) {
    const st = await this.load();
    const q = String(o.q || "").toLowerCase();
    let all = Object.entries(st.library)
      .filter(([id, e]) => (!o.tag || (e.tags || []).includes(o.tag)) && (!q || id.toLowerCase().includes(q) || String(e.ctx?.caption || "").toLowerCase().includes(q)))
      .sort((a, b) => String(b[1].updatedAt).localeCompare(String(a[1].updatedAt)));
    const start = Number(o.cursor || 0), limit = o.limit || 60;
    const page = all.slice(start, start + limit).map(([id, e]) => this.toItem(id, e));
    return { items: page, next: start + limit < all.length ? String(start + limit) : undefined };
  }

  async getItem(/** @type {string} */ id) {
    const st = await this.load();
    return st.library[id] ? this.toItem(id, st.library[id]) : null;
  }

  async putItem(/** @type {any} */ o) {
    const st = await this.load();
    let bytes = o.bytes;
    if (!bytes && o.url) {
      const r = await this.fetch(o.url);
      if (!r.ok) throw new Error(`download failed (${r.status}) for ${o.id}`);
      bytes = new Uint8Array(await r.arrayBuffer());
    }
    /** @type {any} */
    const e = { tags: o.tags || [], ctx: { ...(o.ctx || {}) }, updatedAt: o.updatedAt || nowIso(), file: st.library[o.id]?.file || null };
    if (bytes) {
      await fs.mkdir(this.libDir, { recursive: true });
      const ext = (String(o.filename || "").match(EXT)?.[0] || sniffExt(bytes)).toLowerCase();
      e.file = this.fileFor(o.id, ext);
      await fs.writeFile(path.join(this.libDir, e.file), bytes);
      e.ctx.sha1 = sha1Hex(bytes);
    }
    st.library[o.id] = e;
    await this.save();
    return this.toItem(o.id, e);
  }

  /** Index a remote item without downloading it (sync without --download). */
  async putIndexOnly(/** @type {import("../types").LibraryItem} */ it) {
    const st = await this.load();
    st.library[it.id] = { tags: it.tags, ctx: it.ctx, updatedAt: it.updatedAt, file: st.library[it.id]?.file || null };
    await this.save();
  }

  async itemBytes(/** @type {string} */ id) {
    const st = await this.load();
    const e = st.library[id];
    if (!e?.file) throw new Error(`no local file for ${id}`);
    return new Uint8Array(await fs.readFile(path.join(this.libDir, e.file)));
  }

  async filePath(/** @type {string} */ id) {
    const st = await this.load();
    const e = st.library[id];
    return e?.file ? path.join(this.libDir, e.file) : null;
  }

  /** Finished story image, saved to photos/studio/renders/<id>.png. */
  async putRender(/** @type {string} */ publicId, /** @type {Uint8Array} */ bytes) {
    const name = publicId.split("/").pop() || "render";
    const dir = path.join(this.dir, "studio", "renders");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, name + ".png"), bytes);
    return `/api/photos/render/${encodeURIComponent(name)}?v=${Date.now()}`;
  }

  async renderPath(/** @type {string} */ name) {
    if (!/^st-[a-z0-9]+$/.test(name)) return null;
    return path.join(this.dir, "studio", "renders", name + ".png");
  }

  async listSlotStates() { return { ...(await this.load()).slots }; }

  async assign(/** @type {string} */ slotId, /** @type {string} */ sourceId, /** @type {any} */ o) {
    const st = await this.load();
    const prev = st.slots[slotId];
    const s = { sourceId, assignedAt: o.at || nowIso(), assignedBy: o.by || "local", sourceVer: o.sourceVer ?? st.library[sourceId]?.updatedAt, hist: o.hist || pushHist(prev, prev?.hist) };
    st.slots[slotId] = s;
    await this.save();
    return s;
  }

  async setSlotState(/** @type {string} */ slotId, /** @type {any} */ s) {
    const st = await this.load();
    st.slots[slotId] = s;
    await this.save();
  }

  async undo(/** @type {string} */ slotId, /** @type {{by:string}} */ o) {
    const st = await this.load();
    const cur = st.slots[slotId];
    if (!cur?.hist?.length) return null;
    const [back, ...rest] = cur.hist;
    return this.assign(slotId, back.sourceId, { by: o.by, hist: rest });
  }
}

function sortKeys(/** @type {Record<string, any>} */ o) { return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]])); }

function sniffExt(/** @type {Uint8Array} */ b) {
  if (b[0] === 0xff && b[1] === 0xd8) return ".jpg";
  if (b[0] === 0x89 && b[1] === 0x50) return ".png";
  if (b[8] === 0x57 && b[9] === 0x45) return ".webp";
  if (b[0] === 0x47 && b[1] === 0x49) return ".gif";
  return ".jpg";
}
