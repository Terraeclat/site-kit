#!/usr/bin/env python3
"""Scan a static-site repo for image slots and emit an inventory.

Finds three kinds of references:
  1. Hardcoded <img ... src="..."> in .astro/.html/.jsx/.tsx/.vue/.svelte
  2. Config-array image fields  image: "..."  in .ts/.js (and .astro script blocks)
  3. CMS frontmatter  image: / photo:  in .md/.mdx

Two modes:
  * default  -> fresh inventory.json (+ optional .xlsx worklist)
  * --merge  -> Pass 2 RESCAN: merge a fresh scan into an existing inventory
               WITHOUT losing reviewer data; flag is_new / text_changed / removed;
               suggest keywords for new + copy-changed slots; write a merge report;
               refresh image-slots.lock.json. All advisory, nothing destructive.

Usage:
  python scan_repo.py --repo /path/to/site --out inventory.json [--xlsx inv.xlsx]
  python scan_repo.py --repo /path/to/site --merge inventory.json \
      --out inventory.merged.json --report merge_report.json \
      --lock image-slots.lock.json [--regen-sheet contact-sheet.html --manifest manifest.json]
"""
import argparse, json, os, re, sys, hashlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import slotlock
try:
    from keywords import derive_keywords
except Exception:
    def derive_keywords(slot, extra_syn=None):
        return {"keywords": "", "variants": []}

IMG_EXT = (".astro", ".html", ".htm", ".jsx", ".tsx", ".vue", ".svelte")
CFG_EXT = (".ts", ".js", ".mjs")
MD_EXT = (".md", ".mdx")
SKIP_DIRS = {"node_modules", ".git", "dist", ".astro", "__generated__", ".next", "build", ".cache"}

RE_IMG = re.compile(r'<img\b[^>]*?\bsrc\s*=\s*["\']([^"\']+)["\'][^>]*?>', re.I | re.S)
RE_ALT = re.compile(r'\balt\s*=\s*["\']([^"\']*)["\']', re.I)
RE_WH = re.compile(r'\b(?:width|aspect-ratio)\s*[:=]\s*["\']?([0-9/x:]+)', re.I)
RE_CFG = re.compile(r'\bimage\s*:\s*["\']([^"\']+\.(?:jpg|jpeg|png|webp|avif|gif|svg))["\']', re.I)
RE_FM_IMG = re.compile(r'^\s*(image|photo)\s*:\s*["\']?([^"\'\n]+)["\']?\s*$', re.I | re.M)
RE_PROMPT = re.compile(r'(?:AI prompt|prompt|Original AI prompt)[^\n]*', re.I)
RE_H_HTML = re.compile(r'<h[1-3][^>]*>(.*?)</h[1-3]>', re.I | re.S)
RE_H_MD = re.compile(r'^\s{0,3}#{1,3}\s+(.+?)\s*$', re.M)


def mask_comments(text):
    """Blank out whole-line `//` comments (2026-08-22 fix for the M-01 false-positive
    slot: CloudImage.astro's usage-example docblock is a `//`-commented block
    containing `<CloudImage publicId="noob/home/hero" ...>`, which the scanner was
    picking up as a real placement). Deliberately narrow: only a line whose first
    non-whitespace characters are `//` gets masked -- never a `//` occurring
    mid-line. An earlier version tried to also strip `/* */` block comments and
    treat any bare `//` as a comment start; both were unsafe (a glob path like
    `content/team/*.md` reads as an unterminated block-comment opener and wiped
    everything after it to EOF, and a mid-line `//` can appear in ordinary code/
    strings). This version only touches genuine full-line comment blocks. Masked
    characters are replaced with spaces rather than deleted, so match offsets used
    elsewhere for context/line-number lookup against the original `text` stay valid."""
    lines = text.split("\n")
    for idx, line in enumerate(lines):
        stripped = line.lstrip()
        if stripped.startswith("//"):
            lead = len(line) - len(stripped)
            lines[idx] = (" " * lead) + (" " * len(stripped))
    return "\n".join(lines)

# ---- v2.05: TinaCMS/JSON content + Cloudinary public_id + cld()/CloudImage coverage ----
JSON_EXT = (".json",)
CONTENT_HINTS = ("content/", "/data/", "_data/", "i18n/", "locales/")
SKIP_JSON = {"package.json", "package-lock.json", "tsconfig.json", "jsconfig.json",
             "components.json", "manifest.json", "tina-lock.json", "pnpm-lock.json",
             "site.webmanifest", "vercel.json", "netlify.json"}
IMG_KEYS = {"image", "photo", "cover", "coverimage", "cover_image", "avatar", "logo",
            "thumbnail", "thumb", "src", "poster", "icon", "headshot", "picture",
            "background", "backgroundimage", "bg", "hero", "heroimage",
            "publicid", "public_id"}  # PT 2026-12-13: slot maps such as MOBA content/photo-slots.json
