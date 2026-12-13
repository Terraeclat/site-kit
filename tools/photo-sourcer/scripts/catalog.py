#!/usr/bin/env python3
"""Reusable photo-catalogue source for web-photo-sourcer.

Turns a folder of photos (e.g. a brand product catalogue, synced to Google Drive)
into a SEARCHABLE source that matches photos to keyword phrases — so a curated
in-house library can compete with / beat stock providers in the recycle search.

Three stages, reusable for any catalogue:
  1. scaffold  : folder -> catalog.json (one entry per photo; file/size/dims;
                 empty description/tags ready for enrichment). No vision needed.
  2. enrich    : an agent (or a human) reads each photo and fills description /
                 primary / category / materials / type / setting / people / tags
                 from the CONTROLLED TAXONOMY below. Batchable (do N at a time).
  3. match     : score a keyword phrase against every enriched photo and return
                 the top-N — this is what the recycle search calls when the
                 'manual' source is enabled.

CLI:
  python catalog.py scaffold --folder "<dir>" --out catalog.json [--catalog-name "Seken 2020"]
  python catalog.py match    --catalog catalog.json --query "teak outdoor dining set" --n 6
  python catalog.py stats    --catalog catalog.json
"""
import argparse, json, os, re, sys, base64, io

# --- CONTROLLED TAXONOMY (keep tags to this vocabulary so matching is consistent
#     and reusable across catalogues). Extend per brand as needed. ---
TAXONOMY = {
    # category mirrors the site product categories + non-product buckets
    "category": ["outdoor-furniture", "indoor-furniture", "kitchenware", "decor",
                 "weaving-textiles", "lighting", "people", "process", "material", "interior"],
    "type": ["dining-set", "dining-table", "chair", "lounge-chair", "sofa", "daybed",
             "sun-lounger", "bench", "stool", "coffee-table", "side-table", "bar-set",
             "cabinet", "sideboard", "shelf", "bed", "headboard", "mirror", "screen",
             "pendant-light", "floor-lamp", "table-lamp", "basket", "bowl", "tray",
             "vase", "sculpture", "planter", "tableware", "textile", "rug"],
    "materials": ["teak", "reclaimed-teak", "mahogany", "suar", "ulin", "rattan", "cane",
                  "bamboo", "seagrass", "water-hyacinth", "coconut", "stone", "marble",
                  "metal", "glass", "ceramic", "stoneware", "leather", "fabric"],
    "setting": ["studio-white", "studio-plain", "villa-terrace", "poolside", "garden",
                "interior-room", "showroom", "lifestyle", "outdoor", "workshop", "factory"],
    "attributes": ["modern", "rustic", "carved", "woven", "minimal", "contract-grade",
                   "close-up", "wide", "detail", "set", "single", "hero-quality"],
}
ALL_TERMS = {t for v in TAXONOMY.values() for t in v}

IMG_EXT = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".tif", ".tiff")

# light synonym/stem map so "loungers"~"lounge-chair", "lights"~"lighting", etc.
SYN = {
    "lounger": "sun-lounger", "loungers": "sun-lounger", "lounge": "lounge-chair",
    "chairs": "chair", "tables": "table", "lights": "lighting", "lamp": "table-lamp",
    "lamps": "lighting", "pendant": "pendant-light", "baskets": "basket",
    "dining": "dining-set", "outdoor": "outdoor-furniture", "indoor": "indoor-furniture",
    "sofas": "sofa", "daybeds": "daybed", "kitchenware": "kitchenware", "decor": "decor",
    "weaving": "weaving-textiles", "textiles": "textile", "wicker": "rattan",
}


def slug_id(catalog, fname):
    base = re.sub(r"\.[^.]+$", "", fname).lower()
    base = re.sub(r"[^a-z0-9]+", "_", base).strip("_")
    return base


def dims(path):
    try:
        from PIL import Image
        with Image.open(path) as im:
            return im.size
    except Exception:
        return (0, 0)


