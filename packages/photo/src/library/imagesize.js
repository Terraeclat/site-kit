// @ts-check
// Width/height from the first bytes of a JPEG, PNG, GIF or WebP file (no dependency). Returns null when unknown.
export function imageSize(/** @type {Uint8Array} */ b) {
  if (b.length < 24) return null;
  const u16 = (/** @type {number} */ i) => (b[i] << 8) | b[i + 1];
  const l16 = (/** @type {number} */ i) => b[i] | (b[i + 1] << 8);
  const u32 = (/** @type {number} */ i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32(16), height: u32(20) };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: l16(6), height: l16(8) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: u16(i + 5), width: u16(i + 7) };
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
      i += 2 + u16(i + 2);
    }
    return null;
  }
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3], b[8], b[9], b[10], b[11]);
  if (tag === "RIFFWEBP" || (tag.startsWith("RIFF") && tag.endsWith("WEBP"))) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === "VP8X") return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === "VP8 ") return { width: l16(26) & 0x3fff, height: l16(28) & 0x3fff };
    if (kind === "VP8L") { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { width: 1 + (v & 0x3fff), height: 1 + ((v >>> 14) & 0x3fff) }; }
  }
  return null;
}

export function orientationOf(/** @type {number|undefined} */ w, /** @type {number|undefined} */ h) {
  if (!w || !h) return undefined;
  const r = w / h;
  return r > 1.05 ? "landscape" : r < 0.95 ? "portrait" : "square";
}