IMG_ARRAY_KEYS = {"images", "photos", "gallery", "logos", "covers", "thumbnails", "pictures"}
RE_CLD = re.compile(r'\bcld(?:Srcset|Src)?\s*\(\s*["\']([^"\']+)["\']')

# 2026-08-22 fix: "reserved, not yet sourced" placeholder slots. Several pages build a
# `.ph` placeholder div for a future photo pass from a JS/TS array literal of objects
# shaped like `{ ..., id: "prefix/section/name", alt: "description", ... }` (e.g. Our
# Network's 8 capability tiles, Sustainability's 8 material tiles). These carry no
# <img> tag and no `image:`/`photo:` frontmatter key, so none of RE_IMG / RE_CFG /
# RE_FM_IMG / RE_CLD can see them -- a rescan silently dropped all 16 of them as
# invisible slots instead of surfacing them as "reserved, needs a photo." Matches an
# `id: "..."` key followed by an `alt: "..."` key within the same object (`(?:(?!\}).)*?`
# stops at the first `}` so it can't bleed into the next array entry).
RE_RESERVED = re.compile(r'\bid\s*:\s*"([^"]+)"(?:(?!\}).)*?\balt\s*:\s*"([^"]+)"', re.S)
# A static literal on the placeholder <div> itself: data-cloudinary-id="prefix/..."
# with no matching <img> -- scoped to <div ...> only (not <img ...>), since a real,
# already-wired <img> also carries data-cloudinary-id purely for reference/debugging
# (e.g. the Our Network hero map) and must NOT be re-flagged as "reserved, empty."
RE_DATA_CLD_ID = re.compile(r'<div\b[^>]*\bdata-cloudinary-id\s*=\s*["\']([^"\']+)["\'][^>]*>', re.I | re.S)

def looks_like_image(v, cloud_prefix=""):
    if not isinstance(v, str):
        return False
    x = v.strip()
    if not x or x.startswith("#") or x.startswith("/"):
        return False
    if x.startswith("http://") or x.startswith("https://"):
        return True
    if re.search(r'\.(jpe?g|png|webp|avif|gif|svg)(\?|$)', x, re.I):
        return True
    if " " in x or "\n" in x:
        return False
    if cloud_prefix and x.lower().startswith(cloud_prefix.strip("/").lower() + "/"):
        return True
    if "/" in x and re.match(r'^[A-Za-z0-9][A-Za-z0-9._\-]*(/[A-Za-z0-9._\-]+)+$', x):
        return True
    return False

def walk_json(obj, path, cloud_prefix, acc, alt="", img_ctx=False):
    if isinstance(obj, dict):
        la = obj.get("alt") or obj.get("caption") or obj.get("title") or alt
        la = la if isinstance(la, str) else alt
        for k, v in obj.items():
            kl = str(k).lower()
            if isinstance(v, str):
                if kl in IMG_KEYS and looks_like_image(v, cloud_prefix):
                    acc.append((path + "." + str(k), v, la))
            elif isinstance(v, list):
                walk_json(v, path + "." + str(k), cloud_prefix, acc, la, kl in IMG_ARRAY_KEYS)
            elif isinstance(v, dict):
                walk_json(v, path + "." + str(k), cloud_prefix, acc, la, False)
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            if isinstance(item, str):
                if img_ctx and looks_like_image(item, cloud_prefix):
                    acc.append(("%s[%d]" % (path, i), item, alt))
            elif isinstance(item, (dict, list)):
                walk_json(item, "%s[%d]" % (path, i), cloud_prefix, acc, alt, img_ctx)

def page_of(base):
    b = str(base).lower().replace("\\", "/")
    if "src/pages/" in b:
        seg = b.split("src/pages/", 1)[1].rsplit(".", 1)[0]
        return seg.split("/")[0]
    if "content/" in b:
        parts = b.split("content/", 1)[1].split("/")
        if parts and parts[0] == "pages" and len(parts) > 1:
            return parts[1].rsplit(".", 1)[0]
        return parts[0] if parts else ""
    if "src/components/" in b:
        seg = b.split("src/components/", 1)[1].split("/")
        if len(seg) > 1 and seg[0] not in ("ui", "common", "layout", "layouts", "shared"):
            return seg[0]
    return ""

def load_scan_cfg(config_path):
    try:
        c = json.load(open(config_path, encoding="utf-8"))
    except Exception:
        return {}
    sp = c.get("stack_profile", {}) or {}
    comp = os.path.splitext(os.path.basename(sp.get("cloud_image_component", "CloudImage") or "CloudImage"))[0]
    return {"cloud_prefix": c.get("cloudinary_folder_prefix", "") or "",
            "cloud_component": comp or "CloudImage",
            "hero_file": sp.get("hero_content_file", "") or "",
            "image_config": sp.get("image_config", "") or "",
            "cloud_name": c.get("cloudinary_cloud_name", "") or "",
            "repo_branch": c.get("repo_branch", "") or "",
            "skip_dirs": list(c.get("scan_skip_dirs") or [])}  # PT 2026-12-13: e.g. ["design"] for mock-up folders

