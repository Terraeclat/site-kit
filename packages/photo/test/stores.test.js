import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, mkdir } from "node:fs/promises";
import os from "node:os"; import path from "node:path";
import { LocalStore } from "../src/server/local-store.js";
import { CloudinaryStore } from "../src/server/cloudinary-store.js";
import { syncStores } from "../src/server/sync.js";
import { runImport } from "../src/server/importers/index.js";
import { fakeCloudinary } from "./fake-cloudinary.js";

const JPG = (n) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, n, n + 1, n + 2]);
const tmp = () => mkdtemp(path.join(os.tmpdir(), "photo-"));

test("cloudinary store: put, list, assign copies the original, history + undo", async () => {
  const fc = fakeCloudinary();
  const cs = new CloudinaryStore({ ...fc.cfg, site: "moba", fetch: fc.fetch });
  const a = await cs.putItem({ id: "moba/library/a", bytes: JPG(1), tags: ["source:upload"], ctx: { source: "upload" } });
  await cs.putItem({ id: "moba/library/b", bytes: JPG(2), tags: ["source:drive"], ctx: { source: "drive" } });
  assert.ok(a.ctx.phash, "phash stored in context");
  assert.equal((await cs.listLibrary()).items.length, 2);
  assert.equal((await cs.listLibrary({ tag: "source:drive" })).items.length, 1);
  await cs.assign("moba/slots/hero", "moba/library/a", { by: "admin" });
  assert.deepEqual([...fc.assets.get("moba/slots/hero").bytes], [...JPG(1)]);
  await cs.assign("moba/slots/hero", "moba/library/b", { by: "admin" });
  let st = (await cs.listSlotStates())["moba/slots/hero"];
  assert.equal(st.sourceId, "moba/library/b"); assert.equal(st.hist[0].sourceId, "moba/library/a");
  await cs.undo("moba/slots/hero", { by: "admin" });
  st = (await cs.listSlotStates())["moba/slots/hero"];
  assert.equal(st.sourceId, "moba/library/a"); assert.equal(st.hist.length, 0);
  assert.deepEqual([...fc.assets.get("moba/slots/hero").bytes], [...JPG(1)]);
  assert.deepEqual([...fc.assets.get("moba/library/a").bytes], [...JPG(1)], "library photo untouched");
  const sig = cs.signUpload("My Photo.JPG");
  assert.match(sig.fields.public_id, /^moba\/library\/upload-my-photo-/);
  assert.ok(sig.fields.signature && !("secret" in sig.fields));
});

test("local store: inbox scan, put, assign, undo, state file", async () => {
  const d = await tmp();
  await mkdir(path.join(d, "library"), { recursive: true });
  await writeFile(path.join(d, "library", "Sausage Plate.jpg"), JPG(5));
  const ls = new LocalStore({ dir: d, site: "moba" });
  assert.equal(await ls.scanInbox(), 1);
  assert.equal(await ls.scanInbox(), 0);
  const [it] = (await ls.listLibrary()).items;
  assert.equal(it.id, "moba/library/sausage-plate"); assert.ok(it.local);
  await ls.assign("moba/slots/hero", it.id, { by: "local" });
  await ls.putItem({ id: "moba/library/x", bytes: JPG(9), tags: ["source:upload"] });
  await ls.assign("moba/slots/hero", "moba/library/x", { by: "local" });
  assert.equal((await ls.undo("moba/slots/hero", { by: "local" })).sourceId, it.id);
  const saved = JSON.parse(await readFile(path.join(d, "state.json"), "utf8"));
  assert.equal(saved.slots["moba/slots/hero"].sourceId, it.id);
});

test("two-way sync: local photo goes up, online photo comes down, newer slot wins, tie = online", async () => {
  const fc = fakeCloudinary();
  const cs = new CloudinaryStore({ ...fc.cfg, site: "moba", fetch: fc.fetch });
  const d = await tmp();
  const ls = new LocalStore({ dir: d, site: "moba", cloudName: "demo" });
  await ls.putItem({ id: "moba/library/local1", bytes: JPG(1), tags: ["source:local"], ctx: { source: "local" }, updatedAt: "2026-12-04T01:00:00.000Z" });
  await cs.putItem({ id: "moba/library/ig1", bytes: JPG(2), tags: ["source:instagram"], ctx: { source: "instagram" }, updatedAt: "2026-12-04T02:00:00.000Z" });
  // online assignment newer than local's
  await ls.assign("moba/slots/a", "moba/library/local1", { by: "local", at: "2026-12-04T03:00:00.000Z" });
  await cs.putItem({ id: "moba/library/local1", bytes: JPG(1), ctx: {}, updatedAt: "2026-12-04T01:00:00.000Z" });
  await cs.assign("moba/slots/a", "moba/library/ig1", { by: "admin", at: "2026-12-04T04:00:00.000Z" });
  // local assignment newer on slot b
  await ls.assign("moba/slots/b", "moba/library/local1", { by: "local", at: "2026-12-04T05:00:00.000Z" });

  let r = await syncStores(ls, cs, { download: true });
  assert.deepEqual(r.errors, []);
  assert.ok(fc.assets.has("moba/library/local1"));
  assert.ok((await ls.getItem("moba/library/ig1")).local, "downloaded");
  assert.equal((await ls.listSlotStates())["moba/slots/a"].sourceId, "moba/library/ig1", "online newer wins");
  assert.equal((await cs.listSlotStates())["moba/slots/b"].sourceId, "moba/library/local1", "local newer pushed");
  assert.equal(r.conflicts.length, 1, "slot a changed on both sides");

  // tie: same time, different photo → online kept
  await ls.assign("moba/slots/c", "moba/library/local1", { by: "local", at: "2026-12-04T06:00:00.000Z" });
  await cs.assign("moba/slots/c", "moba/library/ig1", { by: "admin", at: "2026-12-04T06:00:00.000Z" });
  r = await syncStores(ls, cs);
  assert.equal((await ls.listSlotStates())["moba/slots/c"].sourceId, "moba/library/ig1");
  // second sync is a no-op
  r = await syncStores(ls, cs);
  assert.equal(r.pushedItems + r.pulledItems + r.pushedSlots + r.pulledSlots + r.indexedItems, 0);
  // nothing deleted anywhere
  assert.equal(fc.assets.size, 5);
});

