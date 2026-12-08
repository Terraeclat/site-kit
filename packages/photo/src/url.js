// @ts-check
// Cloudinary delivery URLs for slot photos. No SDK, no secrets.
// Default = fit inside the box and pad with white (c_pad,b_white): a product photo is never cropped.

/** @param {string} r @returns {[number, number]} */
export function parseRatio(r) {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(String(r ?? "").trim());
  if (!m) throw new Error(`bad ratio "${r}" (use "4:3")`);
  const a = Number(m[1]), b = Number(m[2]);
  if (!(a > 0 && b > 0)) throw new Error(`bad ratio "${r}"`);
  return [a, b];
}

/** @param {number} w @param {string} ratio */
export function heightFor(w, ratio) {
  const [a, b] = parseRatio(ratio);
  return Math.round((w * b) / a);
}

/** @param {string} publicId */
export function encodeId(publicId) {
  return String(publicId).replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
}

/**
 * @param {string} cloudName
 * @param {string} publicId
 * @param {import("./types").PhotoUrlOptions} [opts]
 */
export function photoUrl(cloudName, publicId, opts = {}) {
  if (!/^[a-z0-9_-]+$/i.test(cloudName)) throw new Error("bad cloud name");
  const { w, ratio, background = "white", quality = "auto", allowCrop = false } = opts;
  const t = ["f_auto", `q_${quality}`];
  if (w) {
    t.push(`w_${Math.round(w)}`);
    if (ratio) t.push(`h_${heightFor(w, ratio)}`);
    if (ratio && allowCrop) t.push("c_fill", "g_auto");
    else if (ratio) t.push("c_pad", `b_${background}`);
    else t.push("c_limit");
  }
  // Version-free path: an assign overwrites the slot with invalidate=true, so the URL never changes.
  return `https://res.cloudinary.com/${cloudName}/image/upload/${t.join(",")}/${encodeId(publicId)}`;
}

/**
 * @param {string} cloudName @param {string} publicId @param {number[]} widths
 * @param {Omit<import("./types").PhotoUrlOptions, "w">} [opts]
 */
export function photoSrcset(cloudName, publicId, widths, opts = {}) {
  return widths.map((w) => `${photoUrl(cloudName, publicId, { ...opts, w })} ${w}w`).join(", ");
}

/** Original file, no transformation (used to copy a library photo onto a slot). */
export function originalUrl(cloudName, publicId) {
  return `https://res.cloudinary.com/${cloudName}/image/upload/${encodeId(publicId)}`;
}