def reconcile(rows, lock_path):
    lock = slotlock.read_lock(lock_path)
    lock_slots = lock.get("slots", {}) or {}
    scanned = {slotlock.match_key(r): r for r in rows}
    lk, sk = set(lock_slots), set(scanned)
    missing = [{"key": k, "file": lock_slots[k].get("file"), "image": lock_slots[k].get("image"),
                "ref_type": lock_slots[k].get("ref_type")} for k in (lk - sk)]
    new = [{"slot_id": scanned[k].get("slot_id"), "file": scanned[k].get("file"),
            "ref_type": scanned[k].get("ref_type"), "image": scanned[k].get("current_image")} for k in (sk - lk)]
    return {"lock_slots": len(lk), "scanned_slots": len(sk), "matched": len(lk & sk),
            "missing_from_scan": sorted(missing, key=lambda x: x["file"] or ""),
            "missing_n": len(missing),
            "new_in_scan": sorted(new, key=lambda x: x["file"] or ""),
            "new_n": len(new)}


def rel(repo, path):
    return os.path.relpath(path, repo).replace("\\", "/")


def walk(repo, extra_skip=()):
    skip = SKIP_DIRS | set(extra_skip or ())
    for root, dirs, files in os.walk(repo):
        dirs[:] = [d for d in dirs if d not in skip]
        for f in files:
            yield os.path.join(root, f)


def line_of(text, idx):
    return text.count("\n", 0, idx) + 1


def context_of(text, idx):
    """Nearest preceding heading + a copy window around the match -> keyword source."""
    pre = text[max(0, idx - 1400):idx]
    head = ""
    hs = list(RE_H_HTML.finditer(pre)) or list(RE_H_MD.finditer(pre))
    if hs:
        head = re.sub(r"<[^>]+>", " ", hs[-1].group(1))
    win = text[max(0, idx - 400):idx + 400]
    copy = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", win)).strip()
    return head.strip(), copy[:300]


def _read_repo_file(repo, rel, branch=""):
    """Read a repo file from a specific git branch via `git show` (no checkout,
    never touches the working tree). Falls back to the working-tree file if the
    branch/git is unavailable."""
    if branch:
        import subprocess
        try:
            r = subprocess.run(["git", "-C", repo, "show", "%s:%s" % (branch, rel)],
                               capture_output=True, text=True, timeout=20)
            if r.returncode == 0 and r.stdout:
                return r.stdout
        except Exception:
            pass
    try:
        return open(os.path.join(repo, rel.replace("/", os.sep)), encoding="utf-8", errors="ignore").read()
    except Exception:
        return ""

RE_TS_SLOT = re.compile(r'"([A-Za-z][\w-]*\.[\w.\-]+)"\s*:\s*"([^"]*)"\s*,?[ \t]*(?://[ \t]*(.*))?')

RE_SLOT_USE = re.compile(r'slot\s*=\s*"([^"]+)"')

def _prop(tag, p):
    m = re.search(p + r'\s*=\s*"([^"]*)"', tag or "")
    return m.group(1) if m else ""

def _list_repo_files(repo, subdir, branch=""):
    if branch:
        import subprocess
        try:
            r = subprocess.run(["git", "-C", repo, "ls-tree", "-r", "--name-only", branch, "--", subdir],
                               capture_output=True, text=True, timeout=20)
            if r.returncode == 0:
                return [x for x in r.stdout.splitlines() if x.strip()]
        except Exception:
            pass
    out = []
    base = os.path.join(repo, subdir.replace("/", os.sep))
    if os.path.isdir(base):
        for root, _d, files in os.walk(base):
            for f in files:
                out.append(rel(repo, os.path.join(root, f)))
    return out


