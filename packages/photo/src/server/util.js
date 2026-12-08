// @ts-check
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const HIST_MAX = 20;

export const nowIso = () => new Date().toISOString();

/** Cloudinary API signature: sorted k=v joined by &, plus the secret, SHA-1 hex. */
export function signParams(/** @type {Record<string, string|number|undefined>} */ params, /** @type {string} */ secret) {
  const skip = new Set(["file", "cloud_name", "resource_type", "api_key", "signature"]);
  const s = Object.keys(params)
    .filter((k) => !skip.has(k) && params[k] !== undefined && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(s + secret).digest("hex");
}

/** Context string for the Upload API: k=v|k=v with | and = escaped. */
export function contextString(/** @type {Record<string,string|undefined>} */ ctx) {
  const esc = (/** @type {string} */ v) => String(v).replace(/([|=\\])/g, "\\$1");
  return Object.entries(ctx).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${esc(String(v))}`).join("|");
}

/** History travels in one context value: base64url JSON (no | or = to escape). */
export function encodeHist(/** @type {any[]} */ hist) {
  return Buffer.from(JSON.stringify((hist || []).slice(0, HIST_MAX))).toString("base64url");
}
export function decodeHist(/** @type {string|undefined} */ s) {
  if (!s) return [];
  try { const v = JSON.parse(Buffer.from(s, "base64url").toString("utf8")); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** cloudinary://key:secret@cloud */
export function parseCloudinaryUrl(/** @type {string|undefined} */ u) {
  const m = /^cloudinary:\/\/([^:]+):([^@]+)@([a-z0-9_-]+)\/?$/i.exec(String(u || "").trim());
  if (!m) return null;
  return { apiKey: m[1], apiSecret: m[2], cloudName: m[3] };
}

export function sha1Hex(/** @type {Uint8Array|string} */ b) { return createHash("sha1").update(b).digest("hex"); }

export function hmac(/** @type {string} */ key, /** @type {string} */ msg) { return createHmac("sha256", key).update(msg).digest("base64url"); }

export function safeEqual(/** @type {string} */ a, /** @type {string} */ b) {
  const ha = createHash("sha256").update(String(a)).digest();
  const hb = createHash("sha256").update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function slugify(/** @type {string} */ s, max = 60) {
  return String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, max) || "x";
}

/** Push a new assignment onto history: previous current goes on top. */
export function pushHist(/** @type {any} */ prev, /** @type {any[]} */ hist) {
  const h = [...(hist || [])];
  if (prev && prev.sourceId) h.unshift({ sourceId: prev.sourceId, assignedAt: prev.assignedAt, assignedBy: prev.assignedBy });
  return h.slice(0, HIST_MAX);
}
