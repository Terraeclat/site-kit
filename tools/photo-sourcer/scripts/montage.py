#!/usr/bin/env python3
"""Build a labelled montage of catalogue thumbnails so an agent can vision-tag
MANY photos per image read (≈12 per montage instead of 1 read each).

  python montage.py --catalog catalog.json --folder "<dir>" --out montage.jpg \
        --start 0 --count 12 [--cols 3 --cell 360 --only-unenriched]

Each cell is labelled with the photo's catalogue INDEX so the agent can map its
tags straight back with apply (a {index: {...}} dict). Reusable for any catalogue.
"""
import argparse, json, os
from PIL import Image, ImageDraw, ImageFont

def font(sz):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if os.path.exists(p):
            return ImageFont.truetype(p, sz)
    return ImageFont.load_default()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", required=True); ap.add_argument("--folder", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--start", type=int, default=0); ap.add_argument("--count", type=int, default=12)
    ap.add_argument("--cols", type=int, default=3); ap.add_argument("--cell", type=int, default=360)
    ap.add_argument("--only-unenriched", action="store_true")
    a = ap.parse_args()
    cat = json.load(open(a.catalog, encoding="utf-8"))
    photos = cat["photos"]
    idxs = [i for i in range(len(photos)) if not (a.only_unenriched and photos[i].get("enriched"))]
    batch = idxs[a.start:a.start + a.count]
    if not batch:
        print(json.dumps({"indices": [], "note": "nothing to do"})); return
    cols = a.cols; rows = (len(batch) + cols - 1) // cols
    cw = a.cell; ch = a.cell + 26  # room for label bar
    pad = 6
    W = cols * cw + pad * (cols + 1); H = rows * ch + pad * (rows + 1)
    canvas = Image.new("RGB", (W, H), (24, 22, 18)); d = ImageDraw.Draw(canvas); f = font(20)
    for n, gi in enumerate(batch):
        r, c = divmod(n, cols)
        x = pad + c * (cw + pad); y = pad + r * (ch + pad)
        d.rectangle([x, y, x + cw, y + 24], fill=(196, 154, 46))
        d.text((x + 6, y + 2), f"#{gi}", fill=(26, 24, 20), font=f)
        try:
            im = Image.open(os.path.join(a.folder, photos[gi]["file"])).convert("RGB")
            w, h = im.size; sc = min(cw / w, (ch - 26) / h); im = im.resize((int(w * sc), int(h * sc)))
            canvas.paste(im, (x + (cw - im.width) // 2, y + 24 + ((ch - 26) - im.height) // 2))
        except Exception as e:
            d.text((x + 6, y + 30), f"err {e}"[:30], fill=(240, 120, 120), font=f)
    canvas.save(a.out, "JPEG", quality=72)
    print(json.dumps({"out": a.out, "indices": batch, "n": len(batch)}, indent=2))

if __name__ == "__main__":
    main()
