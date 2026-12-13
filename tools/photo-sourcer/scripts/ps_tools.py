#!/usr/bin/env python3
"""photo-sourcer helper (26STU). Does the checking, counting and list-building that the
old web-photo-sourcer skill asked the model to do by hand. Standard library only.
It never searches a provider and never uploads; the bundled scripts and the connector do that.

Every sub-command prints ONE summary line last. Read that line; do not redo the work.

  preflight     Phase 0 checks: config, repo path, key presence (names only), deps,
                write-path test, peak-hours guard, optional network test
  state         per-slot checkpoint (state.json + DONE marker): init / mark / next / show
  check         inventory rules: options per slot, widths, duplicates, licence, host method,
                alt text and filename form, selected indices
  fold-status   fold a reviewer's status.json back into the inventory
  nimble-cache  keep only pexels.com/photo/<id> links from fetched results; write/merge the cache
  mcp-plan      connector path: list every upload (public_id, file URL, overwrite, invalidate)
  mcp-build     connector path: build manifest.json + credits.json from the returned URLs
  credits-check check the credits page against credits.json
"""
import argparse, datetime, importlib.util, json, os, re, shutil, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
KEYS = ("CLOUDINARY_URL", "PEXELS_API_KEY", "PIXABAY_API_KEY", "UNSPLASH_ACCESS_KEY")
PROVIDER_KEY = {"pexels": "PEXELS_API_KEY", "pixabay": "PIXABAY_API_KEY", "unsplash": "UNSPLASH_ACCESS_KEY"}
SELF_HOST = {"pexels", "pixabay", "ai", "own", "custom", "catalog"}
DRIVE_URL = "https://drive.usercontent.google.com/download?id={id}&export=download&confirm=t"
PEXELS_PHOTO = re.compile(r"https?://(?:www\.)?pexels\.com/photo/(?:[A-Za-z0-9%\-_]+-)?(\d+)/?", re.I)


def load_json(path):
    with open(path, "rb") as f:
        return json.loads(f.read().replace(b"\x00", b"").decode("utf-8-sig"))


def dump_json(path, obj):
    tmp = path + ".tmp-ps"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False)
    os.replace(tmp, path)
    load_json(path)  # re-read check


def env_file_keys(path):
    """Names of the keys set in an env file. Values are never returned or printed."""
    names = set()
    try:
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                if v.strip().strip('"').strip("'"):
                    names.add(k.strip())
    except (FileNotFoundError, OSError):
        return None
    return names


