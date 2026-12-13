#!/usr/bin/env python3
"""studio_json.py - emit photos/studio.json from a photo-sourcer run config (schema 2.07 studio block).

The output is a small projection for the site repo (T19 D-T19-1): site slug, Cloudinary cloud name,
library folders as project-relative labels, catalogue/taxonomy file names, tagger. No secrets, no drive letters.
Mirrors studioJson() in settings.html (a test keeps the two identical).

  python studio_json.py --config config-noob-v2.json [--base config-noob-v1.json] [--out <repo>/photos/studio.json] [--force]

Without --out the JSON goes to stdout. With --out an existing file is kept unless --force. Exit 2 when the
studio block is not enabled (nothing written).
"""
import argparse, json, os, re, sys

DEFAULTS = {"enabled": False, "slots_file": "photos/slots.json", "state_file": "photos/state.json",
            "gallery_dirs": [], "catalog_file": "catalog.json", "taxonomy_file": "", "tagger": "chat",
            "version_prefix": ""}


def load(path):
    with open(path, "rb") as f:
        return json.loads(f.read().replace(b"\x00", b"").decode("utf-8"))


def studio_block(cfg):
    b = cfg.get("studio") if isinstance(cfg, dict) and isinstance(cfg.get("studio"), dict) else {}
    o = {k: (DEFAULTS[k] if b.get(k) is None else b[k]) for k in DEFAULTS}
    o["enabled"] = bool(o["enabled"])
    o["tagger"] = "api" if o["tagger"] == "api" else "chat"
    o["gallery_dirs"] = [str(x).strip() for x in o["gallery_dirs"]] if isinstance(o["gallery_dirs"], list) else []
    o["gallery_dirs"] = [x for x in o["gallery_dirs"] if x]
    return o


def resolve_extends(cfg, base):
    """Fill empty fields from the base profile (same rule as the settings page); studio is empty when all defaults."""
    if not base:
        return cfg
    own = {"storage_key", "workspace_dir", "contact_sheet", "version", "branch", "repo_branch", "extends", "site"}
    o = json.loads(json.dumps(cfg))
    for k, v in base.items():
        if k in own:
            continue
        cur = o.get(k)
        empty = cur in (None, "") or (isinstance(cur, list) and not cur)
        if k == "studio":
            empty = not cur or studio_block({"studio": cur}) == studio_block({})
        if empty:
            o[k] = json.loads(json.dumps(v))
    return o


def label(p, repo=""):
    x = re.sub(r"/+$", "", str(p or "").strip().replace("\\", "/"))
    if not x:
        return ""
    r = re.sub(r"/+$", "", str(repo or "").strip().replace("\\", "/"))
    if r and x.lower().startswith(r.lower() + "/"):
        return x[len(r) + 1:]
    m = re.search(r"(^|/)(26[A-Z]{3}/.*)$", x)
    if m:
        return m.group(2)
    x = re.sub(r"^[A-Za-z]:", "", x)
    x = re.sub(r"^/+", "", x)
    if re.match(r"^\.{1,2}/", x) or ".." in x:
        return ""
    a = x.split("/")
    return "/".join(a[-3:]) if len(a) > 3 else "/".join(a)


def studio_json(cfg, profile_name=""):
    b = studio_block(cfg)
    prefix = str(cfg.get("cloudinary_folder_prefix") or "").split("/")[0]
    site = re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9-]+", "-", (prefix or str(cfg.get("site") or "")).lower()))
    dirs = list(b["gallery_dirs"])
    if not dirs:
        cat = cfg.get("catalogue") or {}
        if cat.get("manual_base"):
            dirs.append(cat["manual_base"])
        dirs.extend(cfg.get("extra_libraries") or [])
    labels = []
    for d in dirs:
        l = label(d, cfg.get("repo_path"))
        if l and l not in labels:
            labels.append(l)
    o = {"schema": 1, "site": site, "cloudName": str(cfg.get("cloudinary_cloud_name") or ""),
         "runProfile": str(profile_name or cfg.get("site") or ""), "galleryDirs": labels,
         "catalogFile": b["catalog_file"], "taxonomyFile": b["taxonomy_file"], "tagger": b["tagger"]}
    if b["version_prefix"]:
        o["versionPrefix"] = str(b["version_prefix"])
    if cfg.get("brand_name"):
        o["brandName"] = str(cfg["brand_name"])
    return o


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", required=True)
    ap.add_argument("--base", default="", help="base profile config (extends)")
    ap.add_argument("--name", default="", help="run profile name (default: config file name)")
    ap.add_argument("--out", default="")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args(argv)
    cfg = resolve_extends(load(a.config), load(a.base) if a.base else None)
    if not studio_block(cfg)["enabled"]:
        print("studio block not enabled in %s: nothing written" % a.config, file=sys.stderr)
        return 2
    name = a.name or re.sub(r"^config-|\.json$", "", os.path.basename(a.config))
    text = json.dumps(studio_json(cfg, name), indent=2, ensure_ascii=False) + "\n"
    if not a.out:
        sys.stdout.write(text)
        return 0
    if os.path.exists(a.out) and not a.force:
        print("kept (exists, use --force): %s" % a.out, file=sys.stderr)
        return 0
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print("wrote %s" % a.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
