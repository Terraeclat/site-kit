#!/usr/bin/env python3
"""Seed a repo .env with the SHARED photo-search provider keys from a source .env.

Copies only the shared provider keys, ONLY when missing/empty in the target, and
NEVER overwrites an existing value or prints secret values. The Cloudinary secret
(CLOUDINARY_URL) is per-repo and is intentionally NOT copied — only the shared
cloud name is. Use this at workspace-creation / config-save time so every repo's
.env has the provider keys without duplicating secrets by hand.

Usage:
  python ensure_env.py --source <path/to/source.env> --target <path/to/repo.env>
"""
import argparse, os

SHARED_KEYS = ["PEXELS_API_KEY", "PIXABAY_API_KEY", "UNSPLASH_ACCESS_KEY",
               "UNSPLASH_APP_NAME", "PUBLIC_CLOUDINARY_CLOUD_NAME"]


def parse(p):
    d = {}
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            s = line.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            d[k.strip()] = v.strip()
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="an existing repo .env that has the shared keys")
    ap.add_argument("--target", required=True, help="the repo .env to seed (created if absent)")
    a = ap.parse_args()
    src, tgt = parse(a.source), parse(a.target)
    add = []
    for k in SHARED_KEYS:
        sv = src.get(k, "").strip().strip('"').strip("'")
        tv = tgt.get(k, "").strip().strip('"').strip("'")
        if sv and not tv:
            add.append((k, sv))
    if not add:
        print("ensure_env: nothing to add (target already has the shared keys, or source lacks them).")
        return
    existing = ""
    if os.path.exists(a.target):
        existing = open(a.target, encoding="utf-8").read()
        if existing and not existing.endswith("\n"):
            existing += "\n"
    with open(a.target, "w", encoding="utf-8") as f:
        f.write(existing)
        f.write("\n# --- shared photo-search provider keys (seeded by ensure_env.py) ---\n")
        for k, v in add:
            f.write(f"{k}={v}\n")
    print("ensure_env: added", ", ".join(k for k, _ in add), "to", a.target)


if __name__ == "__main__":
    main()