# ---------------------------------------------------------------- preflight
def cmd_preflight(a):
    stops, warns, notes = [], [], []
    try:
        cfg = load_json(a.config)
    except Exception as e:
        print(f"preflight: STOP config not readable ({e})")
        sys.exit(2)
    repo = a.repo or cfg.get("repo_path", "")
    if repo and os.path.isdir(repo):
        notes.append("repo ok")
    else:
        stops.append(f"repo path not found here: {repo!r} (map the Windows path to this shell with --repo)")

    # keys: --env-file > $WPS_ENV_FILE > ./.env ; existing env wins. Presence only.
    in_file = None
    for envp in (a.env_file, os.environ.get("WPS_ENV_FILE"), cfg.get("env_file"), os.path.join(os.getcwd(), ".env")):
        if envp and os.path.isfile(envp):
            in_file = env_file_keys(envp)
            break
    have = {k for k in KEYS if os.environ.get(k)} | (in_file or set())
    providers = [p.lower() for p in cfg.get("providers_enabled", ["pexels", "pixabay", "unsplash"])]
    missing = [PROVIDER_KEY[p] for p in providers if p in PROVIDER_KEY and PROVIDER_KEY[p] not in have]
    if "CLOUDINARY_URL" not in have:
        warns.append("CLOUDINARY_URL not set (fine only if placing through the Cloudinary connector)")
    if missing:
        warns.append("provider keys missing: " + ", ".join(missing))
    notes.append("env file " + ("read" if in_file is not None else "not found") + f", keys present: {len(have)}/{len(KEYS)}")
    if not cfg.get("cloudinary_cloud_name"):
        stops.append("config has no cloudinary_cloud_name")
    if not cfg.get("cloudinary_folder_prefix"):
        warns.append("config has no cloudinary_folder_prefix (scripts fall back to 'site')")

    # deps (scripts/requirements.txt + requests)
    lacking = [m for m, mod in (("cloudinary", "cloudinary"), ("openpyxl", "openpyxl"), ("Pillow", "PIL"), ("requests", "requests"))
               if importlib.util.find_spec(mod) is None]
    if lacking:
        warns.append("python packages missing: " + ", ".join(lacking) + " (pip install -r scripts/requirements.txt)")

    # write-path test (default run folder: PT convention 26PTU/<P>/photos/runs/<site>-<version>)
    wd = a.workdir or cfg.get("workspace_dir") or os.path.join(
        "photos", "runs", "%s-%s" % (cfg.get("site", "site"), cfg.get("version") or "v1"))
    if os.path.isdir(wd):
        baks = [f for f in os.listdir(wd) if ".bak" in f]
        if baks:
            warns.append("%d .bak file(s) in the live run folder; move them to <project>/archive/old-other/photo-runs/<run>/" % len(baks))
    lib = (cfg.get("catalogue") or {}).get("manual_base") or cfg.get("manual_base") or ""
    if lib and not os.path.isdir(lib):
        warns.append("library folder not found here: %r (expected <project>/photos/galleries)" % lib)
    for x in cfg.get("extra_libraries") or []:
        if not os.path.isdir(x):
            warns.append("extra library not found here: %r" % x)
    try:
        os.makedirs(wd, exist_ok=True)
        probe = os.path.join(wd, ".ps-write-test-%d.tmp" % os.getpid())
        with open(probe, "w") as f:
            f.write("ok")
        ok = open(probe).read() == "ok"
        try:
            os.remove(probe)
            notes.append("workdir writable")
        except OSError:
            notes.append("workdir writable (test file could not be removed: " + os.path.basename(probe) + ")")
        if not ok:
            stops.append("write-path test read back wrong content in " + wd)
    except OSError as e:
        stops.append(f"workdir not writable: {wd} ({e})")
    low = os.path.abspath(wd).replace("\\", "/").lower()
    if "/appdata/" in low or low.rstrip("/").endswith("/outputs"):
        warns.append("workdir looks like the hidden appdata/outputs folder; use the project's photos/runs/<site>-<version>/ folder")
    if "/photos/runs/" not in low + "/":
        warns.append("workdir is not under <project>/photos/runs/<site>-<version>/ (PT convention, plan §b)")

    # peak-hours guard (optional)
    g = cfg.get("offpeak_guard_utc") or {}
    now = datetime.datetime.strptime(a.now, "%Y-%m-%dT%H:%M") if a.now else datetime.datetime.utcnow()
    if g.get("enabled"):
        lo, hi = (g.get("block_weekday_hours") or [13, 19])[:2]
        if now.weekday() < 5 and lo <= now.hour < hi:
            stops.append(f"Skipped — Peak Hours ({now.strftime('%A %H:%M')} UTC is inside weekday {lo}:00–{hi}:00 UTC)")
        else:
            notes.append("off-peak")
    else:
        notes.append("peak guard off")

    # network (only when asked: one request, as the old Phase 0 item 8 did)
    net = "not tested"
    if a.net:
        import urllib.request, urllib.error
        try:
            urllib.request.urlopen("https://api.pexels.com", timeout=5)
            net = "DIRECT_OK"
        except urllib.error.HTTPError:
            net = "DIRECT_OK"      # the server answered, so HTTPS is open (a blocked sandbox fails before any answer)
        except Exception:
            net = "USE_NIMBLE"
        if net == "USE_NIMBLE":
            warns.append("provider APIs unreachable: use the Nimble path for search and the Cloudinary connector for placement"
                         + ("" if shutil.which("nimble") else "; nimble CLI not found (use the Nimble MCP search standard)"))
    for s in stops:
        print("  STOP " + s)
    for w in warns:
        print("  WARN " + w)
    verdict = "STOP" if stops else "OK"
    print(f"preflight: {verdict} — {len(stops)} stop(s), {len(warns)} warning(s); " + "; ".join(notes) + f"; network {net}")
    sys.exit(2 if stops else 0)