def scan_image_config(repo, image_config_rel, cloud_prefix="", cloud_name="", branch=""):
    """Central image-config architecture (e.g. src/config/images.ts):
    the slots map { \"page.slot\": \"public_id\", ... } IS the authoritative
    slot list. One inventory row per entry; trailing // comment -> keywords/alt."""
    rows = []
    text = _read_repo_file(repo, image_config_rel, branch)
    if not text:
        return rows
    import re as _re
    mb = _re.search(r"slots\s*:\s*\{(.*?)\}\s*as\s+Record", text, _re.S) or _re.search(r"slots\s*:\s*\{(.*?)\n\s*\}", text, _re.S)
    block = mb.group(1) if mb else text
    sid = 0
    for mm in RE_TS_SLOT.finditer(block):
        name = mm.group(1); pub = (mm.group(2) or "").strip(); comment = (mm.group(3) or "").strip()
        sid += 1
        page = name.split(".")[0]
        cur = ("https://res.cloudinary.com/%s/image/upload/f_auto,q_auto/%s" % (cloud_name or "res", pub)) if pub else ""
        rows.append({
            "slot_id": "S%03d" % sid,
            "file": "%s:slots['%s']" % (image_config_rel, name),
            "ref_type": "images-config",
            "occ": sid,
            "current_image": cur,
            "aspect_or_width": "",
            "current_alt": comment,
            "intent_prompt": "",
            "page": page.capitalize(),
            "section": name,
            "priority": ("HERO" if name.endswith(".hero") else ""),
            "_heading": "", "_copy": "",
            "kw_source": comment,
            "text_hash": slotlock.text_hash(comment),
        })
    # attach page placements (which pages place each slot) + page-specific keyword text
    name_to_pages = {}
    for pf in _list_repo_files(repo, "src/pages", branch):
        if not pf.endswith(".astro"):
            continue
        pt = _read_repo_file(repo, pf, branch)
        for mm in RE_SLOT_USE.finditer(pt or ""):
            nm = mm.group(1)
            st = (pt or "").rfind("<", 0, mm.start()); en = (pt or "").find(">", mm.end())
            tag = pt[st:en + 1] if (st >= 0 and en > 0) else ""
            props = " · ".join(x for x in (_prop(tag, "eyebrow"), _prop(tag, "title"), _prop(tag, "alt")) if x)
            pg = os.path.splitext(os.path.basename(pf))[0]
            name_to_pages.setdefault(nm, []).append((pg, props))
    for r in rows:
        pl = name_to_pages.get(r.get("section"), [])
        if pl:
            r["pages"] = sorted(set(p for p, _ in pl))
            r["placement_n"] = len(pl)
            r["reuse"] = len(r["pages"]) > 1
            extra = " · ".join(sorted(set(pr for _p, pr in pl if pr)))
            if extra:
                r["kw_source"] = (r.get("kw_source", "") + " · " + extra).strip(" ·")
    return rows


# ---------------------------------------------------------------- layout (order + page-prefix ids)
def _nav_page_order(repo, cfg=None, branch=""):
    """Ordered list of page slugs from the site nav (top-level hrefs), Home implicit-first."""
    cfg = cfg or {}
    cands = [cfg.get("nav_file", ""), "src/config/nav.ts", "src/config/nav.js",
             "src/data/nav.ts", "src/data/nav.js", "src/config/site.ts",
             "src/components/Nav.astro", "src/components/Header.astro"]
    order = []
    for relp in cands:
        if not relp:
            continue
        txt = _read_repo_file(repo, relp, branch)
        if not txt:
            continue
        for m in re.finditer(r"""href\s*[:=]\s*[`'"{]?\s*(/[A-Za-z0-9\-_/]*)""", txt):
            slug = m.group(1).strip("/").split("/")[0].lower()
            if slug and not slug.startswith("http") and slug not in order:
                order.append(slug)
        if order:
            break
    return order


def _page_prefixes(pages):
    """Map each page display-name -> a 1-2 letter prefix, unique across the set."""
    used, pref = set(), {}
    for pg in pages:
        letters = re.sub(r"[^a-z]", "", (pg or "").lower()) or "x"
        p = letters[0].upper()
        if p in used:
            p = None
            for j in range(1, len(letters)):
                c = (letters[0] + letters[j]).upper()
                if c not in used:
                    p = c
                    break
            if p is None:
                k = 2
                while (letters[0].upper() + str(k)) in used:
                    k += 1
                p = letters[0].upper() + str(k)
        used.add(p)
        pref[pg] = p
    return pref


def finalize_layout(rows, repo, cfg=None, branch=""):
    """Order rows sitemap-style (Home first, then site-nav order; hero-first + top-down
    within a page) and assign page-letter-prefix slot ids (H-01, H-02, ...). Cosmetic only:
    never touches options/selected/status/keyword data."""
    cfg = cfg or {}
    nav = _nav_page_order(repo, cfg, branch)
    pp = [str(x).lower() for x in (cfg.get("page_paths") or {}).keys()]

    def pnorm(r):
        return ((r.get("page") or "").strip().lower()) or "_misc"

    def _navidx(pg):
        for i, slug in enumerate(nav):
            if pg == slug or (len(pg) >= 3 and (slug.startswith(pg) or pg.startswith(slug))):
                return i
        return None

    def prank(r):
        pg = pnorm(r)
        if pg in ("home", "index"):
            return (0, 0)
        if pg in ("_misc", ""):
            return (5, 0)
        ni = _navidx(pg)
        if ni is not None:
            return (1, ni)
        if pg in pp:
            return (2, pp.index(pg))
        return (3, 0)

    def herofirst(r):
        return 0 if (r.get("priority") == "HERO" or r.get("section") == "Hero banner") else 1

    for i, r in enumerate(rows):
        r["_scan_i"] = i
    ordered = sorted(rows, key=lambda r: (1 if r.get("removed") else 0,
                                          prank(r), pnorm(r), herofirst(r), r.get("_scan_i", 0)))
    pages_in_order = []
    for r in ordered:
        pg = r.get("page") or "Misc"
        if pg not in pages_in_order:
            pages_in_order.append(pg)
    pref = _page_prefixes(pages_in_order)
    ctr = {}
    for r in ordered:
        pg = r.get("page") or "Misc"
        ctr[pg] = ctr.get(pg, 0) + 1
        r["slot_id"] = "%s-%02d" % (pref[pg], ctr[pg])
        r.pop("_scan_i", None)
    return ordered


