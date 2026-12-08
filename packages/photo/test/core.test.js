import { test } from "node:test";
import assert from "node:assert/strict";
import { photoUrl, photoSrcset, heightFor, parseRatio } from "../src/url.js";
import { checkSlots, loadSlots, getSlot, isAllowedSlot, slotsForPage, isLibraryId } from "../src/slots.js";
import { signParams, contextString, encodeHist, decodeHist, parseCloudinaryUrl, pushHist } from "../src/server/util.js";
import { hamming, groupDupes } from "../src/server/dupes.js";
import { makeAuth } from "../src/server/auth.js";

export const good = { site: "moba", slots: [
  { id: "moba/slots/product-mortadella-main", label: "Mortadella: main", page: "/products/", ratio: "4:3", required: true },
  { id: "moba/slots/home-hero", label: "Home hero", page: "/", ratio: "16:9" },
] };

test("default URL pads with white, never crops", () => {
  const u = photoUrl("demo", "moba/slots/product-mortadella-main", { w: 800, ratio: "4:3" });
  assert.equal(u, "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_800,h_600,c_pad,b_white/moba/slots/product-mortadella-main");
});
test("crop only when asked; limit without ratio; plain original", () => {
  assert.match(photoUrl("demo", "a/slots/b", { w: 100, ratio: "1:1", allowCrop: true }), /c_fill,g_auto/);
  assert.match(photoUrl("demo", "a/slots/b", { w: 300 }), /w_300,c_limit\//);
  assert.equal(photoUrl("demo", "/a/slots/b"), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/a/slots/b");
  assert.throws(() => photoUrl("x/../y", "a"));
});
test("ratio helpers", () => {
  assert.equal(heightFor(1200, "16:9"), 675);
  assert.deepEqual(parseRatio("3:2"), [3, 2]);
  assert.throws(() => parseRatio("wide"));
  assert.equal(photoSrcset("demo", "a/slots/b", [400, 800], { ratio: "1:1" }).split(", ").length, 2);
});
test("slots.json checks", () => {
  assert.deepEqual(checkSlots(good), []);
  const f = loadSlots(good);
  assert.equal(getSlot(f, "moba/slots/home-hero").ratio, "16:9");
  assert.equal(slotsForPage(f, "/products/").length, 1);
  assert.ok(isAllowedSlot(f, "moba/slots/home-hero"));
  assert.ok(!isAllowedSlot(f, "moba/library/x"));
  const bad = { site: "moba", slots: [
    { id: "noob/slots/x", label: "x", page: "/", ratio: "4:3" },
    { id: "moba/slots/y", label: "", page: "y", ratio: "wide" },
    { id: "moba/slots/y", label: "y", page: "/", ratio: "1:1" }] };
  const p = checkSlots(bad).map((x) => x.problem);
  for (const s of ['id must start with "moba/slots/"', "label missing", "page must start with /", "ratio must look like 4:3", "duplicate id"]) assert.ok(p.includes(s), s);
  assert.throws(() => loadSlots(bad), /slots.json/);
});
test("library ids are confined to <site>/library/", () => {
  assert.ok(isLibraryId("moba", "moba/library/drive-abc"));
  assert.ok(!isLibraryId("moba", "moba/slots/home-hero"));
  assert.ok(!isLibraryId("moba", "moba/library/../slots/x"));
  assert.ok(!isLibraryId("moba", "noob/library/x"));
});
test("Cloudinary signature matches the documented example", () => {
  const sig = signParams({ eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510, api_key: "ignored", file: "ignored" }, "abcd");
  assert.equal(sig, "bfd09f95f331f558cbd1320e67aa8d488770583e");
});
test("context escaping and history codec", () => {
  assert.equal(contextString({ a: "x|y", b: "k=v", c: undefined }), "a=x\\|y|b=k\\=v");
  const h = [{ sourceId: "moba/library/a", assignedAt: "2026-12-04T10:00:00Z", assignedBy: "admin" }];
  assert.deepEqual(decodeHist(encodeHist(h)), h);
  assert.ok(!/[|=]/.test(encodeHist(h)));
  assert.deepEqual(decodeHist("garbage!!"), []);
  assert.equal(pushHist({ sourceId: "x", assignedAt: "t", assignedBy: "b", hist: [] }, Array(25).fill(h[0])).length, 20);
});
test("cloudinary url parse", () => {
  assert.deepEqual(parseCloudinaryUrl("cloudinary://123:abc@my-cloud"), { apiKey: "123", apiSecret: "abc", cloudName: "my-cloud" });
  assert.equal(parseCloudinaryUrl("nope"), null);
});
test("duplicate grouping by phash and sha1", () => {
  assert.equal(hamming("ffffffffffffffff", "fffffffffffffff0"), 4);
  const it = (id, source, ctx) => ({ id, thumb: "", full: "", tags: [], updatedAt: "", ctx: { source, ...ctx } });
  const g = groupDupes([it("a", "drive", { phash: "a1b2c3d4e5f60718" }), it("b", "instagram", { phash: "a1b2c3d4e5f60719" }), it("c", "upload", { phash: "0000000000000000" }), it("d", "local", { sha1: "s" }), it("e", "drive", { sha1: "s" })]);
  assert.equal(g.length, 2);
  assert.deepEqual(g[0].sources.sort(), ["drive", "instagram"]);
});
test("auth cookie: issue, verify, expiry, tamper, not-ready", () => {
  const a = makeAuth({ password: "pw", secret: "0123456789abcdef0123" });
  assert.ok(a.checkPassword("pw") && !a.checkPassword("PW"));
  const c = a.issue().split(";")[0];
  const req = (cookie) => new Request("https://x/", { headers: { cookie } });
  assert.ok(a.verify(req(c)));
  assert.ok(!a.verify(req(c.replace(/.$/, (m) => (m === "a" ? "b" : "a")))));
  assert.ok(!a.verify(req(c), Date.now() + 8 * 864e5));
  assert.ok(/HttpOnly/.test(a.issue()) && /SameSite=Strict/.test(a.issue()) && /Secure/.test(a.issue()));
  const n = makeAuth({ password: "pw", secret: "short" });
  assert.ok(!n.ready && !n.checkPassword("pw"));
});