# ---------------------------------------------------------------- state
def slot_filled(r):
    return bool(r.get("options")) or bool(r.get("manual"))


def cmd_state(a):
    sp = a.state
    done_marker = os.path.join(os.path.dirname(os.path.abspath(sp)), "DONE")
    if a.action == "init":
        rows = load_json(a.inventory)
        ids = [r.get("slot_id") for r in rows if not r.get("removed")]
        old = load_json(sp) if os.path.exists(sp) else {}
        filled = [i for i in ids if i in set(old.get("filled", []))]
        if a.from_inventory:
            filled = [r.get("slot_id") for r in rows if not r.get("removed") and slot_filled(r)]
        st = {"filled": filled, "total": len(ids), "order": ids, "updated": time.strftime("%Y-%m-%dT%H:%M:%S")}
        dump_json(sp, st)
    else:
        if not os.path.exists(sp):
            print("state: FAIL no state.json; run 'state init' first")
            sys.exit(2)
        st = load_json(sp)
        if a.action == "mark":
            for sid in a.slots:
                if sid not in st.get("order", []):
                    print(f"state: FAIL unknown slot id {sid}")
                    sys.exit(2)
                if sid not in st["filled"]:
                    st["filled"].append(sid)
            st["updated"] = time.strftime("%Y-%m-%dT%H:%M:%S")
            dump_json(sp, st)
    remaining = [i for i in st.get("order", []) if i not in set(st["filled"])]
    if not remaining and st.get("total"):
        if not os.path.exists(done_marker):
            with open(done_marker, "w") as f:
                f.write("selection pass complete %s\n" % time.strftime("%Y-%m-%d %H:%M:%S"))
    nxt = remaining[0] if remaining else "none"
    tail = " — DONE marker present, nothing to do" if not remaining and st.get("total") else ""
    print(f"state: {len(st['filled'])}/{st.get('total', 0)} slots filled, {len(remaining)} remaining, next={nxt}{tail}")


# ---------------------------------------------------------------- check
def width_of_option(o):
    if isinstance(o.get("width"), (int, float)) and o["width"]:
        return int(o["width"])
    m = re.match(r"\s*(\d{2,5})\s*[x×]", str(o.get("source_wxh") or ""))
    return int(m.group(1)) if m else None


def width_of_slot(r, hero_w):
    s = str(r.get("aspect_or_width") or "")
    m = re.search(r"(?:w(?:idth)?\s*[=:]\s*)(\d{3,5})", s, re.I) or re.match(r"\s*(\d{3,5})\s*(?:[x×]\s*\d+|px)?\s*$", s)
    if m:
        return int(m.group(1))
    if str(r.get("priority") or "").upper() == "HERO":
        return hero_w
    return None


def photo_ident(o):
    for k in ("source_page", "direct_url"):
        v = str(o.get(k) or "").strip().lower().rstrip("/")
        if v:
            return re.sub(r"[?#].*$", "", v)
    return None


