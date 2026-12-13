// @ts-check
// One request handler (Web Request → Response) for both modes:
//   online  = Netlify Function on the live site, store = CloudinaryStore, docs = Netlify Blobs
//   offline = `site-kit-photo dev` on localhost,  store = LocalStore,      docs = photos/studio/*.json
// Routes: GET /admin/photos (the app) and /api/photos/* (JSON).
// Who is calling:
//   owner     password login (cookie photo_admin), or anyone on localhost in offline mode
//   director / viewer / assistant   personal link (#r=<token>) → cookie photo_review; or "Authorization: Bearer <token>" (Claude's routine)
import { ADMIN_HTML } from "../admin/ui.js";
import { isAllowedSlot, isLibraryId } from "../slots.js";
import { groupDupes } from "./dupes.js";
import { runImport, configuredImporters } from "./importers/index.js";
import { createStudio, can, ROLES } from "./studio.js";
import { memoryDocs } from "./docs.js";
import { slugify } from "./util.js";

const MAX_BODY = 64 * 1024;
const REVIEW_COOKIE = "photo_review";
const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "x-frame-options": "DENY", "referrer-policy": "same-origin",
  "content-security-policy": "default-src 'self'; img-src 'self' https://res.cloudinary.com https://images.pexels.com https://drive.google.com https://lh3.googleusercontent.com data: blob:; connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com https://images.pexels.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
};

/**
 * @param {{
 *   store: any,
 *   slots: import("../types").SlotsFile,
 *   auth: ReturnType<typeof import("./auth.js").makeAuth>,
 *   docs?: import("./docs.js").Docs,
 *   secret?: string,
 *   env?: Record<string,string|undefined>,
 *   mode: "online"|"offline",
 *   ownerName?: string,
 *   afterWrite?: () => Promise<any>,
 *   importLimits?: {maxItems?:number, deadlineMs?:number},
 *   readFile?: (p:string)=>Promise<Uint8Array>,
 *   fetch?: typeof fetch,
 *   resolveUser?: (req: Request) => Promise<any>,
 *   gallery?: { list(o?: any): Promise<any>, filePath(id: string): Promise<string|null> },  // read-only library source (offline `--galleries`)
 * }} ctx
 */
