import { test } from "node:test";
import assert from "node:assert/strict";
import { createHandler } from "../src/server/handler.js";
import { makeAuth } from "../src/server/auth.js";
import { CloudinaryStore } from "../src/server/cloudinary-store.js";
import { memoryDocs } from "../src/server/docs.js";
import { loadSlots } from "../src/slots.js";
import { driveFolderId, readToken, issueToken } from "../src/server/studio.js";
import { fakeCloudinary } from "./fake-cloudinary.js";

const slots = loadSlots({ site: "moba", slots: [{ id: "moba/slots/hero", label: "Hero", page: "/", ratio: "16:9" }] });
const SECRET = "s".repeat(40);

function setup(env = {}) {
  const fc = fakeCloudinary();
  const store = new CloudinaryStore({ ...fc.cfg, site: "moba", fetch: fc.fetch });
  const docs = memoryDocs();
  const h = createHandler({ store, slots, docs, mode: "online", secret: SECRET, env, auth: makeAuth({ password: "pw", secret: SECRET }), fetch: env.__fetch });
  const client = () => {
    let cookie = "";
    return async (method, p, body, extra = {}) => {
      const isForm = body instanceof FormData;
      const r = await h(new Request("https://moba.example/api/photos" + p, { method, headers: { ...(body && !isForm ? { "content-type": "application/json" } : {}), ...(method !== "GET" ? { "x-photo-admin": "1" } : {}), ...(cookie ? { cookie } : {}), ...extra }, body: isForm ? body : body ? JSON.stringify(body) : undefined }));
      const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
      return { status: r.status, body: await r.json() };
    };
  };
  return { fc, store, docs, h, client };
}
const JPG = (n) => new Uint8Array([0xff, 0xd8, 0xff, n]);

test("drive link parsing", () => {
  assert.equal(driveFolderId("https://drive.google.com/drive/folders/1hDQHL3rE4d7OLMyKk1QFz4vsQ6irjWSi?usp=sharing"), "1hDQHL3rE4d7OLMyKk1QFz4vsQ6irjWSi");
  assert.equal(driveFolderId("https://drive.google.com/drive/u/0/folders/1hDQHL3rE4d7OLMyKk1QFz4vsQ6irjWSi"), "1hDQHL3rE4d7OLMyKk1QFz4vsQ6irjWSi");
  assert.equal(driveFolderId("hello"), null);
});

test("people tokens expire and can't be forged", () => {
  const t = issueToken(SECRET, "p-abc", Math.floor(Date.now() / 1000) + 60);
  assert.deepEqual(readToken(SECRET, t).id, "p-abc");
  assert.equal(readToken("other".repeat(8), t), null);
  assert.equal(readToken(SECRET, t, Date.now() + 120e3), null);
  assert.equal(readToken(SECRET, t.replace("p-abc", "p-abd")), null);
});