def scan(repo, cfg=None):
    cfg = cfg or {}
    if cfg.get("image_config"):
        return scan_image_config(repo, cfg["image_config"], cfg.get("cloud_prefix", ""), cfg.get("cloud_name", ""), cfg.get("repo_branch", ""))
    cloud_prefix = cfg.get("cloud_prefix", "")
    comp = cfg.get("cloud_component", "CloudImage")
    hero_file = (cfg.get("hero_file", "") or "").replace("\\", "/").lower()
    re_comp = re.compile(r'<' + re.escape(comp) + r'\b[^>]*?\b(?:publicId|public_id|src)\s*=\s*["\']([^"\']+)["\']', re.I | re.S)
    rows = []
    sid = 0
    occ_ct = {}

    def add(base, text, start, ref_type, image, alt="", wh=""):
        nonlocal sid
        sid += 1
        key = (base, ref_type)
        occ_ct[key] = occ_ct.get(key, 0) + 1
        head, copy = context_of(text, start)
        kw_source = " ".join(x for x in (head, alt, copy) if x).strip()
        rows.append({
            "slot_id": "S%03d" % sid,
            "file": "%s:%d" % (base, line_of(text, start)),
            "ref_type": ref_type,
            "occ": occ_ct[key],
            "current_image": image,
            "aspect_or_width": wh,
            "current_alt": alt,
            "intent_prompt": "",
            "page": page_of(base),
            "section": "",
            "_heading": head,
            "_copy": copy,
            "kw_source": kw_source,
            "text_hash": slotlock.text_hash((head + " " + alt).strip()),
        })

    def add_struct(base, jsonpath, image, alt=""):
        nonlocal sid
        sid += 1
        key = (base, "json")
        occ_ct[key] = occ_ct.get(key, 0) + 1
        kw_source = (alt or "").strip()
        jl = jsonpath.lower()
        is_hero = (hero_file and base.replace("\\", "/").lower() == hero_file and (".hero.slides[" in jl or jl.startswith("$.hero.slides")))
        rows.append({
            "slot_id": "S%03d" % sid,
            "file": "%s:%s" % (base, jsonpath),
            "ref_type": "json",
            "occ": occ_ct[key],
            "current_image": image,
            "aspect_or_width": "",
            "current_alt": alt or "",
            "intent_prompt": "",
            "page": page_of(base),
            "section": ("Hero banner" if is_hero else (jsonpath.lstrip("$.").split(".")[0].split("[")[0] if jsonpath else "")),
            "priority": ("HERO" if is_hero else ""),
            "_heading": "",
            "_copy": "",
            "kw_source": kw_source,
            "text_hash": slotlock.text_hash(alt or ""),
        })

    for path in walk(repo, cfg.get("skip_dirs", ())):
        ext = os.path.splitext(path)[1].lower()
        base = rel(repo, path)
        try:
            text = open(path, encoding="utf-8", errors="ignore").read()
        except Exception:
            continue
        # Scan comment-masked text so commented-out example code (e.g. a component's
        # usage-example docblock) isn't mistaken for a real placement; `text` (with
        # comments intact) is still passed to add() for context/heading lookup.
        scan_text = mask_comments(text) if (ext in IMG_EXT or ext in CFG_EXT) else text
        if ext in IMG_EXT:
            for m in RE_IMG.finditer(scan_text):
                tag = m.group(0)
                wm = RE_WH.search(tag)
                am = RE_ALT.search(tag)
                add(base, text, m.start(), "hardcoded", m.group(1),
                    am.group(1) if am else "", wm.group(1) if wm else "")
        if ext in CFG_EXT or ext in IMG_EXT:
            for m in RE_CFG.finditer(scan_text):
                add(base, text, m.start(), "config", m.group(1))
            # Cloudinary helper calls: cld("public_id") / cldSrcset("public_id")
            for m in RE_CLD.finditer(scan_text):
                add(base, text, m.start(), "cloud", m.group(1))
            # <CloudImage publicId="..."> component
            for m in re_comp.finditer(scan_text):
                am = RE_ALT.search(m.group(0))
                add(base, text, m.start(), "cloud", m.group(1), am.group(1) if am else "")
            # Reserved-but-unfilled slots (2026-08-22): `{ id: "...", alt: "..." }` array
            # entries and bare `<div data-cloudinary-id="...">` placeholders that never
            # got a real <img>. Filtered to ids that look like Cloudinary public_ids
            # (contain "/", and match cloud_prefix when one is configured) so this
            # doesn't fire on unrelated "id:" keys that are common in ordinary JS.
            seen_reserved = set()
            for m in RE_RESERVED.finditer(scan_text):
                pid = m.group(1)
                if "/" not in pid or (cloud_prefix and not pid.startswith(cloud_prefix)):
                    continue
                if pid in seen_reserved:
                    continue
                seen_reserved.add(pid)
                add(base, text, m.start(), "reserved_empty", pid, m.group(2))
            for m in RE_DATA_CLD_ID.finditer(scan_text):
                pid = m.group(1)
                if "/" not in pid or (cloud_prefix and not pid.startswith(cloud_prefix)):
                    continue
                if pid in seen_reserved:
                    continue
                seen_reserved.add(pid)
                tm = RE_ALT.search(m.group(0)) or re.search(r'\btitle\s*=\s*["\']([^"\']*)["\']', m.group(0), re.I)
                add(base, text, m.start(), "reserved_empty", pid, tm.group(1) if tm else "")
        if ext in MD_EXT:
            fm_hits = list(RE_FM_IMG.finditer(text))
            for m in fm_hits:
                add(base, text, m.start(), "frontmatter", m.group(2).strip())
            # 2026-08-22 fix: a catalog-style collection (any content/<collection>/*.md
            # directory whose sibling files use an `image:`/`photo:` frontmatter key at
            # all) where THIS entry has no such key was previously invisible to scan --
            # RE_FM_IMG only sees entries that already HAVE the field, so a card that
            # simply never got a photo assigned silently never became a slot (this is
            # how 13 of Noob District's 24 products went unnoticed). Detected here from
            # a `title:` frontmatter key with no image/photo key in the same file;
            # flagged as "reserved_empty" so review shows it as needing a photo, not as
            # done. Uses `title` + `description` as the keyword source since there's no
            # alt text to draw on.
            if not fm_hits:
                tm = re.search(r'^\s*title\s*:\s*["\']?([^"\'\n]+)["\']?\s*$', text, re.I | re.M)
                if tm:
                    dm = re.search(r'^\s*description\s*:\s*["\']?([^"\'\n]+)["\']?\s*$', text, re.I | re.M)
                    kw = tm.group(1).strip() + ((" — " + dm.group(1).strip()) if dm else "")
                    add(base, text, tm.start(), "reserved_empty", "", kw)
        if ext in JSON_EXT:
            bl = ("/" + base.lower() + "/")
            if os.path.basename(base).lower() not in SKIP_JSON and any(h in bl for h in CONTENT_HINTS):
                try:
                    obj = json.loads(text)
                except Exception:
                    obj = None
                if obj is not None:
                    acc = []
                    walk_json(obj, "$", cloud_prefix, acc)
                    for jp, img, alt in acc:
                        add_struct(base, jp, img, alt)
        pm = RE_PROMPT.search(text)
        if pm:
            for r in rows:
                if r["file"].startswith(base) and not r["intent_prompt"]:
                    r["intent_prompt"] = pm.group(0)[:200]
    # consolidate multi-slide hero (content JSON hero.slides[]) into ONE hero placement
    hero_rows = [r for r in rows if r.get("section") == "Hero banner"]
    if len(hero_rows) > 1:
        keep = hero_rows[0]
        keep["use_count"] = len(hero_rows)
        keep["slide_images"] = [r.get("current_image") for r in hero_rows]
        b = keep["file"].split(":")[0]
        keep["file"] = "%s:$.hero.slides" % b
        keep["occ"] = 1
        keep["text_hash"] = slotlock.text_hash("hero banner")
        drop = set(id(r) for r in hero_rows[1:])
        rows = [r for r in rows if id(r) not in drop]
    return rows


