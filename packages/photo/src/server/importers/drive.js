// @ts-check
// Google Drive folder (e.g. the catalogue folder MOBA shared).
// Env: PHOTO_DRIVE_FOLDER_ID (one or more, comma-separated) + GOOGLE_API_KEY (Drive API enabled).
// Works for folders shared "anyone with the link" (the key reads public files only). Sub-folders are
// walked one level per folder found (max depth 4). Change detection: md5Checksum, else modifiedTime.

/** @type {import("./index.js").Importer} */
export const drive = {
  name: "drive",
  label: "Google Drive",
  configured: (env, extra) => !!(env.GOOGLE_API_KEY && (env.PHOTO_DRIVE_FOLDER_ID || extra?.driveFolders?.length)),
  async list(env, f, extra) {
    const key = String(env.GOOGLE_API_KEY);
    /** @type {import("./index.js").SourcePhoto[]} */
    const out = [];
    const roots = extra?.driveFolders?.length ? extra.driveFolders : String(env.PHOTO_DRIVE_FOLDER_ID || "").split(",");
    /** @type {{id:string, depth:number, path:string, root:string}[]} */
    const queue = [...new Set(roots.map((/** @type {string} */ s) => s.trim()).filter(Boolean))].map((id) => ({ id, depth: 0, path: "", root: id }));
    while (queue.length) {
      const folder = /** @type {{id:string, depth:number, path:string, root:string}} */ (queue.shift());
      let pageToken = "";
      do {
        const q = `'${folder.id.replace(/'/g, "")}' in parents and trashed = false`;
        const u = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent("nextPageToken,files(id,name,mimeType,modifiedTime,md5Checksum)")}&pageSize=1000&key=${encodeURIComponent(key)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
        const r = await f(u);
        const j = await r.json();
        if (!r.ok) throw new Error(`Drive list ${r.status}: ${j?.error?.message || ""}`);
        for (const x of j.files || []) {
          if (x.mimeType === "application/vnd.google-apps.folder") { if (folder.depth < 4) queue.push({ id: x.id, depth: folder.depth + 1, path: `${folder.path}${x.name}/`, root: folder.root }); continue; }
          if (!String(x.mimeType).startsWith("image/")) continue;
          out.push({
            sourceId: x.id,
            url: `https://www.googleapis.com/drive/v3/files/${x.id}?alt=media&key=${encodeURIComponent(key)}`,
            updatedAt: x.md5Checksum || x.modifiedTime || "",
            caption: `${folder.path}${x.name}`,
            sourceUrl: `https://drive.google.com/file/d/${x.id}/view`,
            filename: x.name,
            folder: folder.root,
          });
        }
        pageToken = j.nextPageToken || "";
      } while (pageToken);
    }
    return out;
  },
};
