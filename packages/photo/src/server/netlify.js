// @ts-check
// Netlify Functions (v2) wrappers. In a site repo:
//
//   netlify/functions/photos.mts
//     import slots from "../../photos/slots.json" with { type: "json" };
//     import { photoAdmin } from "@site-kit/photo/netlify";
//     export default photoAdmin({ slots });
//     export const config = { path: ["/admin/photos", "/api/photos/*"] };
//
//   netlify/functions/photos-import.mts   (daily: new Instagram posts, changed Drive files)
//     import slots from "../../photos/slots.json" with { type: "json" };
//     import { photoImport } from "@site-kit/photo/netlify";
//     export default photoImport({ slots });
//     export const config = { schedule: "@daily" };
//
// Env (Netlify site settings, never in the repo): CLOUDINARY_URL, PHOTO_ADMIN_PASSWORD,
// PHOTO_ADMIN_SECRET, optional PHOTO_OWNER_NAME, PEXELS_API_KEY (stock search), and per importer: GOOGLE_API_KEY + PHOTO_DRIVE_FOLDER_ID, PHOTO_IG_TOKEN,
// PHOTO_META_CATALOG_ID + PHOTO_META_TOKEN.
import { loadSlots } from "../slots.js";
import { CloudinaryStore } from "./cloudinary-store.js";
import { makeAuth } from "./auth.js";
import { createHandler } from "./handler.js";
import { runImport } from "./importers/index.js";
import { parseCloudinaryUrl } from "./util.js";
import { blobDocs } from "./docs.js";

function env() { return /** @type {Record<string,string|undefined>} */ (process.env); }

function storeFor(/** @type {any} */ slots, e = env()) {
  const c = parseCloudinaryUrl(e.CLOUDINARY_URL);
  if (!c) throw new Error("CLOUDINARY_URL is not set (cloudinary://key:secret@cloud)");
  return new CloudinaryStore({ ...c, site: slots.site });
}

/** @param {{slots: unknown}} o */
export function photoAdmin(o) {
  const slots = loadSlots(o.slots);
  /** @type {any} */ let handler = null;
  return async (/** @type {Request} */ req) => {
    if (!handler) {
      const e = env();
      let store;
      try { store = storeFor(slots, e); } catch (err) {
        return new Response(JSON.stringify({ error: /** @type {Error} */ (err).message }), { status: 503, headers: { "content-type": "application/json" } });
      }
      // Netlify synchronous functions stop at about 10-26 s: import in small batches online;
      // the big first import runs offline (`site-kit-photo import`).
      const docs = await blobDocs(`photo-studio-${slots.site}`);
      handler = createHandler({ store, slots, docs, env: e, mode: "online", secret: e.PHOTO_ADMIN_SECRET, ownerName: e.PHOTO_OWNER_NAME || "Owner", auth: makeAuth({ password: e.PHOTO_ADMIN_PASSWORD, secret: e.PHOTO_ADMIN_SECRET }), importLimits: { maxItems: 15, deadlineMs: 8000 } });
    }
    return handler(req);
  };
}

/** Scheduled import (no request body; runs on published deploys only). */
export function photoImport(/** @type {{slots: unknown}} */ o) {
  const slots = loadSlots(o.slots);
  return async () => {
    const docs = await blobDocs(`photo-studio-${slots.site}`);
    const sources = (await docs.get("config/sources"))?.list || [];
    const driveFolders = sources.filter((/** @type {any} */ s) => s.active !== false && s.folderId).map((/** @type {any} */ s) => s.folderId);
    const rep = await runImport(storeFor(slots), { env: env(), maxItems: 40, deadlineMs: 25000, extra: { driveFolders } });
    console.log("photo import", JSON.stringify(rep));
    return new Response(JSON.stringify(rep), { headers: { "content-type": "application/json" } });
  };
}
