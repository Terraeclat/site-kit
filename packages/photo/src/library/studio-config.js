// @ts-check
// Reader/validator for photos/studio.json (written by the photo-sourcer settings page or studio_json.py).
// Never holds secrets; paths are project-relative labels (no drive letters, no "..").
import { promises as fs } from "node:fs";
import path from "node:path";
import { SITE_RE } from "../slots.js";

/** @returns {string[]} problems (empty = valid) */
export function checkStudioConfig(/** @type {any} */ c) {
  /** @type {string[]} */ const out = [];
  if (!c || typeof c !== "object") return ["studio.json is not an object"];
  if (c.schema !== 1) out.push("schema must be 1");
  if (typeof c.site !== "string" || !SITE_RE.test(c.site)) out.push("site must be a lower-case slug");
  if (c.cloudName !== undefined && !/^[a-z0-9_-]*$/i.test(String(c.cloudName))) out.push("cloudName looks wrong");
  if (c.tagger !== undefined && !["chat", "api"].includes(c.tagger)) out.push("tagger must be chat or api");
  if (c.galleryDirs !== undefined && !Array.isArray(c.galleryDirs)) out.push("galleryDirs must be a list");
  for (const d of c.galleryDirs || []) if (typeof d !== "string" || /^[A-Za-z]:|^[\\/]/.test(d) || d.includes("..") || d.includes("\\")) out.push(`galleryDirs entry "${d}" must be a project-relative label (forward slashes, no drive letter)`);
  for (const k of ["catalogFile", "taxonomyFile"]) if (c[k] && (/^[A-Za-z]:|^[\\/]/.test(c[k]) || String(c[k]).includes(".."))) out.push(`${k} must be a relative path`);
  if (c.versionPrefix !== undefined && !/^v\d+$/.test(c.versionPrefix)) out.push("versionPrefix must look like v2");
  const text = JSON.stringify(c);
  if (/(api[_-]?key|secret|token|password|cloudinary:\/\/)/i.test(text)) out.push("studio.json must not hold keys or secrets");
  return out;
}

/** Load <root>/photos/studio.json; null when absent (Studio then falls back to env as before). */
export async function loadStudioConfig(/** @type {string} */ root) {
  let raw;
  try { raw = await fs.readFile(path.join(root, "photos", "studio.json"), "utf8"); } catch { return null; }
  const c = JSON.parse(raw.replace(/\u0000/g, ""));
  const p = checkStudioConfig(c);
  if (p.length) throw new Error("photos/studio.json: " + p.join("; "));
  return { catalogFile: "catalog.json", taxonomyFile: "photos/index/taxonomy.json", tagger: "chat", galleryDirs: [], ...c };
}
