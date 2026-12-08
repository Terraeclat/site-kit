// @ts-check
// Small document store for the Studio (stories, requests, sources, people, jobs).
// Online: Netlify Blobs (built into Netlify, no extra account). Offline: JSON files in photos/studio/.
// Tests and the phone demo: memory (optionally mirrored to localStorage).
// Keys look like "stories/st-abc123". Values are plain JSON objects.

/** @typedef {{get(key:string):Promise<any>, put(key:string, v:any):Promise<void>, list(prefix:string):Promise<string[]>}} Docs */

/** @returns {Docs} */
export function memoryDocs(/** @type {Record<string, any>} */ seed = {}, /** @type {((all:Record<string,any>)=>void)|undefined} */ onChange = undefined) {
  const m = new Map(Object.entries(seed));
  const save = () => { if (onChange) onChange(Object.fromEntries(m)); };
  return {
    async get(k) { const v = m.get(k); return v === undefined ? null : structuredClone(v); },
    async put(k, v) { m.set(k, structuredClone(v)); save(); },
    async list(p) { return [...m.keys()].filter((k) => k.startsWith(p)).sort(); },
  };
}

/** Files under photos/studio/<key>.json (Node only). */
export async function fileDocs(/** @type {string} */ dir) {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const fileOf = (/** @type {string} */ k) => {
    if (!/^[a-z0-9/_-]+$/i.test(k) || k.includes("..")) throw new Error("bad key");
    return path.join(dir, k + ".json");
  };
  return {
    async get(k) { try { return JSON.parse(await fs.readFile(fileOf(k), "utf8")); } catch { return null; } },
    async put(k, v) {
      const f = fileOf(k);
      await fs.mkdir(path.dirname(f), { recursive: true });
      await fs.writeFile(f + ".tmp", JSON.stringify(v, null, 2) + "\n");
      await fs.rename(f + ".tmp", f);
    },
    async list(p) {
      const d = path.join(dir, p.replace(/\/[^/]*$/, ""));
      const pre = p.split("/").pop() || "";
      try {
        const names = await fs.readdir(d);
        return names.filter((n) => n.endsWith(".json") && n.startsWith(pre)).map((n) => path.posix.join(p.replace(/\/[^/]*$/, ""), n.slice(0, -5))).sort();
      } catch { return []; }
    },
  };
}

/** Netlify Blobs store (inside a Netlify Function). */
export async function blobDocs(/** @type {string} */ name) {
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name, consistency: "strong" });
  return {
    async get(k) { return (await s.get(k, { type: "json" })) ?? null; },
    async put(k, v) { await s.setJSON(k, v); },
    async list(p) { const r = await s.list({ prefix: p }); return r.blobs.map((b) => b.key).sort(); },
  };
}