def cmd_check(a):
    rows = load_json(a.inventory)
    cfg = load_json(a.config) if a.config else {}
    hero_w = int(cfg.get("hero_width", 1920))
    issues, warns = [], []
    seen_photo, seen_alt, seen_name = {}, {}, {}
    slots = filled = 0
    for r in rows:
        if r.get("removed"):
            continue
        sid = r.get("slot_id")
        slots += 1
        opts = r.get("options") or []
        if opts:
            filled += 1
        prio = str(r.get("priority") or "").upper()
        use = int(r.get("use_count") or 1)
        if not opts:
            manual_only = bool(r.get("manual")) or str(r.get("status") or "").lower() == "manual"
            if a.require_filled and not manual_only:
                issues.append(f"{sid}: no options")
            continue
        n = len([o for o in opts if o.get("direct_url") or o.get("catalog_file") or o.get("thumb_url")])
        if prio == "HERO" and n < 4:
            issues.append(f"{sid}: HERO slot has {n} options (rule: 4–6)")
        elif prio == "HERO" and n > 16:
            issues.append(f"{sid}: HERO slot has {n} options (most a hero sheet shows is 4 per slide, 16)")
        elif prio == "HERO" and n > 6 and use <= 1:
            warns.append(f"{sid}: HERO slot has {n} options (rule: 4–6)")
        elif prio != "HERO" and n < 2:
            issues.append(f"{sid}: {n} option(s) (rule: 2 for a normal slot)")
        sw = width_of_slot(r, hero_w)
        idents = set()
        for i, o in enumerate(opts):
            prov = str(o.get("provider") or "").lower()
            host = str(o.get("host_method") or "").lower()
            if prov == "unsplash" and host != "hotlink":
                issues.append(f"{sid}[{i}]: Unsplash option must be host_method=hotlink (rehosting is forbidden)")
            if prov in ("pexels", "pixabay") and host not in ("cloudinary", ""):
                issues.append(f"{sid}[{i}]: {prov} option must be host_method=cloudinary")
            if prov == "pixabay" and host == "hotlink":
                issues.append(f"{sid}[{i}]: Pixabay may not be hotlinked")
            if prov in ("pexels", "pixabay", "unsplash") and not o.get("license"):
                issues.append(f"{sid}[{i}]: no licence recorded")
            if prov == "unsplash" and not o.get("download_location"):
                warns.append(f"{sid}[{i}]: Unsplash option has no download_location (needed for the download ping)")
            if prov in ("pexels", "pixabay", "unsplash") and not o.get("source_page"):
                warns.append(f"{sid}[{i}]: no source_page (credit cannot be traced)")
            ow = width_of_option(o)
            if sw and ow and ow < sw:
                issues.append(f"{sid}[{i}]: option is {ow}px wide, slot renders at {sw}px")
            if prov == "pixabay" and sw and sw > 1280:
                warns.append(f"{sid}[{i}]: Pixabay free tier caps at 1280px; slot needs {sw}px (use Pexels original or AI)")
            ident = photo_ident(o)
            if ident:
                if ident in idents:
                    warns.append(f"{sid}[{i}]: same photo appears twice in this slot")
                idents.add(ident)
        sel = r.get("selected")
        if sel is None:
            warns.append(f"{sid}: no `selected` (default is the first {use})")
            sel = list(range(min(use, len(opts))))
        if len(sel) > use and not r.get("hero_slots"):
            issues.append(f"{sid}: {len(sel)} selected but use_count is {use}")
        for idx in sel:
            if not (isinstance(idx, int) and 0 <= idx < len(opts)):
                issues.append(f"{sid}: selected index {idx} is out of range")
                continue
            ident = photo_ident(opts[idx])
            if ident:
                seen_photo.setdefault(ident, []).append(sid)
        alt = str(r.get("new_alt") or "").strip()
        if not alt:
            issues.append(f"{sid}: no new_alt")
        else:
            if len(alt) > 125:
                issues.append(f"{sid}: alt is {len(alt)} characters (max 125)")
            if re.search(r"\b(image|photo|picture) of\b", alt, re.I):
                issues.append(f"{sid}: alt says 'image of' / 'photo of'")
            if re.search(r"\b(photo by|pexels|pixabay|unsplash)\b", alt, re.I):
                issues.append(f"{sid}: alt carries a credit (credits go on the credits page only)")
            seen_alt.setdefault(alt.lower(), []).append(sid)
        name = str(r.get("proposed_filename") or "").strip()
        if not name:
            issues.append(f"{sid}: no proposed_filename")
        else:
            stem = re.sub(r"\.(jpe?g|png|webp|gif)$", "", name, flags=re.I)
            if not re.fullmatch(r"[a-z0-9]+(?:[-_][a-z0-9]+)*", stem):
                issues.append(f"{sid}: filename '{name}' is not lowercase with hyphens and no spaces")
            seen_name.setdefault((str(r.get("page") or "").lower(), stem), []).append(sid)
        if not r.get("page"):
            warns.append(f"{sid}: no `page` (Cloudinary sub-folder falls back to a guess)")
    for ident, sids in seen_photo.items():
        if len(set(sids)) > 1:
            issues.append(f"same photo selected in {', '.join(sorted(set(sids)))}: {ident}")
    for alt, sids in seen_alt.items():
        if len(sids) > 1:
            issues.append(f"same alt text on {', '.join(sids)}")
    for (page, stem), sids in seen_name.items():
        if len(sids) > 1:
            issues.append(f"same public id ({page}/{stem}) on {', '.join(sids)}")
    for i in issues:
        print("  ISSUE " + i)
    if a.verbose:
        for w in warns:
            print("  WARN  " + w)
    print(f"check: {'FAIL' if issues else 'OK'} — {slots} slots, {filled} with options, "
          f"{len(issues)} issue(s), {len(warns)} warning(s)" + ("" if a.verbose or not warns else " (use --verbose to list warnings)"))
    sys.exit(1 if issues else 0)


