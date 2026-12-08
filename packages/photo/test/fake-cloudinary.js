// In-memory stand-in for the Cloudinary APIs the store uses (upload, explicit, search, get, delivery).
import { signParams } from "../src/server/util.js";
export function fakeCloudinary({ cloud = "demo", key = "k", secret = "s" } = {}) {
  const assets = new Map(); // public_id -> {bytes, tags, context, created_at}
  const calls = [];
  const parseCtx = (s) => Object.fromEntries((s || "").split(/(?<!\\)\|/).filter(Boolean).map((kv) => { const i = kv.search(/(?<!\\)=/); return [kv.slice(0, i), kv.slice(i + 1).replace(/\\([|=\\])/g, "$1")]; }));
  const res = (id, a) => ({ public_id: id, tags: a.tags, context: { custom: a.context }, created_at: a.created_at, uploaded_at: a.created_at });
  let clock = 0;
  async function f(url, init = {}) {
    const u = new URL(url);
    calls.push({ url: u.pathname, method: init.method || "GET" });
    if (u.hostname === "res.cloudinary.com") {
      const id = decodeURIComponent(u.pathname.split("/image/upload/")[1]);
      const a = assets.get(id) || ext.get(url);
      return a ? new Response(a.bytes || a) : new Response("nf", { status: 404 });
    }
    if (u.hostname !== "api.cloudinary.com") { if (api.external) return api.external(url); const b = ext.get(url); return b ? new Response(b) : new Response("nf", { status: 404 }); }
    const p = u.pathname.replace(`/v1_1/${cloud}`, "");
    if (p === "/image/upload" || p === "/image/explicit") {
      const fd = init.body; const params = {}; let file;
      for (const [k, v] of fd.entries()) { if (k === "file") file = v; else params[k] = v; }
      const { signature, api_key, ...rest } = params;
      if (api_key !== key || signature !== signParams(rest, secret)) return Response.json({ error: { message: "Invalid Signature" } }, { status: 401 });
      const id = params.public_id;
      if (p === "/image/explicit") { const a = assets.get(id); if (!a) return Response.json({ error: { message: "nf" } }, { status: 404 }); a.context = parseCtx(params.context); return Response.json(res(id, a)); }
      let bytes;
      if (typeof file === "string") { const r = await f(file); if (!r.ok) return Response.json({ error: { message: "fetch failed " + file } }, { status: 400 }); bytes = new Uint8Array(await r.arrayBuffer()); }
      else bytes = new Uint8Array(await file.arrayBuffer());
      const a = { bytes, tags: params.tags ? params.tags.split(",") : [], context: parseCtx(params.context), created_at: new Date(Date.UTC(2026, 11, 4, 0, 0, clock++)).toISOString() };
      assets.set(id, a);
      const ph = [...bytes].reduce((h, b) => (h * 31 + b) >>> 0, 7).toString(16).padStart(16, "0");
      return Response.json({ ...res(id, a), phash: params.phash ? ph : undefined });
    }
    if (p === "/resources/search") {
      if (init.headers.Authorization !== "Basic " + Buffer.from(`${key}:${secret}`).toString("base64")) return new Response("no", { status: 401 });
      const b = JSON.parse(init.body);
      const pre = /public_id:([^ ]+)\*/.exec(b.expression)[1];
      const tag = /tags="([^"]+)"/.exec(b.expression)?.[1];
      let list = [...assets].filter(([id, a]) => id.startsWith(pre) && (!tag || a.tags.includes(tag))).map(([id, a]) => ({ ...res(id, a), context: a.context }));
      const start = Number(b.next_cursor || 0), n = b.max_results;
      return Response.json({ resources: list.slice(start, start + n), next_cursor: start + n < list.length ? String(start + n) : undefined });
    }
    if (p.startsWith("/resources/image/upload/")) {
      const id = decodeURIComponent(p.slice("/resources/image/upload/".length));
      const a = assets.get(id);
      return a ? Response.json(res(id, a)) : Response.json({ error: { message: "nf" } }, { status: 404 });
    }
    return new Response("unknown " + p, { status: 400 });
  }
  const ext = new Map();
  const api = { fetch: f, assets, calls, ext, external: null, cfg: { cloudName: cloud, apiKey: key, apiSecret: secret } };
  return api;
}