ENRICH_FIELDS = ("drive_url", "cloudinary_id", "description", "primary", "category",
                 "type", "materials", "setting", "people", "tags", "quality",
                 "enriched", "notes", "thumb")

def scaffold(folder, out, name="", merge=True):
    """Index a manual-photo root RECURSIVELY. Each immediate subfolder is a
    'gallery'; loose root files are gallery '_root'. Each photo records `rel`
    (so subfolder files resolve) + `gallery`. If `out` exists and merge=True,
    prior enrichment + thumbnails are preserved by id (add a gallery without losing work)."""
    prior = {}
    if merge and os.path.exists(out):
        try:
            for pp in json.load(open(out, encoding="utf-8")).get("photos", []):
                prior[pp.get("id")] = pp
        except Exception:
            prior = {}
    photos, seen = [], {}
    for root, dnames, files in os.walk(folder):
        dnames[:] = [d for d in sorted(dnames) if not d.startswith(".")]
        for fn in sorted(files):
            if not fn.lower().endswith(IMG_EXT):
                continue
            full = os.path.join(root, fn)
            relp = os.path.relpath(full, folder).replace("\\", "/")
            gallery = relp.split("/")[0] if "/" in relp else "_root"
            sid = slug_id(name, fn)
            if sid in seen and gallery != "_root":
                sid = slug_id(name, gallery + "_" + fn)
            seen[sid] = True
            w, h = dims(full)
            entry = {
                "id": sid, "file": fn, "rel": relp, "gallery": gallery,
                "bytes": os.path.getsize(full), "w": w, "h": h,
                "drive_url": "", "cloudinary_id": "",
                "description": "", "primary": "",
                "category": [], "type": [], "materials": [], "setting": "", "people": None,
                "tags": [], "quality": {}, "enriched": False, "notes": "", "thumb": "",
            }
            if sid in prior:
                for k in ENRICH_FIELDS:
                    if prior[sid].get(k) not in (None, "", [], {}):
                        entry[k] = prior[sid][k]
            photos.append(entry)
    galleries = sorted({p["gallery"] for p in photos})
    cat = {"catalog": name or os.path.basename(folder.rstrip("/")),
           "source_folder": folder, "galleries": galleries,
           "n": len(photos), "photos": photos}
    json.dump(cat, open(out, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    return cat


def _terms(phrase):
    out = []
    for w in re.sub(r"[^a-z0-9 ]", " ", str(phrase or "").lower()).split():
        out.append(SYN.get(w, w))
    return out


def score(photo, query):
    """Weighted token overlap: tags/type/materials/category strongest, then
    primary, then free-text description."""
    q = set(_terms(query))
    if not q:
        return 0.0
    strong = set(photo.get("tags", []) + photo.get("type", []) +
                 photo.get("materials", []) + photo.get("category", []))
    strong = {SYN.get(t, t) for t in (s.lower() for s in strong)}
    mid = set(_terms(photo.get("primary", "")) + ([photo.get("setting", "").lower()] if photo.get("setting") else []))
    desc = set(_terms(photo.get("description", "")))
    s = 0.0
    for t in q:
        if t in strong: s += 3
        elif t in mid: s += 2
        elif t in desc: s += 1
    # normalise by query length so short and long phrases compare fairly
    return round(s / (len(q) * 3.0), 3)


def match(catalog, query, n=6, threshold=0.0):
    photos = [p for p in catalog.get("photos", []) if p.get("enriched")]
    ranked = sorted(((score(p, query), p) for p in photos), key=lambda x: -x[0])
    return [{"id": p["id"], "file": p["file"], "score": sc, "primary": p.get("primary"),
             "tags": p.get("tags"), "drive_url": p.get("drive_url"),
             "cloudinary_id": p.get("cloudinary_id")}
            for sc, p in ranked[:n] if sc > threshold]


def make_thumb(path, px=240, q=78):
    """Small JPEG data-URI so a catalogue photo can display in the sheet/popup
    without web hosting."""
    try:
        from PIL import Image
        im = Image.open(path).convert("RGB")
        w, h = im.size; sc = min(1.0, px / max(w, h)); im = im.resize((int(w * sc), int(h * sc)))
        buf = io.BytesIO(); im.save(buf, "JPEG", quality=q, optimize=True)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return ""


def add_thumbs(catalog, folder, px=240):
    n = 0
    for p in catalog.get("photos", []):
        if not p.get("thumb"):
            t = make_thumb(os.path.join(folder, p.get("rel") or p["file"]), px)
            if t:
                p["thumb"] = t; n += 1
    return n


def as_options(catalog, query, n=6, exclude_flagged=True):
    """Placement-ready option dicts for the recycle pipeline. provider='catalog',
    no web direct_url -> place_images uploads from the local catalogue folder."""
    hits = match(catalog, query, n=n * 2)
    by = {p["id"]: p for p in catalog.get("photos", [])}
    out = []
    for h in hits:
        p = by.get(h["id"], {})
        if exclude_flagged and (p.get("quality", {}).get("rule_flag") or p.get("people")):
            continue
        out.append({"provider": "catalog", "direct_url": "", "thumb_url": p.get("thumb", ""),
                    "source_page": p.get("rel") or p.get("file"), "catalog_file": p.get("rel") or p.get("file"),
                    "gallery": p.get("gallery", ""), "id": p.get("id"), "primary": p.get("primary"),
                    "score": h["score"], "group": 0})
        if len(out) >= n:
            break
    return out


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("scaffold"); a.add_argument("--folder", required=True); a.add_argument("--out", default="catalog.json"); a.add_argument("--catalog-name", default=""); a.add_argument("--no-merge", action="store_true")
    b = sub.add_parser("match"); b.add_argument("--catalog", required=True); b.add_argument("--query", required=True); b.add_argument("--n", type=int, default=6)
    c = sub.add_parser("stats"); c.add_argument("--catalog", required=True)
    t = sub.add_parser("thumbs"); t.add_argument("--catalog", required=True); t.add_argument("--folder", required=True); t.add_argument("--px", type=int, default=240)
    o = sub.add_parser("options"); o.add_argument("--catalog", required=True); o.add_argument("--query", required=True); o.add_argument("--n", type=int, default=6)
    g = ap.parse_args()
    if g.cmd == "scaffold":
        cat = scaffold(g.folder, g.out, g.catalog_name, merge=not g.no_merge)
        print(json.dumps({"catalog": cat["catalog"], "photos": cat["n"],
                          "galleries": cat.get("galleries"), "out": g.out}, indent=2))
    elif g.cmd == "match":
        cat = json.load(open(g.catalog, encoding="utf-8"))
        print(json.dumps(match(cat, g.query, g.n), indent=2, ensure_ascii=False))
    elif g.cmd == "thumbs":
        cat = json.load(open(g.catalog, encoding="utf-8")); n = add_thumbs(cat, g.folder, g.px)
        json.dump(cat, open(g.catalog, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        print(json.dumps({"thumbs_added": n, "total": len(cat.get("photos", []))}, indent=2))
    elif g.cmd == "options":
        cat = json.load(open(g.catalog, encoding="utf-8"))
        print(json.dumps([{k: v for k, v in o.items() if k != "thumb_url"} for o in as_options(cat, g.query, g.n)], indent=2, ensure_ascii=False))
    elif g.cmd == "stats":
        cat = json.load(open(g.catalog, encoding="utf-8"))
        ph = cat.get("photos", [])
        print(json.dumps({"catalog": cat.get("catalog"), "total": len(ph),
                          "enriched": sum(1 for p in ph if p.get("enriched")),
                          "with_drive_url": sum(1 for p in ph if p.get("drive_url"))}, indent=2))


if __name__ == "__main__":
    main()