# ---------------------------------------------------------------- fold-status
def cmd_fold_status(a):
    rows = load_json(a.inventory)
    status = load_json(a.status)
    by = {s.get("slot_id"): s for s in status}
    hit = 0
    counts = {}
    for r in rows:
        s = by.pop(r.get("slot_id"), None)
        if not s:
            continue
        hit += 1
        for k in ("status", "recycle_count", "recycle_status", "keyword_groups"):
            if k in s and s[k] not in (None, ""):
                r[k] = s[k]
            elif k in s and k in ("recycle_status",) and k in r and s[k] == "":
                pass  # an empty recycle_status in the export never wipes the inventory value
        counts[r.get("status", "undecided")] = counts.get(r.get("status", "undecided"), 0) + 1
    dump_json(a.out, rows)
    unknown = sorted(k for k in by if k)
    c = ", ".join(f"{k} {v}" for k, v in sorted(counts.items()))
    print(f"fold-status: {hit}/{len(rows)} slots updated ({c}); {len(unknown)} status row(s) had no matching slot"
          + (f" ({', '.join(unknown[:8])})" if unknown else "") + f" -> {a.out}")


# ---------------------------------------------------------------- nimble-cache
def urls_in(obj):
    out = []
    if isinstance(obj, str):
        out += re.findall(r"https?://[^\s\"'<>)\]]+", obj)
    elif isinstance(obj, dict):
        for v in obj.values():
            out += urls_in(v)
    elif isinstance(obj, list):
        for v in obj:
            out += urls_in(v)
    return out


def cmd_nimble_cache(a):
    raw = load_json(a.raw)
    cache = load_json(a.cache) if os.path.exists(a.cache) else {}
    if not isinstance(raw, dict):
        print("nimble-cache: FAIL --raw must be a JSON object {query: results}")
        sys.exit(2)
    kept = dropped = 0
    empty = []
    for q, res in raw.items():
        have = {x.get("url") for x in cache.get(q, []) if isinstance(x, dict)}
        new = []
        for u in urls_in(res):
            m = PEXELS_PHOTO.match(u)
            if not m:
                dropped += 1
                continue
            clean = re.sub(r"[?#].*$", "", u).rstrip("/") + "/"
            if clean not in have:
                have.add(clean)
                new.append({"url": clean})
        kept += len(new)
        cache[q] = cache.get(q, []) + new
        if not cache[q]:
            empty.append(q)
    dump_json(a.cache, cache)
    missing = []
    if a.queries:
        qs = load_json(a.queries)
        qs = qs if isinstance(qs, list) else list(qs)
        qs = [x.get("query") if isinstance(x, dict) else x for x in qs]
        missing = [q for q in qs if q and q not in cache]
        if a.missing_out:
            dump_json(a.missing_out, missing)
    print(f"nimble-cache: {len(raw)} quer{'y' if len(raw) == 1 else 'ies'} read, {kept} Pexels photo link(s) kept, "
          f"{dropped} other link(s) dropped, {len(empty)} with no photo link, cache now holds {len(cache)} quer"
          f"{'y' if len(cache) == 1 else 'ies'}" + (f", {len(missing)} still to fetch" if a.queries else ""))


# ---------------------------------------------------------------- mcp-plan / mcp-build
def _place_helpers():
    sys.path.insert(0, HERE)
    import place_images as pi   # reuse the reference convention; only stdlib at import time
    return pi