export function createHandler(ctx) {
  const { store, slots, auth, env = {}, mode } = ctx;
  const docs = ctx.docs || memoryDocs();
  const secure = mode === "online";
  /** @type {Map<string, number[]>} */
  const loginTries = new Map();

  const studio = createStudio({
    docs, store, site: slots.site, secret: ctx.secret, env, fetch: ctx.fetch,
    runImport: async (/** @type {any} */ o) => runImport(store, { env, fetch: ctx.fetch, ...(ctx.importLimits || {}), only: o.only, extra: { driveFolders: o.driveFolders } }),
  });

  const json = (/** @type {any} */ body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", ...headers } });

  async function readJson(/** @type {Request} */ req) {
    const t = await req.text();
    if (t.length > MAX_BODY) throw Object.assign(new Error("body too large"), { status: 413 });
    try { return JSON.parse(t || "{}"); } catch { throw Object.assign(new Error("bad json"), { status: 400 }); }
  }

  async function userOf(/** @type {Request} */ req) {
    if (ctx.resolveUser) { const u = await ctx.resolveUser(req); if (u !== undefined) return u; }
    if (mode === "offline" || auth.disabled) return { id: "owner", name: ctx.ownerName || "You", role: "owner" };
    if (auth.verify(req)) return { id: "owner", name: ctx.ownerName || "Owner", role: "owner" };
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") || "")?.[1];
    const cookie = new RegExp(`(?:^|;\\s*)${REVIEW_COOKIE}=([\\w.-]+)`).exec(req.headers.get("cookie") || "")?.[1];
    const tok = bearer || cookie;
    return tok ? studio.personFromToken(tok) : null;
  }

  async function hiddenFolders() {
    try { return new Set((await studio.getSources()).filter((/** @type {any} */ s) => s.active === false && s.folderId).map((/** @type {any} */ s) => s.folderId)); } catch { return new Set(); }
  }

  async function slotsView() {
    const states = await store.listSlotStates();
    const ids = [...new Set(Object.values(states).map((/** @type {any} */ s) => s.sourceId))];
    /** @type {Record<string, any>} */ const items = {};
    await Promise.all(ids.map(async (id) => { try { items[id] = await store.getItem(id); } catch { items[id] = null; } }));
    return slots.slots.map((s) => {
      const st = states[s.id] || null;
      const it = st ? items[st.sourceId] : null;
      return { ...s, state: st, thumb: it?.thumb || "", stale: !!(st && it && st.sourceVer && it.updatedAt && it.updatedAt > st.sourceVer) };
    });
  }

  /** @param {Request} req */
  return async function handle(req) {
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "") || "/";
    const method = req.method.toUpperCase();
    try {
      if (method === "GET" && (p === "/admin/photos" || p === "/admin/studio")) return new Response(ADMIN_HTML, { headers: HTML_HEADERS });
      if (!p.startsWith("/api/photos")) return json({ error: "not found" }, 404);
      const route = p.slice("/api/photos".length) || "/";

      if (method !== "GET" && mode === "online" && req.headers.get("x-photo-admin") !== "1" && !req.headers.get("authorization")) return json({ error: "missing header" }, 403);

      if (route === "/login" && method === "POST") {
        const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "?";
        const now = Date.now();
        const tries = (loginTries.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
        if (tries.length >= 10) return json({ error: "Too many tries. Wait 10 minutes." }, 429);
        const b = await readJson(req);
        if (!auth.ready && !auth.disabled) return json({ error: "Not set up yet: PHOTO_ADMIN_PASSWORD and PHOTO_ADMIN_SECRET (16+ characters) are missing in Netlify." }, 503);
        if (auth.disabled || auth.checkPassword(b.password)) { loginTries.delete(ip); return json({ ok: true }, 200, { "set-cookie": auth.issue() }); }
        loginTries.set(ip, [...tries, now]);
        return json({ error: "Wrong password." }, 401);
      }
      if (route === "/review-login" && method === "POST") {
        const b = await readJson(req);
        const person = await studio.personFromToken(String(b.token || ""));
        if (!person) return json({ error: "This link has expired or was switched off. Ask for a new one." }, 401);
        return json({ ok: true, person }, 200, { "set-cookie": `${REVIEW_COOKIE}=${b.token}; Path=/; Max-Age=${60 * 24 * 3600}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}` });
      }
      if (route === "/logout" && method === "POST") return json({ ok: true }, 200, { "set-cookie": auth.clear() });

      const u = await userOf(req);
      if (!u) return json({ error: "login needed", login: true }, 401);
      const need = (/** @type {string} */ perm) => (can(u, perm) ? null : json({ error: "Not allowed for your role." }, 403));

      if (route === "/me" && method === "GET") {
        const extra = { driveFolders: (await studio.getSources()).filter((/** @type {any} */ s) => s.active !== false && s.folderId).map((/** @type {any} */ s) => s.folderId) };
        return json({ ok: true, user: u, perms: ROLES[/** @type {keyof ROLES} */ (u.role)], site: slots.site, mode, store: store.kind, importers: can(u, "sources") ? configuredImporters(env, extra) : [], directUpload: typeof store.signUpload === "function", stockReady: !!env.PEXELS_API_KEY, liveSite: env.URL || "" });
      }

      // Studio routes first.
      const r = await studio(route, method, req, u, readJson);
      if (r) {
        if (method !== "GET" && ctx.afterWrite) ctx.afterWrite().catch(() => {});
        return json(r.body, r.status);
      }

      if (route === "/slots" && method === "GET") return need("website") || json({ site: slots.site, slots: await slotsView() });
      if (route === "/library" && method === "GET") {
        const d = need("library"); if (d) return d;
        const hide = await hiddenFolders();
        const res = await store.listLibrary({ tag: url.searchParams.get("tag") || undefined, q: url.searchParams.get("q") || undefined, cursor: url.searchParams.get("cursor") || undefined, limit: 48 });
        return json({ items: res.items.filter((/** @type {any} */ i) => !hide.has(i.ctx?.source_folder)), next: res.next });
      }
      if (route === "/dupes" && method === "GET") {
        const d = need("library"); if (d) return d;
        const all = []; let cursor; let pages = 0;
        do { const res = await store.listLibrary({ limit: 500, cursor }); all.push(...res.items); cursor = res.next; } while (cursor && ++pages < 4);
        const byId = Object.fromEntries(all.map((i) => [i.id, i]));
        return json({ groups: groupDupes(all).map((g) => ({ ...g, items: g.ids.map((id) => byId[id]) })) });
      }
      if (route === "/assign" && method === "POST") {
        const d = need("website"); if (d) return d;
        const b = await readJson(req);
        if (!isAllowedSlot(slots, b.slotId)) return json({ error: "unknown slot" }, 400);
        if (!isLibraryId(slots.site, b.sourceId)) return json({ error: "not a library photo" }, 400);
        const it = await store.getItem(b.sourceId);
        if (!it) return json({ error: "photo not found" }, 404);
        const st = await store.assign(b.slotId, b.sourceId, { by: u.name, sourceVer: it.updatedAt });
        if (ctx.afterWrite) ctx.afterWrite().catch(() => {});
        return json({ ok: true, state: st });
      }
      if (route === "/undo" && method === "POST") {
        const d = need("website"); if (d) return d;
        const b = await readJson(req);
        if (!isAllowedSlot(slots, b.slotId)) return json({ error: "unknown slot" }, 400);
        const st = await store.undo(b.slotId, { by: u.name });
        if (!st) return json({ error: "nothing to undo" }, 409);
        if (ctx.afterWrite) ctx.afterWrite().catch(() => {});
        return json({ ok: true, state: st });
      }
      if (route === "/upload-sign" && method === "POST") {
        const d = need("upload"); if (d) return d;
        if (typeof store.signUpload !== "function") return json({ error: "use /upload" }, 400);
        const b = await readJson(req);
        return json(store.signUpload(b.filename));
      }
      if (route === "/upload" && method === "POST") {
        const d = need("upload"); if (d) return d;
        const fd = await req.formData();
        const file = fd.get("file");
        if (!(file instanceof Blob)) return json({ error: "no file" }, 400);
        if (file.size > 40 * 1024 * 1024) return json({ error: "file over 40 MB" }, 413);
        const name = String(/** @type {any} */ (file).name || "photo.jpg");
        const base = name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "photo";
        const id = `${slots.site}/library/upload-${base}-${Date.now().toString(36)}`;
        const it = await store.putItem({ id, bytes: new Uint8Array(await file.arrayBuffer()), filename: name, tags: ["source:upload", "status:new"], ctx: { source: "upload", caption: String(fd.get("caption") || "").slice(0, 200), uploaded_by: u.name } });
        if (ctx.afterWrite) ctx.afterWrite().catch(() => {});
        return json({ ok: true, item: it });
      }
      if (route === "/import" && method === "POST") {
        const d = need("sources"); if (d) return d;
        const b = await readJson(req);
        const extra = { driveFolders: (await studio.getSources()).filter((/** @type {any} */ s) => s.active !== false && s.folderId).map((/** @type {any} */ s) => s.folderId) };
        const rep = await runImport(store, { env, fetch: ctx.fetch, only: b.source || undefined, extra, ...(ctx.importLimits || {}) });
        if (ctx.afterWrite) ctx.afterWrite().catch(() => {});
        return json({ ok: true, report: rep });
      }
      if (route === "/gallery" && method === "GET" && ctx.gallery) {
        const d = need("library"); if (d) return d;
        return json(await ctx.gallery.list({ q: url.searchParams.get("q") || undefined, gallery: url.searchParams.get("gallery") || undefined, product: url.searchParams.get("product") || undefined, untagged: url.searchParams.get("untagged") === "1", cursor: url.searchParams.get("cursor") || undefined }));
      }
      if (route.startsWith("/gallery/file/") && method === "GET" && ctx.gallery && ctx.readFile) {
        const d = need("library"); if (d) return d;
        const fp = await ctx.gallery.filePath(decodeURIComponent(route.slice("/gallery/file/".length)));
        if (!fp) return json({ error: "no file" }, 404);
        return fileResponse(await ctx.readFile(fp), fp);
      }
      if (route === "/gallery/pick" && method === "POST" && ctx.gallery && ctx.readFile) {
        // D-T19-4 (4): a gallery photo is copied into the library only when it is picked. The gallery itself is never written.
        const d = need("upload"); if (d) return d;
        const b = await readJson(req);
        const fp = await ctx.gallery.filePath(String(b.id || ""));
        if (!fp) return json({ error: "no such gallery photo" }, 404);
        const bytes = await ctx.readFile(fp);
        const base = slugify(fp.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") || "photo", 40);
        const id = `${slots.site}/library/gallery-${base}-${String(b.id).slice(0, 8)}`;
        const it = await store.putItem({ id, bytes, filename: fp, tags: ["source:gallery", "status:new"], ctx: { source: "gallery", gallery_sha1: String(b.id) } });
        if (ctx.afterWrite) ctx.afterWrite().catch(() => {});
        return json({ ok: true, item: it });
      }
      if (route.startsWith("/file/") && method === "GET" && typeof store.filePath === "function" && ctx.readFile) {
        const id = decodeURIComponent(route.slice("/file/".length));
        if (!isLibraryId(slots.site, id)) return json({ error: "bad id" }, 400);
        const fp = await store.filePath(id);
        if (!fp) return json({ error: "no file" }, 404);
        return fileResponse(await ctx.readFile(fp), fp);
      }
      if (route.startsWith("/render/") && method === "GET" && typeof store.renderPath === "function" && ctx.readFile) {
        const fp = await store.renderPath(decodeURIComponent(route.slice("/render/".length)));
        if (!fp) return json({ error: "bad id" }, 400);
        try { return fileResponse(await ctx.readFile(fp), fp); } catch { return json({ error: "no render" }, 404); }
      }
      return json({ error: "not found" }, 404);
    } catch (e) {
      const err = /** @type {any} */ (e);
      return json({ error: err.message || "error" }, err.status || 500);
    }
  };
}

function fileResponse(/** @type {Uint8Array} */ bytes, /** @type {string} */ fp) {
  const ext = fp.split(".").pop()?.toLowerCase();
  const type = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif" }[ext || ""] || "application/octet-stream";
  return new Response(bytes, { headers: { "content-type": type, "cache-control": "private, max-age=300" } });
}
