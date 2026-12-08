#!/usr/bin/env node
// @ts-check
// site-kit-photo — the offline half of the photo tool. Run inside a site repo.
//   init  --site <slug>      create photos/slots.json, photos/.gitignore, the 2 Netlify function files (never overwrites)
//   check                    validate photos/slots.json
//   dev   [--port 4747] [--offline]
//                            local admin at http://127.0.0.1:4747/admin/photos (no password; localhost only).
//                            With CLOUDINARY_URL set and online: sync at start, after every change, and every 60 s.
//   sync  [--download]       two-way sync photos/ <-> Cloudinary (newer wins, tie = online; nothing deleted)
//   pull | push              sync, reported as one direction (same rules)
//   import [--source drive|instagram|catalog] [--local]
//                            run catalogue importers (to Cloudinary when CLOUDINARY_URL is set, else into photos/)
//   ig-refresh               print a refreshed Instagram token (put it in .env and in Netlify)
// Studio (for Claude's routine; online when PHOTO_SITE_URL + PHOTO_TOKEN are set, else the local copy):
//   jobs                     list jobs waiting for Claude (JSON)
//   job-done <id> <result>   mark a job done with a one-line result
//   stories [--status s]     list stories (JSON)
//   story-add <file.json>    add draft stories (one object or an array: fields, template, photo, source)
//   export                   save everything (stories, requests, sources) to photos/studio-export.json
// Settings come from the environment or a git-ignored .env file in the repo root.
import http from "node:http";
import { promises as fs, readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { loadSlots, checkSlots } from "../src/slots.js";
import { LocalStore } from "../src/server/local-store.js";
import { CloudinaryStore } from "../src/server/cloudinary-store.js";
import { syncStores } from "../src/server/sync.js";
import { createHandler } from "../src/server/handler.js";
import { makeAuth } from "../src/server/auth.js";
import { runImport } from "../src/server/importers/index.js";
import { refreshInstagramToken } from "../src/server/importers/instagram.js";
import { parseCloudinaryUrl } from "../src/server/util.js";
import { fileDocs } from "../src/server/docs.js";

const argv = process.argv.slice(2);
const cmd = argv[0] || "help";
const flag = (/** @type {string} */ n) => argv.includes(`--${n}`);
const opt = (/** @type {string} */ n, /** @type {string} */ d = "") => { const i = argv.indexOf(`--${n}`); return i > -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const root = path.resolve(opt("root", process.cwd()));
const dir = path.join(root, "photos");

function loadEnv() {
  /** @type {Record<string,string|undefined>} */
  const env = { ...process.env };
  const f = path.join(root, ".env");
  if (existsSync(f)) for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

async function readSlots() {
  const raw = await fs.readFile(path.join(dir, "slots.json"), "utf8").catch(() => { throw new Error("photos/slots.json not found: run `site-kit-photo init --site <slug>` first"); });
  return loadSlots(JSON.parse(raw.replace(/\u0000/g, "")));
}

function stores(/** @type {any} */ slots, /** @type {any} */ env) {
  const c = parseCloudinaryUrl(env.CLOUDINARY_URL);
  const local = new LocalStore({ dir, site: slots.site, cloudName: c?.cloudName });
  const remote = c ? new CloudinaryStore({ ...c, site: slots.site }) : null;
  return { local, remote };
}

function printRep(/** @type {any} */ r) {
  console.log(`items: ${r.pushedItems} up, ${r.pulledItems} down, ${r.indexedItems} indexed · slots: ${r.pushedSlots} up, ${r.pulledSlots} down`);
  for (const c of r.conflicts) console.log("conflict:", c);
  for (const e of r.errors) console.log("error:", e);
}

const STARTER = (/** @type {string} */ site) => JSON.stringify({ site, slots: [
  { id: `${site}/slots/home-hero`, label: "Home: hero", page: "/", ratio: "16:9", required: true },
  { id: `${site}/slots/about-team`, label: "About: team photo", page: "/about/", ratio: "4:3" },
] }, null, 2) + "\n";

const FN_ADMIN = `import slots from "../../photos/slots.json" with { type: "json" };
import { photoAdmin } from "@site-kit/photo/netlify";
export default photoAdmin({ slots });
export const config = { path: ["/admin/photos", "/api/photos/*"] };
`;
const FN_IMPORT = `import slots from "../../photos/slots.json" with { type: "json" };
import { photoImport } from "@site-kit/photo/netlify";
export default photoImport({ slots });
export const config = { schedule: "@daily" };
`;

async function writeNew(/** @type {string} */ p, /** @type {string} */ s) {
  if (existsSync(p)) { console.log("kept (exists):", path.relative(root, p)); return; }
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, s);
  console.log("created:", path.relative(root, p));
}

async function main() {
  const env = loadEnv();
  if (cmd === "init") {
    const site = opt("site");
    if (!/^[a-z0-9-]+$/.test(site)) throw new Error("--site <slug> needed (lower-case letters, digits, -)");
    await writeNew(path.join(dir, "slots.json"), STARTER(site));
    await writeNew(path.join(dir, ".gitignore"), "library/\nstate.json.tmp\nstudio/renders/\nstudio-export.json\n");
    await writeNew(path.join(root, "netlify/functions/photos.mts"), FN_ADMIN);
    await writeNew(path.join(root, "netlify/functions/photos-import.mts"), FN_IMPORT);
    console.log(`\nNext: edit photos/slots.json, then set in Netlify (Site settings → Environment variables):\n  CLOUDINARY_URL, PHOTO_ADMIN_PASSWORD, PHOTO_ADMIN_SECRET (32+ random chars)\n  optional: GOOGLE_API_KEY + PHOTO_DRIVE_FOLDER_ID, PHOTO_IG_TOKEN, PHOTO_META_CATALOG_ID + PHOTO_META_TOKEN\nLocally the same keys go in .env (git-ignored).`);
    return;
  }
  if (cmd === "check") {
    const raw = JSON.parse(await fs.readFile(path.join(dir, "slots.json"), "utf8"));
    const p = checkSlots(raw);
    if (p.length) { for (const x of p) console.log(`[${x.index}] ${x.id || ""} ${x.problem}`); process.exitCode = 1; }
    else console.log(`ok: ${raw.slots.length} slots for ${raw.site}`);
    return;
  }
  if (cmd === "ig-refresh") {
    if (!env.PHOTO_IG_TOKEN) throw new Error("PHOTO_IG_TOKEN not set");
    const r = await refreshInstagramToken(env.PHOTO_IG_TOKEN);
    console.log(`new token (valid ~${Math.round(r.expiresIn / 86400)} days):\n${r.token}`);
    return;
  }
  const slots = await readSlots();
  const { local, remote } = stores(slots, env);

  if (["sync", "pull", "push"].includes(cmd)) {
    if (!remote) throw new Error("CLOUDINARY_URL not set: nothing to sync with");
    printRep(await syncStores(local, remote, { download: flag("download"), slotIds: slots.slots.map((s) => s.id), log: flag("verbose") ? console.log : undefined }));
    return;
  }
  if (cmd === "import") {
    const target = remote && !flag("local") ? remote : local;
    const rep = await runImport(target, { env, only: opt("source") || undefined });
    console.log(JSON.stringify(rep, null, 2));
    if (target === remote) console.log("Imported online. Run `site-kit-photo sync` to mirror into photos/.");
    return;
  }
  if (["jobs", "job-done", "stories", "story-add", "export"].includes(cmd)) {
    const call = await apiClient(env, slots, local);
    let r;
    if (cmd === "jobs") r = (await call("GET", "/jobs")).jobs.filter((/** @type {any} */ j) => j.status === "queued");
    if (cmd === "job-done") r = await call("POST", `/jobs/${argv[1]}/done`, { result: argv.slice(2).join(" ") });
    if (cmd === "stories") { r = (await call("GET", "/stories")).stories; const st = opt("status"); if (st) r = r.filter((/** @type {any} */ s) => s.status === st); r = r.map((/** @type {any} */ s) => ({ id: s.id, status: s.status, title: s.title, template: s.template, photo: s.photo, fields: s.fields, comments: s.comments })); }
    if (cmd === "story-add") { const list = [].concat(JSON.parse(readFileSync(path.resolve(argv[1]), "utf8"))); r = []; for (const s of list) r.push((await call("POST", "/stories", s)).story.id); }
    if (cmd === "export") { r = await call("GET", "/export"); await fs.writeFile(path.join(dir, "studio-export.json"), JSON.stringify(r, null, 2)); r = `saved photos/studio-export.json (${Object.keys(r.docs).length} docs)`; }
    console.log(typeof r === "string" ? r : JSON.stringify(r, null, 2));
    return;
  }
  if (cmd === "dev") {
    const port = Number(opt("port", "4747"));
    const online = remote && !flag("offline");
    let syncing = Promise.resolve();
    const doSync = () => (syncing = syncing.then(async () => {
      if (!online) return;
      try { const r = await syncStores(local, /** @type {any} */ (remote), { slotIds: slots.slots.map((s) => s.id) }); if (r.pushedItems + r.pulledItems + r.pushedSlots + r.pulledSlots + r.indexedItems) printRep(r); for (const e of r.errors) console.log("sync error:", e); }
      catch (e) { console.log("offline? sync skipped:", /** @type {Error} */ (e).message); }
    }));
    await local.scanInbox();
    if (online) { console.log("syncing with Cloudinary…"); await doSync(); }
    const docs = await fileDocs(path.join(dir, "studio"));
    const handle = createHandler({ store: local, slots, env, docs, secret: env.PHOTO_ADMIN_SECRET || "local-only-secret-not-for-live-use", mode: "offline", ownerName: env.PHOTO_OWNER_NAME || "You", auth: makeAuth({ disabled: true, secure: false }), afterWrite: doSync, readFile: (p) => fs.readFile(p) });
    const server = http.createServer(async (req, res) => {
      try {
        const chunks = []; for await (const c of req) chunks.push(c);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        const r = await handle(new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: /** @type {any} */ (req.headers), body: ["GET", "HEAD"].includes(String(req.method)) ? undefined : body, duplex: "half" }));
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) { res.writeHead(500); res.end(String(/** @type {Error} */ (e).message)); }
    });
    server.listen(port, "127.0.0.1", () => console.log(`photo admin (${online ? "local + live sync" : "offline"}): http://127.0.0.1:${port}/admin/photos`));
    if (online) setInterval(doSync, 60_000).unref();
    return;
  }
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(2, 22).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
}

/** Studio API: the live site (PHOTO_SITE_URL + PHOTO_TOKEN, e.g. Claude's routine) or the local copy. */
async function apiClient(/** @type {any} */ env, /** @type {any} */ slots, /** @type {any} */ local) {
  if (env.PHOTO_SITE_URL && env.PHOTO_TOKEN) {
    const base = String(env.PHOTO_SITE_URL).replace(/\/+$/, "");
    return async (/** @type {string} */ method, /** @type {string} */ p, /** @type {any} */ body) => {
      const r = await fetch(`${base}/api/photos${p}`, { method, headers: { authorization: `Bearer ${env.PHOTO_TOKEN}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j;
    };
  }
  const docs = await fileDocs(path.join(dir, "studio"));
  const handle = createHandler({ store: local, slots, env, docs, mode: "offline", ownerName: "Claude (local)", auth: makeAuth({ disabled: true, secure: false }) });
  return async (/** @type {string} */ method, /** @type {string} */ p, /** @type {any} */ body) => {
    const r = await handle(new Request(`http://127.0.0.1/api/photos${p}`, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }));
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j;
  };
}

main().catch((e) => { console.error("error:", e.message); process.exitCode = 1; });