def cells_for_slot(pi, r, sel, cfg):
    """Same choice logic as place_images.place(): which images a slot places, at which slide."""
    options = pi.opts_of(r)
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
        return []
    if not options and not overrides:
        return []
    use = int(r.get("use_count") or 1)
    hero_slots = sel.get("hero_slots") or {}

    def _slide(idx, pos):
        if hero_slots:
            v = hero_slots.get(str(idx), hero_slots.get(idx))
            try:
                return int(v) if v else pos
            except (TypeError, ValueError):
                return pos
        return pos
    cells = []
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
    return cells


def cmd_mcp_plan(a):
    pi = _place_helpers()
    rows = load_json(a.inventory)
    cfg = load_json(a.config)
    prefix = cfg.get("cloudinary_folder_prefix", "site")
    hero_w = int(cfg.get("hero_width", 1920))
    only = set(x.strip() for x in (a.only or "").split(",") if x.strip())
    sel_map = {s.get("slot_id"): s for s in load_json(a.selections)} if a.selections and os.path.exists(a.selections) else {}
    drive = load_json(a.drive_ids) if a.drive_ids else {}
    plan, need_drive, refused = [], [], []
    for r in rows:
        sid = r.get("slot_id")
        if only and sid not in only:
            continue
        cells = cells_for_slot(pi, r, sel_map.get(sid, {}), cfg)
        if not cells:
            continue
        section = pi.section_of(r)
        base = pi.stem_of(r.get("proposed_filename") or sid)
        multi = int(r.get("use_count") or 1) > 1
        for (slide, kind, msrc, o) in cells:
            name = f"{base}-{slide}" if multi else base
            item = {"slot_id": sid, "slide": slide, "public_id": f"{prefix}/{section}/{name}",
                    "overwrite": True, "invalidate": True, "file": None}
            local = None
            if kind == "manual":
                item["kind"] = "manual"
                item["source_label"] = "data-uri" if str(msrc).startswith("data:") else msrc
                if str(msrc).startswith(("http://", "https://")):
                    item["file"] = msrc
                else:
                    local = "data-uri" if str(msrc).startswith("data:") else os.path.basename(str(msrc).replace("\\", "/"))
            else:
                host = (o.get("host_method") or r.get("host_method") or "cloudinary").lower()
                item["provider"] = o.get("provider")
                item["credit"] = {k: o.get(k) for k in ("provider", "photographer", "photographer_url", "source_page", "license")}
                if o.get("provider") == "catalog" or (not o.get("direct_url") and o.get("catalog_file")):
                    item["kind"] = "catalog"
                    local = os.path.basename(str(o.get("catalog_file") or o.get("source_page") or "").replace("\\", "/"))
                elif host == "hotlink":
                    item["kind"] = "hotlink"
                    item["url"] = pi.unsplash_sized(o["direct_url"], width=hero_w)
                    item["download_location"] = o.get("download_location")
                    item.pop("overwrite"); item.pop("invalidate")
                else:
                    item["kind"] = "stock"
                    item["file"] = o.get("direct_url")
            if local is not None:
                if local == "data-uri":
                    refused.append(f"{sid}: browsed file is a base64 data-URI; save it into the Drive-shared folder and reference it by filename")
                    item["needs"] = "a Drive-hosted file (data-URIs are not uploaded on the connector path)"
                else:
                    item["drive_filename"] = local
                    fid = drive.get(local)
                    if fid:
                        item["file"] = DRIVE_URL.format(id=fid)
                    else:
                        need_drive.append(local)
                        item["needs"] = "Google Drive file id (Drive connector search_files by filename)"
            plan.append(item)
    dump_json(a.out, plan)
    uploads = [p for p in plan if p["kind"] != "hotlink"]
    ready = [p for p in uploads if p.get("file")]
    if need_drive and a.need_out:
        dump_json(a.need_out, sorted(set(need_drive)))
    for x in refused:
        print("  STOP " + x)
    print(f"mcp-plan: {len(plan)} image(s) in {len({p['slot_id'] for p in plan})} slot(s); {len(ready)}/{len(uploads)} uploads ready, "
          f"{len(set(need_drive))} need a Drive file id, {len(refused)} data-URI refused, "
          f"{len(plan) - len(uploads)} Unsplash hotlink(s) (no upload) -> {a.out}")


