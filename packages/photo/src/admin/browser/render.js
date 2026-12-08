// Story renderer (browser canvas, 1080 x 1920). Port of the MOBA review-stories layouts A-D
// (make_stories.py v2). The photo is always framed whole: never cropped.
// drawStory(ctx, story, img|null, brand) draws at 1080x1920 logical size (scale the context first)
// and returns { photoRect: {x,y,w,h} } so a tap on the photo can open the library.
/* exported drawStory, loadStoryFonts, STORY_W, STORY_H */
const STORY_W = 1080, STORY_H = 1920;

async function loadStoryFonts(brand) {
  if (!document.fonts || !document.fonts.load) return;
  const fams = [`700 76px "${brand.serif}"`, `900 40px "${brand.sans}"`, `700 28px "${brand.sans}"`, `400 30px "${brand.sans}"`];
  try { await Promise.race([Promise.all(fams.map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 4000))]); } catch (e) { /* fall back to system fonts */ }
}

function drawStory(c, s, img, B) {
  const W = STORY_W, H = STORY_H;
  const f = s.fields || {};
  const serif = (px) => `700 ${px}px "${B.serif}", Georgia, serif`;
  const sans = (w, px) => `${w} ${px}px "${B.sans}", "Helvetica Neue", Arial, sans-serif`;
  const lay = s.template || "A";
  c.save();
  c.textBaseline = "top";
  c.fillStyle = lay === "C" ? B.tint : B.bg;
  c.fillRect(0, 0, W, H);

  const tl = (t, font) => { c.font = font; return c.measureText(t).width; };
  const text = (t, x, y, font, fill) => { c.font = font; c.fillStyle = fill; c.fillText(t, x, y); };
  function wrap(t, font, maxw) {
    c.font = font;
    const words = String(t || "").split(/\s+/).filter(Boolean), lines = [];
    let cur = "";
    for (const w of words) { const n = (cur + " " + w).trim(); if (c.measureText(n).width <= maxw) cur = n; else { if (cur) lines.push(cur); cur = w; } }
    if (cur) lines.push(cur);
    return lines;
  }
  function star(cx, cy, r, fill) {
    c.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 === 0 ? r : r * 0.42; const px = cx + rr * Math.cos(a), py = cy + rr * Math.sin(a); i ? c.lineTo(px, py) : c.moveTo(px, py); }
    c.closePath(); c.fillStyle = fill; c.fill();
  }
  function starsRow(x, y, r, n, alignW) {
    const gap = r * 2.5, total = gap * 4 + r * 2, x0 = alignW ? x + (alignW - total) / 2 : x;
    for (let i = 0; i < 5; i++) star(x0 + r + i * gap, y + r, r, i < n ? B.gold : B.line);
    return y + r * 2;
  }
  function wordmark(x, y, alignW) {
    const ring = 64, name = String(B.name || "").toLowerCase(), tw = tl(name, sans(900, 44));
    const total = ring + 16 + tw, x0 = alignW ? x + (alignW - total) / 2 : x;
    c.lineWidth = 5; c.strokeStyle = B.ink; c.beginPath(); c.arc(x0 + ring / 2, y + ring / 2, ring / 2 - 2.5, 0, Math.PI * 2); c.stroke();
    const L = (name[0] || "M").toUpperCase(), lw = tl(L, sans(900, 34));
    text(L, x0 + ring / 2 - lw / 2, y + ring / 2 - 20, sans(900, 34), B.ink);
    text(name, x0 + ring + 16, y + 2, sans(900, 44), B.ink);
    spaced(String(B.tagline || "").toUpperCase(), x0 + ring + 17, y + 50, sans(700, 15), B.mute, 1.5);
    return y + ring;
  }
  function spaced(t, x, y, font, fill, track = 2) { c.font = font; c.fillStyle = fill; for (const ch of t) { c.fillText(ch, x, y); x += c.measureText(ch).width + track; } return x; }
  const spacedLen = (t, font, track = 2) => { c.font = font; let w = 0; for (const ch of t) w += c.measureText(ch).width + track; return w; };
  function footer(x, y, alignW, size = 24, stacked = false) {
    const font = sans(700, size), r = size * 0.5, t1 = String(B.rating || ""), t2 = String(B.ratingLabel || "");
    if (!t1 && !t2) return y;
    if (stacked) {
      const w1 = spacedLen(t1, font); spaced(t1, x, y, font, B.ink); if (t1) star(x + w1 + r + 6, y + size * 0.62, r, B.gold);
      spaced(t2, x, y + size * 1.5, font, B.ink); return y + size * 2.6;
    }
    const total = spacedLen(t1, font) + 12 + r * 2 + 12 + spacedLen("· " + t2, font);
    const x0 = alignW ? x + (alignW - total) / 2 : x;
    const nx = spaced(t1, x0, y, font, B.ink); star(nx + 6 + r, y + size * 0.62, r, B.gold);
    spaced("· " + t2, nx + 12 + r * 2 + 6, y, font, B.ink); return y + size * 1.4;
  }
  function pill(x, y, w, h = 84) {
    const label = String(f.cta || ""); if (!label) return y;
    c.fillStyle = B.button; c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, h / 2) : c.rect(x, y, w, h); c.fill();
    const font = sans(900, w > 400 ? 32 : 28), tw = tl(label, font);
    text(label, x + (w - tw) / 2, y + h / 2 - (w > 400 ? 18 : 16), font, B.buttonInk); return y + h;
  }
  let photoRect = null;
  /** Whole photo scaled into w x h with a white frame; rot in degrees (PIL sign: + = counter-clockwise). */
  function framed(x, y, w, h, border = 16, rot = 0, bottomExtra = 0, shadow = true) {
    let pw, ph;
    if (img) { const sc = Math.min(w / img.naturalWidth, h / img.naturalHeight); pw = Math.round(img.naturalWidth * sc); ph = Math.round(img.naturalHeight * sc); }
    else { pw = Math.round(w * 0.86); ph = Math.round(h * 0.8); }
    const fw = pw + 2 * border, fh = ph + 2 * border + bottomExtra;
    const cx = x + fw / 2, cy = y + fh / 2, a = -rot * Math.PI / 180;
    c.save(); c.translate(cx, cy); c.rotate(a);
    if (shadow) { c.shadowColor = "rgba(60,40,20,0.28)"; c.shadowBlur = 44; c.shadowOffsetY = 12; }
    c.fillStyle = "#ffffff"; c.fillRect(-fw / 2, -fh / 2, fw, fh);
    c.shadowColor = "transparent"; c.shadowBlur = 0; c.shadowOffsetY = 0;
    if (img) c.drawImage(img, -fw / 2 + border, -fh / 2 + border, pw, ph);
    else {
      c.fillStyle = "#f4efe7"; c.fillRect(-fw / 2 + border, -fh / 2 + border, pw, ph);
      c.setLineDash([18, 14]); c.lineWidth = 4; c.strokeStyle = B.mute; c.strokeRect(-fw / 2 + border + 10, -fh / 2 + border + 10, pw - 20, ph - 20); c.setLineDash([]);
      const t = "Tap to choose a photo", font = sans(700, 34); c.font = font; c.fillStyle = B.mute; c.fillText(t, -c.measureText(t).width / 2, -fh / 2 + border + ph / 2 - 18);
    }
    c.lineWidth = 2; c.strokeStyle = B.line; c.strokeRect(-fw / 2 + 1, -fh / 2 + 1, fw - 2, fh - 2);
    c.restore();
    const cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a)), bw = fw * cos + fh * sin, bh = fw * sin + fh * cos;
    photoRect = { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
    return [cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2];
  }
  function textBlock(x, y, w, ymax, align, starsR = 26, hlMax = 76) {
    const hl = f.headline || "", sup = f.support || "", credit = (f.credit || "").toUpperCase(), nStars = f.stars ?? 5;
    let hs = hlMax, ss, hlL, spL, crL;
    for (hs = hlMax; hs > 38; hs -= 2) {
      ss = Math.max(30, Math.round(hs * 0.5));
      hlL = wrap(hl, serif(hs), w); spL = wrap(sup, sans(400, ss), w); crL = wrap(credit, sans(700, 28), w);
      const tot = (nStars ? starsR * 2 + 30 : 0) + hlL.length * hs * 1.16 + 26 + spL.length * ss * 1.38 + 28 + crL.length * 40;
      if (y + tot <= ymax) break;
    }
    let cy = y;
    if (nStars) { starsRow(x, cy, starsR, nStars, align === "c" ? w : 0); cy += starsR * 2 + 30; }
    const line = (t, font, fill) => { const tw = tl(t, font); text(t, align === "c" ? x + (w - tw) / 2 : x, cy, font, fill); };
    for (const t of hlL) { line(t, serif(hs), B.ink); cy += hs * 1.16; }
    cy += 26;
    for (const t of spL) { line(t, sans(400, ss), B.mute); cy += ss * 1.38; }
    cy += 28;
    for (const t of crL) { line(t, sans(700, 28), B.accent); cy += 40; }
    return cy;
  }

  if (lay === "A") {
    wordmark(0, 236, W);
    const pb = framed((W - 460) / 2, 340, 440, 600, 14);
    textBlock(100, pb[3] + 50, W - 200, 1460, "c");
    footer(0, 1500, W); pill((W - 560) / 2, 1560, 560);
  } else if (lay === "B") {
    wordmark(90, 236);
    const yb = textBlock(90, 370, W - 180, 900, "l");
    const py = Math.min(yb + 60, 1670 - 740);
    framed(90, py, 500, 700, 14);
    footer(640, py + 160, 0, 26, true); pill(640, py + 300, 350, 84);
  } else if (lay === "C") {
    wordmark(0, 236, W);
    const pb = framed((W - 440) / 2, 350, 420, 560, 18, -3, 54);
    textBlock(100, pb[3] + 40, W - 200, 1460, "c");
    footer(0, 1500, W); pill((W - 560) / 2, 1560, 560);
  } else {
    wordmark(90, 236);
    text("“", 86, 330, serif(200), B.accent);
    const yb = textBlock(90, 440, W - 180, 930, "l", 26, 70);
    const w = 440, h = 640, y = Math.min(yb + 60, 1670 - 700);
    let pw = Math.round(w * 0.86) + 28, ph = Math.round(h * 0.8) + 28;
    if (img) { const sc = Math.min(w / img.naturalWidth, h / img.naturalHeight); pw = Math.round(img.naturalWidth * sc) + 28; ph = Math.round(img.naturalHeight * sc) + 28; }
    const px = 1000 - pw;
    c.fillStyle = B.accent; c.fillRect(px + 24, y + 24, pw, ph);
    framed(px, y, w, h, 14, 0, 0, false);
    footer(90, y + 160, 0, 26, true); pill(90, y + 300, 380, 84);
  }
  c.restore();
  return { photoRect };
}