test("sync without --download only indexes online photos", async () => {
  const fc = fakeCloudinary();
  const cs = new CloudinaryStore({ ...fc.cfg, site: "moba", fetch: fc.fetch });
  await cs.putItem({ id: "moba/library/big", bytes: JPG(3) });
  const ls = new LocalStore({ dir: await tmp(), site: "moba", cloudName: "demo" });
  const r = await syncStores(ls, cs);
  assert.equal(r.indexedItems, 1);
  const it = await ls.getItem("moba/library/big");
  assert.ok(!it.local && it.thumb.startsWith("https://res.cloudinary.com/demo/"));
});

test("importers: Drive folder + Instagram carousel, re-run skips, changed file re-imports", async () => {
  const fc = fakeCloudinary();
  const cs = new CloudinaryStore({ ...fc.cfg, site: "moba", fetch: fc.fetch });
  let md5 = "m1";
  const mk = (realFetch) => async (url, init) => {
    const u = String(url);
    if (u.startsWith("https://www.googleapis.com/drive/v3/files?")) {
      const parent = /'([^']+)' in parents/.exec(decodeURIComponent(u))[1];
      const files = parent === "F1" ? [{ id: "sub", name: "Bread", mimeType: "application/vnd.google-apps.folder" }, { id: "d1", name: "salami.jpg", mimeType: "image/jpeg", md5Checksum: md5 }, { id: "doc", name: "x.pdf", mimeType: "application/pdf" }]
        : [{ id: "d2", name: "rye.jpg", mimeType: "image/jpeg", md5Checksum: "m2" }];
      return Response.json({ files });
    }
    if (u.startsWith("https://www.googleapis.com/drive/v3/files/")) return new Response(JPG(u.includes("d1") ? (md5 === "m1" ? 1 : 7) : 2));
    if (u.startsWith("https://graph.instagram.com/me/media")) return Response.json({ data: [
      { id: "p1", media_type: "IMAGE", media_url: "https://cdn.ig/p1.jpg", caption: "New sausage!", permalink: "https://instagram.com/p/p1", timestamp: "2026-12-01T00:00:00+0000" },
      { id: "p2", media_type: "CAROUSEL_ALBUM", caption: "Platter", timestamp: "2026-12-02T00:00:00+0000", children: { data: [{ media_type: "IMAGE", media_url: "https://cdn.ig/p2a.jpg" }, { media_type: "VIDEO", thumbnail_url: "https://cdn.ig/p2b.jpg" }] } },
      { id: "p3", media_type: "VIDEO", caption: "reel" }] });
    if (u.startsWith("https://cdn.ig/")) return new Response(JPG(u.length % 50));
    return realFetch(url, init);
  };
  const f = mk(fc.fetch); fc.external = f; cs.fetch = f;
  const env = { GOOGLE_API_KEY: "key", PHOTO_DRIVE_FOLDER_ID: "F1", PHOTO_IG_TOKEN: "tok" };
  let rep = await runImport(cs, { env, fetch: f });
  assert.deepEqual(rep.errors, []);
  assert.deepEqual(rep.sources.drive, { found: 2, added: 2, updated: 0, skipped: 0 });
  assert.deepEqual(rep.sources.instagram, { found: 3, added: 3, updated: 0, skipped: 0 });
  const ig = await cs.getItem("moba/library/instagram-p2-1");
  assert.equal(ig.ctx.caption, "Platter"); assert.ok(ig.tags.includes("source:instagram"));
  assert.equal((await cs.getItem("moba/library/drive-d2")).ctx.caption, "Bread/rye.jpg");
  rep = await runImport(cs, { env, fetch: f });
  assert.equal(rep.sources.drive.skipped, 2); assert.equal(rep.sources.instagram.skipped, 3);
  md5 = "m9";
  rep = await runImport(cs, { env, fetch: f, only: "drive" });
  assert.equal(rep.sources.drive.updated, 1);
  assert.deepEqual([...fc.assets.get("moba/library/drive-d1").bytes], [...JPG(7)]);
  // batch limit leaves the rest for next time
  const fc2 = fakeCloudinary(); const f2 = mk(fc2.fetch); fc2.external = f2; const cs2 = new CloudinaryStore({ ...fc2.cfg, site: "moba", fetch: f2 });
  rep = await runImport(cs2, { env, fetch: f2, maxItems: 2 });
  assert.equal(rep.remaining, 3);
});
