#!/usr/bin/env python3
"""Place images to Cloudinary (or Unsplash hotlink), emit manifest + a per-slot
credits ledger. v1.7.

selections.json: [{slot_id, selected:[option_index...], manual:[{option_index, src}], verdict, note}]
  - `selected` = which option indices to use (capped at the slot's use_count).
  - `manual`   = per-option overrides; src is a data: URI (browsed file), an image URL,
                 a local path, or a bare filename (resolved under --manual-base).
Multi-use slots (hero) place several images -> manifest `images` array.
overwrite + invalidate so re-running swaps the live asset on the SAME Cloudinary URL.

v1.7 public_id convention: f"{prefix}/{page}/{stem}" — page-based sub-folder
(from the slot's `page`) and the proposed_filename with its extension stripped
(Cloudinary derives the format; a '.jpg' in the id makes ugly/duplicated URLs).
Hero multi-use places at -<slide>. With `hero_slots:{idx:slide}` in the selection you can
replace ONE slide only (pick 1 + order 3 -> uploads just noob/home/hero_01-3).

Credits: a persistent ledger keyed by slot_id (credits.json as {slot_id:[entries]}).
Re-placing a slot REPLACES its credit entries — stock->stock updates the name,
stock->own/AI REMOVES the credit. Own/manual + AI need no attribution.
Use --only <slot_ids> for a targeted swap; the credits page is regenerated from the
FULL ledger (run --emit-credits-md).

NOTE (Cowork sandbox): the bash sandbox blocks outbound HTTPS, so the cloudinary
SDK upload here will fail there. In that environment, place via the Cloudinary MCP
connector instead (upload-asset with the same public_id + overwrite + invalidate),
then build the manifest/credits from the returned secure URLs. This script is the
reference convention + the local/CI path where HTTPS is open.

Usage:
  python place_images.py --inventory inv.json --config cfg.json --selections sel.json \
      --manual-base "<folder>" --out manifest.json --credits credits.json [--only H-01]
  python place_images.py --credits credits.json --emit-credits-md
"""
import argparse, json, os, re, sys, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    import slotlock
except Exception:
    slotlock = None

TIMEOUT = 40
CREDITABLE = {"pexels", "pixabay", "unsplash"}


