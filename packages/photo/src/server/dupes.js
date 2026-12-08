// @ts-check
// Same photo in several places (Drive + Instagram + upload ...): group library items whose
// perceptual hashes (Cloudinary phash, 64-bit hex) are within `maxDist` bits, or whose sha1 match.

export function hamming(/** @type {string} */ a, /** @type {string} */ b) {
  try {
    let x = BigInt("0x" + a) ^ BigInt("0x" + b), n = 0;
    while (x) { n += Number(x & 1n); x >>= 1n; }
    return n;
  } catch { return 64; }
}

/** @param {import("../types").LibraryItem[]} items @returns {{ids:string[], sources:string[]}[]} */
export function groupDupes(items, maxDist = 6) {
  const parent = items.map((_, i) => i);
  const find = (/** @type {number} */ i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i].ctx || {}, b = items[j].ctx || {};
      const same = (a.sha1 && a.sha1 === b.sha1) || (a.phash && b.phash && hamming(a.phash, b.phash) <= maxDist);
      if (same) parent[find(i)] = find(j);
    }
  }
  /** @type {Map<number, number[]>} */
  const g = new Map();
  items.forEach((_, i) => { const r = find(i); g.set(r, [...(g.get(r) || []), i]); });
  return [...g.values()].filter((v) => v.length > 1).map((v) => ({
    ids: v.map((i) => items[i].id),
    sources: [...new Set(v.map((i) => items[i].ctx?.source || "unknown"))],
  }));
}