# ---------------------------------------------------------------- merge (Pass 2)
def _index(rows):
    by_key, by_loose, by_id = {}, {}, {}
    for r in rows:
        by_key.setdefault(slotlock.match_key(r), r)
        by_loose.setdefault(slotlock.loose_key(r), r)
        if r.get("slot_id"):
            by_id.setdefault(r["slot_id"], r)
    return by_key, by_loose, by_id


def merge_inventory(repo, existing_path, lock_path, cfg=None):
    cur = scan(repo, cfg)
    existing = json.load(open(existing_path, encoding="utf-8")) if os.path.exists(existing_path) else []
    lock_slots = slotlock.read_lock(lock_path).get("slots", {})
    ex_key, ex_loose, ex_id = _index(existing)

    merged, added, changed, kept = [], [], [], []
    matched = set()

    def find(c):
        for k in (slotlock.match_key(c),):
            if k in ex_key:
                return ex_key[k]
        if slotlock.loose_key(c) in ex_loose:
            return ex_loose[slotlock.loose_key(c)]
        return None

    for c in cur:
        m = find(c)
        if m is not None:
            matched.add(id(m))
            # refresh structural fields only; keep ALL reviewer data
            m["file"] = c["file"]
            m["occ"] = c.get("occ")
            if c.get("current_image"):
                m["current_image"] = c.get("current_image")
            for _pk in ("pages", "reuse", "placement_n"):
                if c.get(_pk) is not None:
                    m[_pk] = c.get(_pk)
                else:
                    m.pop(_pk, None)
            if c.get("current_alt") and not m.get("current_alt"):
                m["current_alt"] = c["current_alt"]
            base_hash = (lock_slots.get(slotlock.match_key(c)) or {}).get("text_hash") or m.get("text_hash")
            if base_hash and c.get("text_hash") and c["text_hash"] != base_hash:
                m["text_changed"] = True
                m["text_before"] = (lock_slots.get(slotlock.match_key(c)) or {}).get("kw_source") or m.get("kw_source", "")
                m["text_after"] = c.get("kw_source", "")
                sk = derive_keywords({**m, "kw_source": c.get("kw_source"),
                                      "_heading": c.get("_heading"), "_copy": c.get("_copy")})
                m["suggested_keywords"] = sk["keywords"]
                m["suggested_variants"] = sk["variants"]
                changed.append(m.get("slot_id"))
            else:
                m.pop("text_changed", None)
                m.pop("text_before", None)
                m.pop("text_after", None)
            m["text_hash"] = c.get("text_hash")
            m["kw_source"] = c.get("kw_source")
            m.pop("removed", None)
            m.pop("is_new", None)
            # auto-promote to "done" when the repo already shows a live image and
            # no explicit reviewer decision (done/recycle/manual) has been recorded.
            # Covers photos placed directly in the repo/CMS outside the picker tool,
            # so the Undecided count reflects slots that actually still need a photo.
            if m.get("current_image") and (m.get("status") in (None, "", "undecided")):
                m["status"] = "done"
            merged.append(m)
            kept.append(m.get("slot_id"))
        else:
            sk = derive_keywords(c)
            c["is_new"] = True
            c["slot_id"] = "ADD-" + hashlib.md5(slotlock.match_key(c).encode("utf-8")).hexdigest()[:6]
            # same auto-promotion for brand-new slots discovered this scan: if a
            # live image is already wired in (manual placement), treat as done.
            c["status"] = c.get("status") or ("done" if c.get("current_image") else "undecided")
            c["suggested_keywords"] = sk["keywords"]
            c["suggested_variants"] = sk["variants"]
            merged.append(c)
            added.append(c["slot_id"])

    # Ghost-duplicate guard: a markdown content-collection entry (reserved_empty /
    # frontmatter ref_type) carries exactly one real image slot per file. If that
    # file's classification flips between scans (e.g. an `image:` field gets added
    # after the file was first scanned empty), the match_key changes too -- so the
    # old empty row stops matching and would otherwise persist forever as a dangling
    # `removed:true` ghost under its own stale slot_id, while the real live row sits
    # under a different id. That inflated Undecided counts and could shadow the real
    # photo in the contact sheet. Drop an empty removed md-collection row outright
    # when this same file already has a live (non-removed) md-collection row --
    # nothing of value is lost, since it never held a real image.
    MD_SLOT_TYPES = ("reserved_empty", "frontmatter")
    live_md_files = {
        r["file"].split(":")[0]
        for r in merged
        if not r.get("removed") and r.get("ref_type") in MD_SLOT_TYPES
    }

    removed = []
    for r in existing:
        if id(r) not in matched:
            base_file = (r.get("file") or "").split(":")[0]
            if (r.get("ref_type") in MD_SLOT_TYPES
                    and not (r.get("current_image") or "").strip()
                    and base_file in live_md_files):
                continue  # superseded ghost -- drop, don't keep as a phantom slot
            r["removed"] = True
            removed.append(r.get("slot_id"))
            merged.append(r)

    report = {
        "scanned": len(cur), "existing": len(existing), "merged": len(merged),
        "added": added, "added_n": len(added),
        "text_changed": changed, "text_changed_n": len(changed),
        "removed": removed, "removed_n": len(removed),
        "kept_n": len(kept) - len(changed),
    }
    return merged, report