test("full story flow: create, swap photo, stock blocked, needs photo, request fulfilled, approve, schedule, render, post", async () => {
  const { store, client } = setup();
  const owner = client();
  assert.equal((await owner("POST", "/login", { password: "pw" })).status, 200);
  await store.putItem({ id: "moba/library/a", bytes: JPG(1), tags: ["source:drive"], ctx: { source: "drive" } });
  await store.putItem({ id: "moba/library/stock-pexels-1", bytes: JPG(2), tags: ["source:stock"], ctx: { source: "stock", stock: "1" } });
  await store.putItem({ id: "moba/library/real", bytes: JPG(3), tags: ["source:upload"], ctx: { source: "upload" } });

  let r = await owner("POST", "/stories", { fields: { headline: "Best pickles!", support: "x", credit: "— Dmitry D. · Google review" }, template: "C" });
  assert.equal(r.status, 200); const id = r.body.story.id; assert.equal(r.body.story.status, "draft");
  assert.equal((await owner("POST", `/stories/${id}/action`, { action: "approve" })).status, 409, "no photo yet");
  r = await owner("POST", `/stories/${id}`, { photo: "moba/library/stock-pexels-1" });
  assert.equal(r.body.story.photoItem.id, "moba/library/stock-pexels-1");
  r = await owner("POST", `/stories/${id}/action`, { action: "approve" });
  assert.equal(r.status, 409); assert.match(r.body.error, /stock photo/i);
  // needs photo → request on the shot list, story parked
  r = await owner("POST", `/stories/${id}/action`, { action: "needs_photo", text: "Pickles on a board, portrait" });
  assert.equal(r.body.story.status, "needs_photo");
  const reqs = (await owner("GET", "/requests")).body.requests;
  assert.equal(reqs.length, 1); assert.deepEqual(reqs[0].storyIds, [id]);
  r = await owner("POST", `/requests/${reqs[0].id}/fulfil`, { sourceId: "moba/library/real" });
  const s1 = (await owner("GET", `/stories/${id}`)).body.story;
  assert.equal(s1.status, "review"); assert.equal(s1.photo, "moba/library/real"); assert.equal(s1.photoRole, "product");
  // approve → render → schedule → editing after approval sends it back → post
  assert.equal((await owner("POST", `/stories/${id}/action`, { action: "approve" })).body.story.status, "approved");
  const fd = new FormData(); fd.append("file", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "x.png");
  r = await owner("POST", `/stories/${id}/render`, fd);
  assert.match(r.body.story.render.url, /moba\/stories\/st-/);
  r = await owner("POST", `/stories/${id}/action`, { action: "schedule", when: "2026-12-10T10:00:00.000Z" });
  assert.equal(r.body.story.status, "scheduled");
  r = await owner("POST", `/stories/${id}`, { fields: { headline: "Best pickles in Bali!" } });
  assert.equal(r.body.story.status, "review", "changed after approval → review again");
  assert.equal(r.body.story.render.stale, true);
  await owner("POST", `/stories/${id}/action`, { action: "approve" });
  assert.equal((await owner("POST", `/stories/${id}/action`, { action: "posted" })).body.story.status, "posted");
  // undo photo
  const s2 = (await owner("POST", "/stories", { fields: { headline: "B" }, photo: "moba/library/a" })).body.story;
  await owner("POST", `/stories/${s2.id}`, { photo: "moba/library/real" });
  assert.equal((await owner("POST", `/stories/${s2.id}/undo-photo`)).body.story.photo, "moba/library/a");
  // comments + log
  r = await owner("POST", `/stories/${s2.id}/comment`, { text: "Love this one" });
  assert.equal(r.body.story.comments[0].text, "Love this one");
  assert.ok(r.body.story.log.length >= 2);
});

test("review links: director decides, viewer only comments, assistant drafts but never approves, revoke works", async () => {
  const { store, client } = setup();
  const owner = client();
  await owner("POST", "/login", { password: "pw" });
  await store.putItem({ id: "moba/library/a", bytes: JPG(1) });
  const sid = (await owner("POST", "/stories", { fields: { headline: "X" }, photo: "moba/library/a" })).body.story.id;
  const mk = async (name, role) => (await owner("POST", "/people", { name, role })).body;
  const dir = await mk("Anna", "director"), view = await mk("Ivan", "viewer"), bot = await mk("Claude", "assistant");

  const anna = client();
  assert.equal((await anna("POST", "/review-login", { token: dir.token })).status, 200);
  const me = (await anna("GET", "/me")).body;
  assert.equal(me.user.name, "Anna"); assert.ok(!me.perms.includes("website"));
  assert.equal((await anna("GET", "/slots")).status, 403);
  assert.equal((await anna("GET", "/people")).status, 403);
  assert.equal((await anna("POST", `/stories/${sid}/action`, { action: "approve" })).status, 200);

  const ivan = client();
  await ivan("POST", "/review-login", { token: view.token });
  assert.equal((await ivan("POST", `/stories/${sid}/comment`, { text: "ok" })).body.story.comments[0].by, "Ivan");
  assert.equal((await ivan("POST", `/stories/${sid}`, { fields: { headline: "Y" } })).status, 403);
  assert.equal((await ivan("POST", `/stories/${sid}/action`, { action: "reject" })).status, 403);

  // Claude's routine uses a bearer token
  const auth = { authorization: `Bearer ${bot.token}` };
  const claude = client();
  const draft = await claude("POST", "/stories", { fields: { headline: "From Claude" }, photo: "moba/library/a", source: "review 2026-12" }, auth);
  assert.equal(draft.status, 200); assert.equal(draft.body.story.createdBy, "Claude");
  assert.equal((await claude("POST", `/stories/${draft.body.story.id}/action`, { action: "approve" }, auth)).status, 403);
  assert.equal((await claude("POST", `/stories/${sid}`, { fields: { headline: "Z" } }, auth)).status, 409, "approved story is off limits");
  const job = (await owner("POST", "/jobs", { kind: "suggest-photo", storyId: sid })).body.job;
  assert.equal((await claude("POST", `/jobs/${job.id}/done`, { result: "suggested 3 photos" }, auth)).body.job.status, "done");

  await owner("POST", `/people/${dir.person.id}/revoke`);
  assert.equal((await anna("GET", "/me")).status, 401, "revoked link stops working");
  assert.equal((await client()("POST", "/review-login", { token: dir.token })).status, 401);
});

