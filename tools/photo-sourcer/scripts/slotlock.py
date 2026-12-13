#!/usr/bin/env python3
"""image-slots.lock.json — the committed per-slot baseline (decision #1, Pass 2).

A tiny lockfile checked into the site repo. For each slot it records a stable
match key -> {slot_id, file, ref_type, image, text_hash, page, section}. The
text_hash is a hash of the slot's keyword-source text (heading + alt + nearby
copy/prompt) at the moment the image was last placed. Rescan/CI compare a fresh
scan's text_hash against this baseline to flag slots whose surrounding copy has
changed (so their photo may be stale) -- advisory only, never blocking.

Shared by scan_repo.py (--merge) and place_images.py (post-placement writer) and
mirrored by scripts/check_image_slots.mjs (the Netlify/pre-push advisory).
"""
import json, os, re, time, hashlib

LOCK_VERSION = 1


def file_no_line(f):
    return str(f or "").split(":", 1)[0]


def norm_text(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", str(s or ""))).strip().lower()


def text_hash(s):
    return hashlib.md5(norm_text(s).encode("utf-8")).hexdigest()[:12]


def match_key(row):
    """Stable identity for a slot: file (no line) + ref_type + an occurrence
    discriminator. Prefer the per-file occurrence index (survives line moves and
    photo swaps); fall back to the image basename when occ is absent."""
    occ = row.get("occ")
    if occ is None or occ == "":
        img = os.path.basename(str(row.get("current_image") or row.get("final_public_id") or ""))
        occ = "img:" + img
    return "%s::%s::%s" % (file_no_line(row.get("file")), (row.get("ref_type") or ""), occ)


def loose_key(row):
    img = os.path.basename(str(row.get("current_image") or ""))
    return "%s::%s::%s" % (file_no_line(row.get("file")), (row.get("ref_type") or ""), img)


def read_lock(path):
    try:
        return json.load(open(path, encoding="utf-8"))
    except Exception:
        return {"version": LOCK_VERSION, "slots": {}}


def write_lock(rows, path, image_of=None):
    """Write the baseline from inventory/scan rows. image_of(row)->public_id
    overrides where the placed id differs from current_image (post-placement)."""
    slots = {}
    for r in rows:
        if r.get("removed"):
            continue
        k = match_key(r)
        img = image_of(r) if image_of else (r.get("final_public_id") or r.get("current_image"))
        slots[k] = {
            "slot_id": r.get("slot_id"),
            "file": file_no_line(r.get("file")),
            "ref_type": r.get("ref_type"),
            "image": img,
            "text_hash": r.get("text_hash") or text_hash(r.get("kw_source") or r.get("current_alt")),
            "kw_source": (r.get("kw_source") or "")[:240],
            "page": r.get("page", ""),
            "section": r.get("section", ""),
        }
    out = {"version": LOCK_VERSION,
           "generated": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
           "slots": slots}
    json.dump(out, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    return out
