import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os"; import path from "node:path";
import { createHandler } from "../src/server/handler.js";
import { makeAuth } from "../src/server/auth.js";
import { CloudinaryStore } from "../src/server/cloudinary-store.js";
import { LocalStore } from "../src/server/local-store.js";
import { loadSlots } from "../src/slots.js";
import { fakeCloudinary } from "./fake-cloudinary.js";

const slots = loadSlots({ site: "moba", slots: [{ id: "moba/slots/hero", label: "Hero", page: "/", ratio: "16:9", required: true }] });
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

function online() {
  const fc = fakeCloudinary();
  const store = new CloudinaryStore({ ...fc.cfg, site: "moba", fetch: fc.fetch });
  const h = createHandler({ store, slots, mode: "online", auth: makeAuth({ password: "letmein", secret: "x".repeat(32) }), env: {} });
  let cookie = "";
  const call = async (method, p, body, headers = {}) => {
    const r = await h(new Request("https://moba.example" + p, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(method !== "GET" ? { "x-photo-admin": "1" } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }));
    const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    return { status: r.status, headers: r.headers, body: r.headers.get("content-type")?.includes("json") ? await r.json() : await r.text() };
  };
  return { fc, store, call, h };
}

test("admin page is served with noindex + strict headers, no secrets", async () => {
  const { call } = online();
  const r = await call("GET", "/admin/photos/");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("x-robots-tag"), /noindex/);
  assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.ok(!r.body.includes("letmein") && !r.body.includes("xxxxxxxx"));
});

test("everything needs a login; wrong password counted; right password works", async () => {
  const t = online();
  assert.equal((await t.call("GET", "/api/photos/slots")).status, 401);
  assert.equal((await t.call("POST", "/api/photos/login", { password: "nope" })).status, 401);
  assert.equal((await t.call("POST", "/api/photos/login", { password: "letmein" }, { "x-photo-admin": "" })).status, 403, "header required");
  assert.equal((await t.call("POST", "/api/photos/login", { password: "letmein" })).status, 200);
  const me = await t.call("GET", "/api/photos/me");
  assert.equal(me.body.site, "moba"); assert.equal(me.body.directUpload, true);
});

test("login is rate limited", async () => {
  const t = online();
  for (let i = 0; i < 10; i++) await t.call("POST", "/api/photos/login", { password: "x" + i });
  assert.equal((await t.call("POST", "/api/photos/login", { password: "letmein" })).status, 429);
});

test("assign: only listed slots and library photos; live slot updated; undo", async () => {
  const t = online();
  await t.call("POST", "/api/photos/login", { password: "letmein" });
  await t.store.putItem({ id: "moba/library/a", bytes: JPG });
  await t.store.putItem({ id: "moba/library/b", bytes: new Uint8Array([0xff, 0xd8, 9]) });
  assert.equal((await t.call("POST", "/api/photos/assign", { slotId: "moba/slots/other", sourceId: "moba/library/a" })).status, 400);
  assert.equal((await t.call("POST", "/api/photos/assign", { slotId: "moba/slots/hero", sourceId: "moba/slots/hero" })).status, 400);
  assert.equal((await t.call("POST", "/api/photos/assign", { slotId: "moba/slots/hero", sourceId: "moba/library/zzz" })).status, 404);
  assert.equal((await t.call("POST", "/api/photos/assign", { slotId: "moba/slots/hero", sourceId: "moba/library/a" })).status, 200);
  assert.equal((await t.call("POST", "/api/photos/assign", { slotId: "moba/slots/hero", sourceId: "moba/library/b" })).status, 200);
  const s = await t.call("GET", "/api/photos/slots");
  assert.equal(s.body.slots[0].state.sourceId, "moba/library/b");
  assert.ok(s.body.slots[0].thumb.includes("c_pad"));
  assert.equal((await t.call("POST", "/api/photos/undo", { slotId: "moba/slots/hero" })).body.state.sourceId, "moba/library/a");
  assert.equal((await t.call("POST", "/api/photos/undo", { slotId: "moba/slots/hero" })).status, 409);
  const lib = await t.call("GET", "/api/photos/library");
  assert.equal(lib.body.items.length, 2);
  assert.equal((await t.call("GET", "/api/photos/dupes")).status, 200);
  const sig = await t.call("POST", "/api/photos/upload-sign", { filename: "x.jpg" });
  assert.ok(sig.body.fields.signature);
});

test("offline mode: no login, multipart upload into photos/library, file served", async () => {
  const d = await mkdtemp(path.join(os.tmpdir(), "photo-"));
  const store = new LocalStore({ dir: d, site: "moba" });
  let synced = 0;
  const h = createHandler({ store, slots, mode: "offline", auth: makeAuth({ disabled: true, secure: false }), afterWrite: async () => synced++, readFile: (p) => readFile(p) });
  const fd = new FormData(); fd.append("file", new File([JPG], "Plate Shot.jpg", { type: "image/jpeg" }));
  const up = await (await h(new Request("http://127.0.0.1/api/photos/upload", { method: "POST", body: fd }))).json();
  assert.ok(up.ok); assert.match(up.item.id, /^moba\/library\/upload-plate-shot-/);
  const img = await h(new Request("http://127.0.0.1" + up.item.thumb));
  assert.equal(img.headers.get("content-type"), "image/jpeg");
  assert.equal((await h(new Request("http://127.0.0.1/api/photos/file/" + encodeURIComponent("../../etc/passwd")))).status, 400);
  const a = await h(new Request("http://127.0.0.1/api/photos/assign", { method: "POST", body: JSON.stringify({ slotId: "moba/slots/hero", sourceId: up.item.id }) }));
  assert.equal(a.status, 200);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(synced, 2, "auto-sync hook after each write");
});

test("netlify wrapper: clear 503 without CLOUDINARY_URL, page needs nothing", async () => {
  const { photoAdmin } = await import("../src/server/netlify.js");
  const saved = process.env.CLOUDINARY_URL; delete process.env.CLOUDINARY_URL;
  const fn = photoAdmin({ slots });
  const r = await fn(new Request("https://moba.example/api/photos/me"));
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /CLOUDINARY_URL/);
  if (saved) process.env.CLOUDINARY_URL = saved;
});