def cmd_mcp_build(a):
    plan = load_json(a.plan)
    results = load_json(a.results)          # {public_id: secure_url}  or  [{public_id, secure_url|url}]
    if isinstance(results, list):
        results = {x.get("public_id"): (x.get("secure_url") or x.get("url")) for x in results}
    rows = {r.get("slot_id"): r for r in load_json(a.inventory)}
    ledger = {}
    if os.path.exists(a.credits):
        try:
            old = load_json(a.credits)
            if isinstance(old, dict):
                ledger = old
        except Exception:
            pass
    creditable = {"pexels", "pixabay", "unsplash"}
    by_slot, order = {}, []
    for p in plan:
        if p["slot_id"] not in by_slot:
            order.append(p["slot_id"])
        by_slot.setdefault(p["slot_id"], []).append(p)
    manifest, missing = [], []
    for sid in order:
        r = rows.get(sid, {})
        images, slot_credits = [], []
        for p in sorted(by_slot[sid], key=lambda x: x.get("slide") or 0):
            if p["kind"] == "hotlink":
                img = {"alt": r.get("new_alt"), "host_method": "hotlink", "provider": p.get("provider"),
                       "url": p.get("url"), "download_pinged": bool(a.pinged)}
            else:
                url = results.get(p["public_id"])
                if not url:
                    missing.append(p["public_id"])
                img = {"alt": r.get("new_alt"), "host_method": "cloudinary"}
                if p["kind"] == "manual":
                    img.update({"provider": "custom", "source": p.get("source_label")})
                elif p["kind"] == "catalog":
                    img["provider"] = "own"
                else:
                    img["provider"] = p.get("provider")
                img.update({"public_id": p["public_id"], "url": url})
                if not url:
                    img["error"] = "no upload result for this public_id"
            images.append(img)
            c = p.get("credit") or {}
            if p["kind"] in ("stock", "hotlink") and str(c.get("provider") or "").lower() in creditable:
                slot_credits.append(c)
        ledger[sid] = slot_credits          # REPLACE this slot's credits (add/remove on change)
        manifest.append({"slot_id": sid, "file": r.get("file"), "page": r.get("page"),
                         "section": r.get("section"), "use_count": len(images),
                         "alt": r.get("new_alt"), "images": images})
    if missing and not a.allow_missing:
        for m in missing:
            print("  MISSING " + m)
        print(f"mcp-build: FAIL — {len(missing)} upload result(s) missing; nothing written (re-upload those, or use --allow-missing)")
        sys.exit(1)
    dump_json(a.out, manifest)
    dump_json(a.credits, ledger)
    if a.lock:
        sys.path.insert(0, HERE)
        import slotlock
        placed = {m["slot_id"]: (m["images"][0].get("public_id") or m["images"][0].get("url")) for m in manifest if m["images"]}
        slotlock.write_lock(list(rows.values()), a.lock,
                            image_of=lambda r: placed.get(r.get("slot_id")) or r.get("final_public_id") or r.get("current_image"))
    print(f"mcp-build: {len(manifest)} slot(s), {sum(len(m['images']) for m in manifest)} image(s), "
          f"{sum(1 for v in ledger.values() if v)} credited slot(s) in the ledger, {len(missing)} missing"
          + (", lock written" if a.lock else "") + f" -> {a.out}, {a.credits}")