test("sources: add Drive folder by link, import it, hide it from the picker", async () => {
  const realFetchHolder = {};
  const f = async (url, init) => {
    const u = String(url);
    if (u.startsWith("https://www.googleapis.com/drive/v3/files?")) return Response.json({ files: [{ id: "d1", name: "salami.jpg", mimeType: "image/jpeg", md5Checksum: "m1" }] });
    if (u.startsWith("https://www.googleapis.com/drive/v3/files/")) return new Response(JPG(7));
    return realFetchHolder.f(url, init);
  };
  const { fc, store, client } = setup({ GOOGLE_API_KEY: "k", __fetch: f });
  realFetchHolder.f = fc.fetch; fc.external = f; store.fetch = (u, i) => (String(u).includes("cloudinary") ? fc.fetch(u, i) : f(u, i));
  const owner = client();
  await owner("POST", "/login", { password: "pw" });
  assert.equal((await owner("POST", "/sources", { type: "drive", link: "not a link" })).status, 400);
  let r = await owner("POST", "/sources", { type: "drive", link: "https://drive.google.com/drive/folders/1hDQHL3rE4d7OLMyKk1QFz4vsQ6irjWSi", label: "MOBA Photos" });
  const src = r.body.sources[0];
  r = await owner("POST", `/sources/${src.id}/import`);
  assert.equal(r.body.report.sources.drive.added, 1);
  assert.equal((await owner("GET", "/library")).body.items.length, 1);
  await owner("POST", `/sources/${src.id}/remove`);
  assert.equal((await owner("GET", "/library")).body.items.length, 0, "hidden folder's photos leave the picker");
  await owner("POST", `/sources/${src.id}/restore`);
  assert.equal((await owner("GET", "/library")).body.items.length, 1);
  assert.equal(fc.assets.size, 1, "nothing deleted");
});

test("brand: colours validated, defaults kept", async () => {
  const { client } = setup();
  const owner = client(); await owner("POST", "/login", { password: "pw" });
  assert.equal((await owner("GET", "/brand")).body.brand.name, "moba");
  assert.equal((await owner("POST", "/brand", { accent: "red" })).status, 400);
  assert.equal((await owner("POST", "/brand", { accent: "#112233", name: "Moba" })).body.brand.accent, "#112233");
});

test("stock search proxies Pexels and only accepts Pexels image URLs", async () => {
  const { fc, store, client } = setup({ PEXELS_API_KEY: "pk", __fetch: async (u, i) => String(u).startsWith("https://api.pexels.com") ? Response.json({ photos: [{ id: 99, src: { medium: "https://images.pexels.com/m.jpg", large2x: "https://images.pexels.com/l.jpg" }, photographer: "Ana", url: "https://pexels.com/p/99", alt: "bread" }] }) : fc.fetch(u, i) });
  fc.external = async () => new Response(JPG(9));
  const owner = client(); await owner("POST", "/login", { password: "pw" });
  const res = (await owner("GET", "/stock?q=bread")).body.results;
  assert.equal(res[0].id, "99");
  assert.equal((await owner("POST", "/stock/use", { ...res[0], full: "https://evil.example/x.jpg" })).status, 400);
  const it = (await owner("POST", "/stock/use", res[0])).body.item;
  assert.ok(it.tags.includes("source:stock"));
});