# ---------------------------------------------------------------- xlsx (legacy)
FILL = ["priority", "chosen_provider", "source_page", "direct_url", "photographer",
        "photographer_url", "license", "host_method", "proposed_filename", "new_alt",
        "source_wxh", "option_b_url", "verdict", "final_public_id", "notes"]
KNOWN = ["slot_id", "file", "ref_type", "current_image", "aspect_or_width",
         "current_alt", "intent_prompt"]


def write_xlsx(rows, path):
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill, Alignment
    except ImportError:
        print("openpyxl not installed; skipping xlsx")
        return
    wb = Workbook(); ws = wb.active; ws.title = "Image Inventory"
    headers = KNOWN + FILL
    ws.append(headers)
    for r in rows:
        ws.append([r.get(k, "") for k in KNOWN] + ["" for _ in FILL])
    for i, h in enumerate(headers, 1):
        c = ws.cell(row=1, column=i)
        c.font = Font(bold=True, color="FFFFFF", size=10)
        c.fill = PatternFill("solid", fgColor=("1F4E8F" if i <= len(KNOWN) else "C49A2E"))
        c.alignment = Alignment(horizontal="center", wrap_text=True, vertical="center")
    ws.freeze_panes = "B2"
    wb.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", required=True)
    ap.add_argument("--config", default="", help="config.json -> stack_profile (cloud prefix + component) for JSON/cld coverage")
    ap.add_argument("--out", default="inventory.json")
    ap.add_argument("--xlsx", default="")
    ap.add_argument("--merge", default="", help="existing inventory.json to merge into (Pass 2 rescan)")
    ap.add_argument("--report", default="merge_report.json")
    ap.add_argument("--lock", default="", help="image-slots.lock.json baseline (read + refresh)")
    ap.add_argument("--regen-sheet", default="")
    ap.add_argument("--manifest", default="")
    a = ap.parse_args()
    cfg = load_scan_cfg(a.config) if a.config else {}
    if a.merge and a.out == "inventory.json":
        a.out = a.merge
    if a.merge and not os.path.exists(a.merge):
        rows = scan(a.repo, cfg)
        rows = finalize_layout(rows, a.repo, cfg, cfg.get("repo_branch", ""))
        json.dump(rows, open(a.out, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        if a.lock:
            slotlock.write_lock(rows, a.lock)
        if a.regen_sheet:
            try:
                import contact_sheet
                cc = json.load(open(a.config, encoding="utf-8")) if a.config else {}
                _ws = cc.get("workspace_dir", "") or os.path.dirname(os.path.abspath(a.out))
                if not os.path.isdir(_ws):
                    # workspace_dir in config.json is often a Windows path (e.g. the device
                    # bridge's Linux shell), which won't resolve here — fall back to the
                    # actual output directory so catalog.json is still found and embedded.
                    _ws = os.path.dirname(os.path.abspath(a.out))
                _cat = contact_sheet.config_catalog(cc, _ws)
                _su = contact_sheet.config_live_url(cc)
                contact_sheet.build(a.out, a.regen_sheet, a.manifest or "", site_url=_su,
                    catalog=_cat, gen_version="S2.27", storage_key=cc.get("storage_key", ""),
                    schema_version=cc.get("schema_version", ""), site=cc.get("site", ""),
                    workspace=_ws, repo=cc.get("repo_path", ""), cloud_name=cc.get("cloudinary_cloud_name", ""))
            except Exception as e:
                print("sheet regen skipped:", e)
        print(json.dumps({"first_run": True, "slots": len(rows)}, indent=2))
        return

    if a.merge:
        rows, report = merge_inventory(a.repo, a.merge, a.lock or "image-slots.lock.json", cfg)
        rows = finalize_layout(rows, a.repo, cfg, cfg.get("repo_branch", ""))
        json.dump(rows, open(a.out, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        json.dump(report, open(a.report, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        if a.lock:
            slotlock.write_lock(rows, a.lock)
        if a.regen_sheet:
            try:
                import contact_sheet
                cc = json.load(open(a.config, encoding="utf-8")) if a.config else {}
                _ws = cc.get("workspace_dir", "") or os.path.dirname(os.path.abspath(a.out))
                if not os.path.isdir(_ws):
                    # workspace_dir in config.json is often a Windows path (e.g. the device
                    # bridge's Linux shell), which won't resolve here — fall back to the
                    # actual output directory so catalog.json is still found and embedded.
                    _ws = os.path.dirname(os.path.abspath(a.out))
                _cat = contact_sheet.config_catalog(cc, _ws)
                _su = contact_sheet.config_live_url(cc)
                contact_sheet.build(a.out, a.regen_sheet, a.manifest or "",
                    site_url=_su, catalog=_cat, storage_key=cc.get("storage_key", ""),
                    gen_version="S2.27", schema_version=cc.get("schema_version", ""),
                    site=cc.get("site", ""), workspace=_ws, repo=cc.get("repo_path", ""), cloud_name=cc.get("cloudinary_cloud_name", ""))
            except Exception as e:
                print("sheet regen skipped:", e)
        print(json.dumps({k: report[k] for k in
              ("scanned", "existing", "merged", "added_n", "text_changed_n", "removed_n", "kept_n")},
              indent=2))
        return

    rows = scan(a.repo, cfg)
    rows = finalize_layout(rows, a.repo, cfg, cfg.get("repo_branch", ""))
    json.dump(rows, open(a.out, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    if a.xlsx:
        write_xlsx(rows, a.xlsx)
    by = {}
    for r in rows:
        by[r["ref_type"]] = by.get(r["ref_type"], 0) + 1
    hero_n = sum(1 for r in rows if r.get("priority") == "HERO")
    summary = {"slots": len(rows), "by_ref_type": by, "hero_slides_detected": hero_n}
    # reconcile vs the committed baseline lock (trust check)
    lock_path = a.lock or os.path.join(a.repo, "image-slots.lock.json")
    if os.path.exists(lock_path):
        rec = reconcile(rows, lock_path)
        json.dump(rec, open("reconcile_report.json", "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        summary["reconcile"] = {"lock_slots": rec["lock_slots"], "matched": rec["matched"],
                                "missing_from_scan": rec["missing_n"], "new_in_scan": rec["new_n"]}
        if rec["missing_n"]:
            summary["reconcile"]["WARNING"] = "%d baseline slot(s) NOT found by scan (possible coverage regression) - see reconcile_report.json" % rec["missing_n"]
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