# ---------------------------------------------------------------- credits-check
def cmd_credits_check(a):
    led = load_json(a.credits)
    entries = []
    if isinstance(led, dict):
        for v in led.values():
            entries.extend(v or [])
    else:
        entries = led
    page = open(a.page, encoding="utf-8", errors="replace").read()
    low = page.lower()
    provs = {str(c.get("provider") or "").lower() for c in entries}
    issues = []
    if "pexels" in provs and not ("photos provided by" in low and "pexels.com" in low):
        issues.append('no prominent "Photos provided by Pexels" link')
    if "pixabay" in provs and not ("pixabay" in low and "pixabay.com" in low):
        issues.append("no Pixabay source acknowledgement")
    if "unsplash" in provs and "unsplash" not in low:
        issues.append("no Unsplash credit")
    names = set()
    for c in entries:
        if str(c.get("provider") or "").lower() not in ("pexels", "pixabay", "unsplash"):
            continue
        ph = str(c.get("photographer") or "").strip()
        if not ph or ph.lower() == "unknown":
            issues.append(f"photographer missing for {c.get('source_page') or c.get('provider')} (enrich from the source page)")
            continue
        names.add(ph)
        if ph.lower() not in low:
            issues.append(f"photographer not on the page: {ph}")
        link = str(c.get("photographer_url") or c.get("source_page") or "")
        if link and link.lower().rstrip("/") not in low:
            issues.append(f"no link for {ph}")
    for i in issues:
        print("  ISSUE " + i)
    print(f"credits-check: {'FAIL' if issues else 'OK'} — {len(entries)} credit entr{'y' if len(entries) == 1 else 'ies'}, "
          f"{len(names)} photographer(s), providers: {', '.join(sorted(p for p in provs if p)) or 'none'}, {len(issues)} issue(s)")
    sys.exit(1 if issues else 0)


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("preflight")
    p.add_argument("--config", required=True)
    p.add_argument("--workdir", default="", help="run folder (default: the config's workspace_dir, else photos/runs/<site>-<version>)")
    p.add_argument("--repo", default="", help="repo path as seen from THIS shell, if it differs from the config")
    p.add_argument("--env-file", default="")
    p.add_argument("--net", action="store_true", help="also test one HTTPS request to the Pexels API host")
    p.add_argument("--now", default="", help="UTC time YYYY-MM-DDTHH:MM for the peak guard (default: now)")
    p.set_defaults(fn=cmd_preflight)

    p = sub.add_parser("state")
    p.add_argument("action", choices=["init", "mark", "next", "show"])
    p.add_argument("slots", nargs="*")
    p.add_argument("--state", default="state.json"); p.add_argument("--inventory", default="inventory.json")
    p.add_argument("--from-inventory", action="store_true", help="init: count a slot as filled when it already has options")
    p.set_defaults(fn=cmd_state)

    p = sub.add_parser("check")
    p.add_argument("--inventory", required=True); p.add_argument("--config", default="")
    p.add_argument("--require-filled", action="store_true", help="a slot with no options is an issue (use before the contact sheet)")
    p.add_argument("--verbose", action="store_true")
    p.set_defaults(fn=cmd_check)

    p = sub.add_parser("fold-status")
    p.add_argument("--inventory", required=True); p.add_argument("--status", required=True); p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_fold_status)

    p = sub.add_parser("nimble-cache")
    p.add_argument("--raw", required=True, help="{query: whatever the search tool returned (urls, objects or text)}")
    p.add_argument("--cache", required=True, help="cache file to create or merge into: {query: [{url}]}")
    p.add_argument("--queries", default="", help="q.json from recycle.py --enumerate-queries, or misses.json")
    p.add_argument("--missing-out", default="")
    p.set_defaults(fn=cmd_nimble_cache)

    p = sub.add_parser("mcp-plan")
    p.add_argument("--inventory", required=True); p.add_argument("--config", required=True)
    p.add_argument("--selections", default=""); p.add_argument("--only", default="")
    p.add_argument("--drive-ids", default="", help="{filename: Google Drive FILE_ID} for manual/catalogue files")
    p.add_argument("--need-out", default="", help="write the filenames that still need a Drive id here")
    p.add_argument("--out", default="upload_plan.json")
    p.set_defaults(fn=cmd_mcp_plan)

    p = sub.add_parser("mcp-build")
    p.add_argument("--plan", required=True); p.add_argument("--results", required=True)
    p.add_argument("--inventory", required=True)
    p.add_argument("--out", default="manifest.json"); p.add_argument("--credits", default="credits.json")
    p.add_argument("--lock", default=""); p.add_argument("--allow-missing", action="store_true")
    p.add_argument("--pinged", action="store_true", help="the Unsplash download ping was sent for the hotlinked images")
    p.set_defaults(fn=cmd_mcp_build)

    p = sub.add_parser("credits-check")
    p.add_argument("--credits", required=True); p.add_argument("--page", required=True)
    p.set_defaults(fn=cmd_credits_check)

    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
