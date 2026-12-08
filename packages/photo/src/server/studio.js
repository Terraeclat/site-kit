// @ts-check
// Studio: stories and posts built from library photos, reviewed by named people, with photo requests,
// online-managed sources and a queue of jobs for Claude. Mounted by handler.js under /api/photos/.
import { hmac, safeEqual, nowIso } from "./util.js";
import { isLibraryId } from "../slots.js";
import { TEMPLATES, DEFAULT_BRAND } from "../studio/templates-meta.js";

export const ROLES = {
  owner: ["view", "comment", "edit", "decide", "post", "library", "upload", "requests", "stock", "ask", "sources", "people", "website", "create", "jobs"],
  director: ["view", "comment", "edit", "decide", "library", "upload", "requests", "stock", "ask", "create"],
  viewer: ["view", "comment", "library"],
  assistant: ["view", "comment", "edit", "library", "requests", "stock", "create", "jobs"],
};
export const can = (/** @type {{role:string}|null} */ u, /** @type {string} */ perm) => !!u && (ROLES[/** @type {keyof ROLES} */ (u.role)] || []).includes(perm);

export const STATUSES = ["draft", "review", "approved", "scheduled", "posted", "needs_photo", "archived"];
const rid = (/** @type {string} */ p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---------- people tokens: <id>.<exp>.<hmac> ----------
export function issueToken(/** @type {string} */ secret, /** @type {string} */ id, /** @type {number} */ exp) {
  return `${id}.${exp}.${hmac(secret, `review:${id}:${exp}`)}`;
}
export function readToken(/** @type {string} */ secret, /** @type {string} */ token, now = Date.now()) {
  const m = /^([a-z0-9-]+)\.(\d+)\.([\w-]+)$/i.exec(String(token || ""));
  if (!m) return null;
  if (Number(m[2]) * 1000 < now) return null;
  return safeEqual(m[3], hmac(secret, `review:${m[1]}:${m[2]}`)) ? { id: m[1], exp: Number(m[2]) } : null;
}

/** Parse a Google Drive folder link (or a bare id). */
export function driveFolderId(/** @type {string} */ link) {
  const s = String(link || "").trim();
  const m = /\/folders\/([\w-]{10,})/.exec(s) || /[?&]id=([\w-]{10,})/.exec(s) || /^([\w-]{20,})$/.exec(s);
  return m ? m[1] : null;
}

/**
 * @param {{
 *   docs: import("./docs.js").Docs,
 *   store: any,
 *   site: string,
 *   secret?: string,
 *   env?: Record<string,string|undefined>,
 *   fetch?: typeof fetch,
 *   runImport?: Function,
 * }} c
 */
export function createStudio(c) {
  const { docs, store, site } = c;
  const f = c.fetch || globalThis.fetch?.bind(globalThis);

  async function listDocs(/** @type {string} */ prefix) {
    const keys = await docs.list(prefix);
    return (await Promise.all(keys.map((k) => docs.get(k)))).filter(Boolean);
  }
  const getStory = (/** @type {string} */ id) => docs.get(`stories/${id}`);
  async function saveStory(/** @type {any} */ s) { s.updatedAt = nowIso(); await docs.put(`stories/${s.id}`, s); return s; }
  const log = (/** @type {any} */ s, /** @type {any} */ u, /** @type {string} */ action, /** @type {string} */ note = "") => { (s.log ||= []).unshift({ at: nowIso(), by: u.name, action, ...(note ? { note } : {}) }); s.log = s.log.slice(0, 60); };

  async function getSources() { return (await docs.get("config/sources"))?.list || []; }
  async function putSources(/** @type {any[]} */ list) { await docs.put("config/sources", { list, updatedAt: nowIso() }); }

  /** Who is calling: from a people token. Owner/offline users are resolved by handler.js. */
  async function personFromToken(/** @type {string} */ token) {
    if (!c.secret) return null;
    const t = readToken(c.secret, token);
    if (!t) return null;
    const p = await docs.get(`people/${t.id}`);
    if (!p || p.revoked) return null;
    return { id: p.id, name: p.name, role: p.role };
  }

  async function withItems(/** @type {any[]} */ stories) {
    const ids = [...new Set(stories.map((s) => s.photo).filter(Boolean))];
    /** @type {Record<string, any>} */ const items = {};
    await Promise.all(ids.map(async (id) => { try { items[id] = await store.getItem(id); } catch { items[id] = null; } }));
    return stories.map((s) => ({ ...s, photoItem: s.photo ? items[s.photo] || null : null }));
  }

  const isStockItem = (/** @type {any} */ it) => !!it && ((it.tags || []).some((/** @type {string} */ t) => t === "source:stock" || t === "source:ai") || it.ctx?.stock === "1");

  // ---------- story actions ----------
  /** @returns {Promise<{status:number, body:any}>} */
  async function act(/** @type {any} */ u, /** @type {any} */ s, /** @type {string} */ action, /** @type {any} */ b) {
    const st = s.status;
    const need = (/** @type {string} */ p) => { if (!can(u, p)) throw Object.assign(new Error("not allowed for your role"), { status: 403 }); };
    switch (action) {
      case "submit": need("edit"); if (!["draft", "needs_photo"].includes(st)) break; s.status = "review"; log(s, u, "sent for review"); break;
      case "approve": {
        need("decide");
        if (!["draft", "review"].includes(st)) break;
        if (!s.photo) return { status: 409, body: { error: "Pick a photo first, or request one." } };
        const it = await store.getItem(s.photo);
        if (!it) return { status: 409, body: { error: "The photo is no longer in the library. Pick another." } };
        if (isStockItem(it) && s.photoRole !== "mood") return { status: 409, body: { error: "This is a stock photo. Stock can only set the mood, never stand in for the product. Request a real photo, or mark the photo as 'mood'." } };
        s.status = "approved"; s.approvedBy = u.name; s.approvedAt = nowIso(); log(s, u, "approved"); break;
      }
      case "schedule": {
        need("decide");
        if (!["approved", "scheduled"].includes(st)) return { status: 409, body: { error: "Approve the story first." } };
        const when = new Date(b.when || "");
        if (isNaN(when.getTime())) return { status: 400, body: { error: "Pick a date and time." } };
        s.status = "scheduled"; s.scheduledFor = when.toISOString(); log(s, u, "scheduled", s.scheduledFor); break;
      }
      case "posted": need("post"); if (!["approved", "scheduled"].includes(st)) break; s.status = "posted"; s.postedAt = nowIso(); log(s, u, "marked posted"); break;
      case "unapprove": need("decide"); if (!["approved", "scheduled"].includes(st)) break; s.status = "review"; s.scheduledFor = null; log(s, u, "back to review", b.note || ""); break;
      case "needs_photo": {
        need("decide");
        const text = String(b.text || "").trim().slice(0, 400);
        if (!text) return { status: 400, body: { error: "Say what photo is needed." } };
        const r = { id: rid("rq"), text, ratio: b.ratio || "4:5", storyIds: [s.id], status: "open", createdBy: u.name, createdAt: nowIso(), refPhoto: s.photo || null };
        await docs.put(`requests/${r.id}`, r);
        s.status = "needs_photo"; s.requestId = r.id; s.scheduledFor = null; log(s, u, "photo requested", text);
        break;
      }
      case "reject": need("decide"); s.status = "archived"; s.scheduledFor = null; log(s, u, "archived", b.note || ""); break;
      case "restore": need("edit"); if (st !== "archived") break; s.status = "draft"; log(s, u, "restored"); break;
      default: return { status: 400, body: { error: "unknown action" } };
    }
    await saveStory(s);
    return { status: 200, body: { ok: true, story: (await withItems([s]))[0] } };
  }

  /** Route handler. Returns null when the route is not a Studio route. */
  const studio = async function studio(/** @type {string} */ route, /** @type {string} */ method, /** @type {Request} */ req, /** @type {any} */ u, /** @type {(r:Request)=>Promise<any>} */ readJson) {
    const deny = () => ({ status: 403, body: { error: "not allowed for your role" } });
    let m;

    // ----- stories -----
    if (route === "/stories" && method === "GET") {
      if (!can(u, "view")) return deny();
      const all = await listDocs("stories/");
      all.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      return { status: 200, body: { stories: await withItems(all), templates: TEMPLATES } };
    }
    if (route === "/stories" && method === "POST") {
      if (!can(u, "create")) return deny();
      const b = await readJson(req);
      const s = {
        id: rid("st"), kind: b.kind === "post" ? "post" : "story", title: String(b.title || b.fields?.headline || "New story").slice(0, 120),
        status: "draft", template: TEMPLATES.some((t) => t.id === b.template) ? b.template : "A",
        fields: cleanFields(b.fields), photo: isLibraryId(site, b.photo) ? b.photo : null, photoRole: b.photoRole === "mood" ? "mood" : "product",
        source: b.source ? String(b.source).slice(0, 300) : "", comments: [], log: [], createdBy: u.name, createdAt: nowIso(), scheduledFor: null,
      };
      log(s, u, "created", b.source || "");
      await saveStory(s);
      return { status: 200, body: { ok: true, story: (await withItems([s]))[0] } };
    }
    if ((m = /^\/stories\/(st-[a-z0-9]+)$/.exec(route))) {
      const s = await getStory(m[1]);
      if (!s) return { status: 404, body: { error: "story not found" } };
      if (method === "GET") return can(u, "view") ? { status: 200, body: { story: (await withItems([s]))[0] } } : deny();
      if (method === "POST") {
        if (!can(u, "edit")) return deny();
        if (u.role === "assistant" && !["draft", "review", "needs_photo"].includes(s.status)) return { status: 409, body: { error: "Claude only edits drafts and stories in review." } };
        const b = await readJson(req);
        const changed = [];
        if (b.fields) { s.fields = cleanFields({ ...s.fields, ...b.fields }); changed.push("text"); }
        if (b.template && TEMPLATES.some((t) => t.id === b.template)) { s.template = b.template; changed.push("layout"); }
        if (b.title) s.title = String(b.title).slice(0, 120);
        if (b.photoRole) s.photoRole = b.photoRole === "mood" ? "mood" : "product";
        if (b.photo !== undefined) {
          if (b.photo !== null && !isLibraryId(site, b.photo)) return { status: 400, body: { error: "not a library photo" } };
          if (b.photo && !(await store.getItem(b.photo))) return { status: 404, body: { error: "photo not found" } };
          s.prevPhotos = [s.photo, ...(s.prevPhotos || [])].filter(Boolean).slice(0, 10);
          s.photo = b.photo; changed.push("photo");
        }
        if (changed.length) {
          log(s, u, `changed ${changed.join(", ")}`);
          if (["approved", "scheduled"].includes(s.status)) { s.status = "review"; s.scheduledFor = null; log(s, u, "back to review (changed after approval)"); }
          if (s.render) s.render.stale = true;
        }
        await saveStory(s);
        return { status: 200, body: { ok: true, story: (await withItems([s]))[0] } };
      }
    }
    if ((m = /^\/stories\/(st-[a-z0-9]+)\/(action|comment|render|undo-photo)$/.exec(route)) && method === "POST") {
      const s = await getStory(m[1]);
      if (!s) return { status: 404, body: { error: "story not found" } };
      if (m[2] === "action") { const b = await readJson(req); return act(u, s, String(b.action), b); }
      if (m[2] === "comment") {
        if (!can(u, "comment")) return deny();
        const b = await readJson(req);
        const text = String(b.text || "").trim().slice(0, 1000);
        if (!text) return { status: 400, body: { error: "empty comment" } };
        (s.comments ||= []).push({ id: rid("c"), by: u.name, role: u.role, at: nowIso(), text });
        await saveStory(s);
        return { status: 200, body: { ok: true, story: (await withItems([s]))[0] } };
      }
      if (m[2] === "undo-photo") {
        if (!can(u, "edit")) return deny();
        const prev = (s.prevPhotos || [])[0];
        if (!prev) return { status: 409, body: { error: "nothing to undo" } };
        s.prevPhotos = s.prevPhotos.slice(1); s.photo = prev; log(s, u, "photo undone");
        if (["approved", "scheduled"].includes(s.status)) { s.status = "review"; s.scheduledFor = null; }
        await saveStory(s);
        return { status: 200, body: { ok: true, story: (await withItems([s]))[0] } };
      }
      if (m[2] === "render") {
        if (!can(u, "edit") && !can(u, "decide")) return deny();
        const fd = await req.formData();
        const file = fd.get("file");
        if (!(file instanceof Blob)) return { status: 400, body: { error: "no file" } };
        if (file.size > 8 * 1024 * 1024) return { status: 413, body: { error: "render over 8 MB" } };
        const url = await store.putRender(`${site}/stories/${s.id}`, new Uint8Array(await file.arrayBuffer()));
        s.render = { url, at: nowIso(), by: u.name, stale: false, photo: s.photo, template: s.template };
        await saveStory(s);
        return { status: 200, body: { ok: true, story: (await withItems([s]))[0] } };
      }
    }

    // ----- photo requests (the shot list) -----
    if (route === "/requests" && method === "GET") {
      if (!can(u, "view")) return deny();
      const all = await listDocs("requests/");
      all.sort((a, b) => (a.status === b.status ? String(b.createdAt).localeCompare(String(a.createdAt)) : a.status === "open" ? -1 : 1));
      return { status: 200, body: { requests: all } };
    }
    if (route === "/requests" && method === "POST") {
      if (!can(u, "requests")) return deny();
      const b = await readJson(req);
      const text = String(b.text || "").trim().slice(0, 400);
      if (!text) return { status: 400, body: { error: "Say what photo is needed." } };
      const r = { id: rid("rq"), text, ratio: b.ratio || "4:5", storyIds: [], status: "open", createdBy: u.name, createdAt: nowIso() };
      await docs.put(`requests/${r.id}`, r);
      return { status: 200, body: { ok: true, request: r } };
    }
    if ((m = /^\/requests\/(rq-[a-z0-9]+)\/(fulfil|close|reopen)$/.exec(route)) && method === "POST") {
      if (!can(u, "requests")) return deny();
      const r = await docs.get(`requests/${m[1]}`);
      if (!r) return { status: 404, body: { error: "request not found" } };
      if (m[2] === "fulfil") {
        const b = await readJson(req);
        if (!isLibraryId(site, b.sourceId) || !(await store.getItem(b.sourceId))) return { status: 400, body: { error: "pick a library photo" } };
        r.status = "done"; r.fulfilledWith = b.sourceId; r.doneBy = u.name; r.doneAt = nowIso();
        for (const sid of r.storyIds || []) {
          const s = await getStory(sid);
          if (!s) continue;
          s.prevPhotos = [s.photo, ...(s.prevPhotos || [])].filter(Boolean).slice(0, 10);
          s.photo = b.sourceId; s.photoRole = "product";
          if (s.status === "needs_photo") s.status = "review";
          log(s, u, "requested photo arrived", r.text); if (s.render) s.render.stale = true;
          await saveStory(s);
        }
      } else { r.status = m[2] === "close" ? "closed" : "open"; }
      await docs.put(`requests/${r.id}`, r);
      return { status: 200, body: { ok: true, request: r } };
    }

    // ----- sources (libraries to choose from) -----
    if (route === "/sources" && method === "GET") {
      if (!can(u, "library")) return deny();
      return { status: 200, body: { sources: await getSources(), driveReady: !!c.env?.GOOGLE_API_KEY, igReady: !!c.env?.PHOTO_IG_TOKEN, stockReady: !!c.env?.PEXELS_API_KEY } };
    }
    if (route === "/sources" && method === "POST") {
      if (!can(u, "sources")) return deny();
      const b = await readJson(req);
      const list = await getSources();
      if (b.type === "drive") {
        const id = driveFolderId(b.link);
        if (!id) return { status: 400, body: { error: "That doesn't look like a Google Drive folder link." } };
        const old = list.find((/** @type {any} */ x) => x.type === "drive" && x.folderId === id);
        if (old) { old.active = true; old.label = b.label || old.label; }
        else list.push({ id: rid("src"), type: "drive", folderId: id, label: String(b.label || "Drive folder").slice(0, 80), link: String(b.link).slice(0, 300), active: true, addedBy: u.name, addedAt: nowIso() });
      } else return { status: 400, body: { error: "unknown source type" } };
      await putSources(list);
      return { status: 200, body: { ok: true, sources: list } };
    }
    if ((m = /^\/sources\/(src-[a-z0-9]+)\/(remove|restore|import)$/.exec(route)) && method === "POST") {
      if (!can(u, "sources")) return deny();
      const list = await getSources();
      const s = list.find((/** @type {any} */ x) => x.id === m?.[1]);
      if (!s) return { status: 404, body: { error: "source not found" } };
      if (m[2] === "import") {
        if (!c.runImport) return { status: 501, body: { error: "import not available here" } };
        const rep = await c.runImport({ driveFolders: [s.folderId], only: "drive" });
        s.lastImport = nowIso(); s.lastReport = rep.sources?.drive || null;
        await putSources(list);
        return { status: 200, body: { ok: true, report: rep, sources: list } };
      }
      s.active = m[2] === "restore";
      await putSources(list);
      return { status: 200, body: { ok: true, sources: list } };
    }

    // ----- people (review links) -----
    if (route === "/people" && method === "GET") {
      if (!can(u, "people")) return deny();
      return { status: 200, body: { people: (await listDocs("people/")).map(({ id, name, role, createdAt, expires, revoked }) => ({ id, name, role, createdAt, expires, revoked })) } };
    }
    if (route === "/people" && method === "POST") {
      if (!can(u, "people")) return deny();
      if (!c.secret) return { status: 503, body: { error: "PHOTO_ADMIN_SECRET is not set" } };
      const b = await readJson(req);
      const role = ["director", "viewer", "assistant"].includes(b.role) ? b.role : "viewer";
      const days = Math.min(Math.max(Number(b.days) || 30, 1), 365);
      const name = String(b.name || "").trim().slice(0, 60);
      if (!name) return { status: 400, body: { error: "name needed" } };
      const p = { id: rid("p"), name, role, createdAt: nowIso(), expires: new Date(Date.now() + days * 864e5).toISOString(), revoked: false };
      await docs.put(`people/${p.id}`, p);
      const token = issueToken(c.secret, p.id, Math.floor(Date.parse(p.expires) / 1000));
      return { status: 200, body: { ok: true, person: p, token } };
    }
    if ((m = /^\/people\/(p-[a-z0-9]+)\/revoke$/.exec(route)) && method === "POST") {
      if (!can(u, "people")) return deny();
      const p = await docs.get(`people/${m[1]}`);
      if (!p) return { status: 404, body: { error: "not found" } };
      p.revoked = true; await docs.put(`people/${p.id}`, p);
      return { status: 200, body: { ok: true } };
    }

    // ----- Claude queue -----
    if (route === "/jobs" && method === "GET") {
      if (!can(u, "view")) return deny();
      const all = await listDocs("jobs/");
      all.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { status: 200, body: { jobs: all.slice(0, 100) } };
    }
    if (route === "/jobs" && method === "POST") {
      if (!can(u, "ask")) return deny();
      const b = await readJson(req);
      const kinds = ["stories-from-reviews", "suggest-photo", "rewrite", "fill-request", "other"];
      const j = { id: rid("job"), kind: kinds.includes(b.kind) ? b.kind : "other", storyId: b.storyId || null, requestId: b.requestId || null, note: String(b.note || "").slice(0, 1000), status: "queued", createdBy: u.name, createdAt: nowIso() };
      await docs.put(`jobs/${j.id}`, j);
      return { status: 200, body: { ok: true, job: j } };
    }
    if ((m = /^\/jobs\/(job-[a-z0-9]+)\/(done|failed)$/.exec(route)) && method === "POST") {
      if (!can(u, "jobs")) return deny();
      const j = await docs.get(`jobs/${m[1]}`);
      if (!j) return { status: 404, body: { error: "not found" } };
      const b = await readJson(req);
      j.status = m[2]; j.result = String(b.result || "").slice(0, 2000); j.doneBy = u.name; j.doneAt = nowIso();
      await docs.put(`jobs/${j.id}`, j);
      return { status: 200, body: { ok: true, job: j } };
    }

    // ----- stock photos (Pexels), mood only -----
    if (route === "/stock" && method === "GET") {
      if (!can(u, "stock")) return deny();
      const key = c.env?.PEXELS_API_KEY;
      if (!key) return { status: 503, body: { error: "Stock search needs PEXELS_API_KEY (free at pexels.com/api)." } };
      const q = new URL(req.url).searchParams.get("q") || "";
      if (!q.trim()) return { status: 200, body: { results: [] } };
      const r = await f(`https://api.pexels.com/v1/search?per_page=24&query=${encodeURIComponent(q)}`, { headers: { Authorization: key } });
      const j = await r.json();
      if (!r.ok) return { status: 502, body: { error: "Pexels: " + (j?.error || r.status) } };
      return { status: 200, body: { results: (j.photos || []).map((/** @type {any} */ p) => ({ id: String(p.id), thumb: p.src?.medium, full: p.src?.large2x || p.src?.original, photographer: p.photographer, url: p.url, alt: p.alt || "" })) } };
    }
    if (route === "/stock/use" && method === "POST") {
      if (!can(u, "stock")) return deny();
      const b = await readJson(req);
      if (!/^\d+$/.test(String(b.id)) || !/^https:\/\/images\.pexels\.com\//.test(String(b.full))) return { status: 400, body: { error: "bad stock photo" } };
      const it = await store.putItem({ id: `${site}/library/stock-pexels-${b.id}`, url: b.full, tags: ["source:stock", "status:new"], ctx: { source: "stock", stock: "1", source_id: String(b.id), source_url: String(b.url || ""), caption: `Pexels · ${String(b.photographer || "").slice(0, 80)} · ${String(b.alt || "").slice(0, 120)}` } });
      return { status: 200, body: { ok: true, item: it } };
    }

    // ----- brand (colours, names used by the story renderer) -----
    if (route === "/brand" && method === "GET") {
      if (!can(u, "view")) return deny();
      return { status: 200, body: { brand: { ...DEFAULT_BRAND, ...((await docs.get("config/brand")) || {}) } } };
    }
    if (route === "/brand" && method === "POST") {
      if (!can(u, "sources")) return deny();
      const b = await readJson(req);
      /** @type {Record<string,string>} */ const out = {};
      for (const k of Object.keys(DEFAULT_BRAND)) if (b[k] !== undefined) {
        const v = String(b[k]).slice(0, 60);
        if (/^(bg|tint|ink|mute|accent|line|gold|button|buttonInk)$/.test(k) && !/^#[0-9a-f]{6}$/i.test(v)) return { status: 400, body: { error: `${k} must be a colour like #d6452d` } };
        out[k] = v;
      }
      const brand = { ...DEFAULT_BRAND, ...((await docs.get("config/brand")) || {}), ...out };
      await docs.put("config/brand", brand);
      return { status: 200, body: { ok: true, brand } };
    }

    // ----- backup: everything as JSON (owner) -----
    if (route === "/export" && method === "GET") {
      if (!can(u, "people")) return deny();
      /** @type {Record<string, any>} */ const out = {};
      for (const p of ["stories/", "requests/", "jobs/", "config/"]) for (const k of await docs.list(p)) out[k] = await docs.get(k);
      return { status: 200, body: { site, exportedAt: nowIso(), docs: out } };
    }
    return null;
  };
  return Object.assign(studio, { personFromToken, getSources });
}

function cleanFields(/** @type {any} */ f = {}) {
  const s = (/** @type {any} */ v, n = 400) => String(v ?? "").slice(0, n);
  return {
    headline: s(f.headline, 160), support: s(f.support, 400), credit: s(f.credit, 160),
    stars: Math.min(5, Math.max(0, Number(f.stars ?? 5) || 0)), cta: s(f.cta ?? "Order on WhatsApp", 40),
    caption: s(f.caption, 2200),
  };
}