def load_env(path=""):
    p = path or os.environ.get("WPS_ENV_FILE") or os.path.join(os.getcwd(), ".env")
    try:
        with open(p, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    except FileNotFoundError:
        pass


def http_get(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return r.read()


def section_of(slot):
    """Cloudinary sub-folder for a slot. v1.7: prefer the slot's `page`
    (home, services, products, about, sustainability, projects, blog, contact);
    fall back to a keyword scan of slot_id/file."""
    page = (slot.get("page") or "").lower()
    for k, v in (("home", "home"), ("service", "services"), ("product", "products"),
                 ("about", "about"), ("sustainab", "sustainability"), ("project", "projects"),
                 ("blog", "blog"), ("contact", "contact"), ("network", "network")):
        if k in page:
            return v
    sid = (slot.get("slot_id") or "").lower()
    f = (slot.get("file") or "").lower()
    for key in ("hero", "home", "service", "product", "about", "team", "blog",
                "project", "sustainab", "contact"):
        if key in sid or key in f:
            return key.replace("sustainab", "sustainability")
    return "misc"


def stem_of(name):
    """Strip an image extension so the Cloudinary public_id carries no '.jpg'
    (Cloudinary derives format from the file; a '.jpg' in the id makes ugly URLs)."""
    return re.sub(r"\.(jpe?g|png|webp|gif)$", "", str(name or ""), flags=re.I)


def unsplash_sized(raw_url, width=1920, q=80):
    sep = "&" if "?" in raw_url else "?"
    return f"{raw_url}{sep}w={width}&q={q}&fm=webp&fit=crop"


def ping_unsplash_download(loc):
    key = os.environ.get("UNSPLASH_ACCESS_KEY")
    if not loc or not key:
        return False
    sep = "&" if "?" in loc else "?"
    try:
        http_get(f"{loc}{sep}client_id={key}")
        return True
    except Exception:
        return False


def opts_of(slot):
    if slot.get("options"):
        return slot["options"]
    if slot.get("direct_url"):
        return [{k: slot.get(k) for k in ("provider", "direct_url", "source_page",
                 "photographer", "photographer_url", "license", "host_method",
                 "download_location", "source_wxh")}]
    return []


CATALOG_BASE = ""
def resolve_manual(src, base):
    if not src:
        return src
    if src.startswith("data:") or src.startswith("http://") or src.startswith("https://"):
        return src
    if os.path.exists(src):
        return src
    for b in (base, CATALOG_BASE):
        if b:
            cand = os.path.join(b, src)
            if os.path.exists(cand):
                return cand
    return src


def place(args):
    rows = json.load(open(args.inventory, encoding="utf-8"))
    cfg = json.load(open(args.config, encoding="utf-8"))
    prefix = cfg.get("cloudinary_folder_prefix", "site")
    hero_w = int(cfg.get("hero_width", 1920))
    mbase = args.manual_base or cfg.get("manual_base", "")
    globals()["CATALOG_BASE"] = cfg.get("catalog_base", "")
    only = set(x.strip() for x in (args.only or "").split(",") if x.strip())

    sel_map = {}
    if args.selections and os.path.exists(args.selections):
        for s in json.load(open(args.selections, encoding="utf-8")):
            sel_map[s.get("slot_id")] = s

    # load persistent credits ledger (dict {slot_id:[entries]})
    ledger = {}
    if os.path.exists(args.credits):
        try:
            old = json.load(open(args.credits, encoding="utf-8"))
            if isinstance(old, dict):
                ledger = old
        except Exception:
            pass

    cloud = None
    try:
        import cloudinary, cloudinary.uploader
        cloud = cloudinary
    except ImportError:
        print("WARNING: cloudinary package not installed; uploads skipped", file=sys.stderr)

    def upload(src, public_id):
        if not cloud:
            return {"public_id": public_id, "url": None, "note": "cloudinary pkg missing"}
        try:
            res = cloud.uploader.upload(src, public_id=public_id, overwrite=True,
                                        invalidate=True, unique_filename=False,
                                        resource_type="image")
            return {"public_id": res["public_id"], "url": res["secure_url"]}
        except Exception as e:
            return {"public_id": public_id, "url": None, "error": str(e)[:200]}

    manifest = []
    for r in rows:
        sid = r.get("slot_id")
        if only and sid not in only:
            continue
        sel = sel_map.get(sid, {})
        options = opts_of(r)
        selected = sel.get("selected")
        if selected is None:
            selected = r.get("selected")
        if selected is None:
            selected = [0] if options else []
        overrides = {}
        for m in (sel.get("manual") or r.get("manual") or []):
            if "option_index" in m:
                overrides[int(m["option_index"])] = m.get("src")
        if (sel.get("verdict") or "OK").upper() == "SWAP" and not selected and not overrides:
            continue
        if not options and not overrides:
            continue

        use = int(r.get("use_count") or 1)
        hero_slots = sel.get("hero_slots") or {}   # {option_index: slide_number} -> per-position hero replace
        def _slide(idx, pos):
            if hero_slots:
                v = hero_slots.get(str(idx), hero_slots.get(idx))
                try:
                    return int(v) if v else pos
                except (TypeError, ValueError):
                    return pos
            return pos
        cells = []  # (slide, kind, msrc, o)
        for k, idx in enumerate(selected):
            if not hero_slots and len(cells) >= use:
                break
            src = overrides.get(idx)
            sl = _slide(idx, k + 1)
            if src:
                cells.append((sl, "manual", src, None))
            elif 0 <= idx < len(options):
                cells.append((sl, "opt", None, options[idx]))
        for idx, src in overrides.items():
            if not hero_slots and len(cells) >= use:
                break
            if idx not in selected and src:
                cells.append((_slide(idx, len(cells) + 1), "manual", src, None))
        if not cells:
            continue

        section = section_of(r)
        base = stem_of(r.get("proposed_filename") or sid)
        multi = use > 1
        images, slot_credits = [], []
        for (slide, kind, msrc, o) in cells:
            name = f"{base}-{slide}" if multi else base
            pid = f"{prefix}/{section}/{name}"
            if kind == "manual":
                up = upload(resolve_manual(msrc, mbase), pid)
                src_label = "data-uri" if str(msrc).startswith("data:") else msrc
                images.append({"alt": r.get("new_alt"), "host_method": "cloudinary",
                               "provider": "custom", "source": src_label, **up})
            else:
                host = (o.get("host_method") or r.get("host_method") or "cloudinary").lower()
                img = {"alt": r.get("new_alt"), "host_method": host, "provider": o.get("provider")}
                if o.get("provider") == "catalog" or (not o.get("direct_url") and o.get("catalog_file")):
                    cf = o.get("catalog_file") or o.get("source_page")
                    cbase = cfg.get("catalog_base") or mbase
                    img.update(upload(resolve_manual(cf, cbase), pid)); img["provider"] = "own"
                elif host == "hotlink":
                    img["url"] = unsplash_sized(o["direct_url"], width=hero_w)
                    img["download_pinged"] = ping_unsplash_download(o.get("download_location"))
                else:
                    img.update(upload(o["direct_url"], pid))
                images.append(img)
                if (o.get("provider") or "").lower() in CREDITABLE:
                    slot_credits.append({"provider": o.get("provider"),
                                         "photographer": o.get("photographer"),
                                         "photographer_url": o.get("photographer_url"),
                                         "source_page": o.get("source_page"),
                                         "license": o.get("license")})
        ledger[sid] = slot_credits  # REPLACE this slot's credits (add/remove on change)
        manifest.append({"slot_id": sid, "file": r.get("file"), "page": r.get("page"),
                         "section": r.get("section"), "use_count": len(images),
                         "alt": r.get("new_alt"), "images": images})

    json.dump(manifest, open(args.out, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    json.dump(ledger, open(args.credits, "w", encoding="utf-8"), indent=2, ensure_ascii=False)

    # Pass 2: refresh the committed image-slots.lock.json baseline (text_hash +
    # the public id we just placed) so rescan/CI can detect later copy drift.
    if getattr(args, "lock", "") and slotlock:
        placed = {}
        for m in manifest:
            imgs = m.get("images") or []
            if imgs:
                placed[m.get("slot_id")] = imgs[0].get("public_id") or imgs[0].get("url")
        slotlock.write_lock(rows, args.lock,
                            image_of=lambda r: placed.get(r.get("slot_id")) or r.get("final_public_id") or r.get("current_image"))
        print("lock baseline written:", args.lock, "(", len(placed), "placed slots )")
    print(json.dumps({"slots_placed": len(manifest),
                      "images_placed": sum(len(m["images"]) for m in manifest),
                      "credited_slots": sum(1 for v in ledger.values() if v),
                      "manifest": args.out, "credits": args.credits}, indent=2))


def emit_credits_md(args):
    led = json.load(open(args.credits, encoding="utf-8"))
    entries = []
    if isinstance(led, dict):
        for v in led.values():
            entries.extend(v or [])
    else:
        entries = led
    by = {}
    for c in entries:
        prov = (c.get("provider") or "").lower()
        if prov in CREDITABLE:
            by.setdefault(prov, []).append(c)
    lines = ["# Image Credits", ""]
    if "pexels" in by:
        lines.append("Photos provided by [Pexels](https://www.pexels.com).")
    if "pixabay" in by:
        lines.append("Images from [Pixabay](https://pixabay.com).")
    lines.append("")
    seen = set()
    for prov, items in by.items():
        lines.append(f"## {prov.title()}")
        for c in items:
            ph = c.get("photographer") or "Unknown"
            url = c.get("photographer_url") or c.get("source_page") or "#"
            if (ph, url) in seen:
                continue
            seen.add((ph, url))
            lines.append(f"- Photo by [{ph}]({url})")
        lines.append("")
    print("\n".join(lines))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inventory")
    ap.add_argument("--config")
    ap.add_argument("--selections", default="")
    ap.add_argument("--manual-base", default="")
    ap.add_argument("--only", default="")
    ap.add_argument("--out", default="manifest.json")
    ap.add_argument("--credits", default="credits.json")
    ap.add_argument("--emit-credits-md", action="store_true")
    ap.add_argument("--env-file", default="")
    ap.add_argument("--lock", default="", help="image-slots.lock.json baseline to write after placement")
    a = ap.parse_args()
    load_env(a.env_file)
    if a.emit_credits_md:
        emit_credits_md(a)
    else:
        if not (a.inventory and a.config):
            raise SystemExit("--inventory and --config required for placement")
        place(a)


if __name__ == "__main__":
    main()
