#!/usr/bin/env python3
"""Photo sheet v1.14 (web-photo-sourcer).

v1.14 hero changes (on top of v1.13 — synonym retry is in recycle.py):
  • HERO = pick ANY 4 from ANY slide's options (checkboxes capped at 4 across the whole
    hero + the slide-order # box). So if slide 2 has two good photos, use both. The 4
    per-slide keyword fields stay (for search/recycle); they just organise the options.
  • PER-SLIDE RECYCLE toggle: each hero slide has a "↻ recycle" checkbox. Only ticked
    slides go into `recycle_groups` on export, so recycle.py re-searches just those —
    not every slide each time. Untouched slides keep their photos.

Everything else from v1.13 carries over (status persists via md5 key + inventory
status/rc, Save-status, Gallery filter/delete, nested keyword groups, recycle
Updated/Failed badges + filters, defaulting, mobile warning).
"""
import argparse, json, html, os, re, hashlib, time
SHEET_VERSION = "C2.18"   # contact-sheet UI stream (independent of settings S-version)

SITE_URL = ""   # C2.18 (PT, 2026-12-13): no site default; set by --site-url or the run config


def config_live_url(c):
    """Live URL for the per-slot link: netlify.site_url for netlify/preview targets,
    else site_url, else the flat-schema site_url_label."""
    nl = (c.get("netlify") or {})
    if c.get("live_target") in ("netlify", "preview") and nl.get("site_url"):
        return nl["site_url"]
    return c.get("site_url") or c.get("site_url_label") or nl.get("site_url") or ""


def config_catalog(c, workspace=""):
    """catalog.json: the project library (catalogue.manual_base / manual_base) first, then the run folder."""
    import os as _os
    cat = c.get("catalogue") or {}
    base = cat.get("manual_base") or c.get("manual_base") or ""
    cf = cat.get("catalog_file") or "catalog.json"
    for p in ([_os.path.join(base, cf)] if base else []) + ([_os.path.join(workspace, "catalog.json")] if workspace else []):
        if _os.path.exists(p):
            return p
    return ""

# Catalogue match support (mirrors catalog.py score()/SYN so the Manual ↗ popup
# ranks the same way the server-side recycle path does).
CAT_SYN = {
    "lounger": "sun-lounger", "loungers": "sun-lounger", "lounge": "lounge-chair",
    "chairs": "chair", "tables": "table", "lights": "lighting", "lamp": "table-lamp",
    "lamps": "lighting", "pendant": "pendant-light", "baskets": "basket",
    "dining": "dining-set", "outdoor": "outdoor-furniture", "indoor": "indoor-furniture",
    "sofas": "sofa", "daybeds": "daybed", "kitchenware": "kitchenware", "decor": "decor",
    "weaving": "weaving-textiles", "textiles": "textile", "wicker": "rattan",
}
def _cat_terms(phrase):
    out = []
    for w in re.sub(r"[^a-z0-9 ]", " ", str(phrase or "").lower()).split():
        out.append(CAT_SYN.get(w, w))
    return out


def esc(x):
    return html.escape(str(x if x is not None else ""))


def live_path(slot):
    """Map a slot to its path (+ section anchor where known) on the live site."""
    page = (slot.get("page") or "").lower()
    sec = (slot.get("section") or "").lower()
    file = (slot.get("file") or "").lower()
    if "about" in page:
        if "story" in sec:
            return "/about#story"
        if "team" in sec:
            return "/about#team"
        if "vision" in sec or "values" in sec or "ceo" in sec:
            return "/about#values"
        # `section` is blank for every real about.astro slot the scanner has ever
        # produced (verified 2026-08-22, brief 10) — the checks above never actually
        # fire. Fall back to the file:line the scan recorded, matched against
        # about.astro's real id="story"/"values"/"team" boundaries (44/71/92).
        # Slots above line 44 (the intro/CEO photos) have no section id to jump to.
        m = re.search(r":(\d+)$", file)
        line_no = int(m.group(1)) if m else 0
        if line_no:
            if line_no >= 92:
                return "/about#team"
            if line_no >= 71:
                return "/about#values"
            if line_no >= 44:
                return "/about#story"
        return "/about"
    if "service" in page:
        if "page hero" in sec or "hero" in sec:
            if "container" in sec:
                return "/services/container-export"
            if "manufactur" in sec:
                return "/services/manufacturing"
            if "quality" in sec or "qc" in sec:
                return "/services/quality-control"
            if "project" in sec:
                return "/services/projects"
            if "sourcing" in sec:
                return "/services/sourcing"
        return "/services"
    if "home" in page:
        # Home has several image slots on one URL (brief 10, 2026-08-22) — anchor by
        # the component file each slot actually lives in, since `section` is usually
        # blank for these slots. Keep in sync with the `id` attrs added to
        # src/components/home/*.astro.
        if "home.json" in file or "hero" in file:
            return "/#hero"
        if "clientgallery" in file:
            return "/#gallery"
        if "qcpillar" in file:
            return "/#qc"
        if "whoweserve" in file:
            return "/#who-we-serve"
        if "sourcingpillar" in file:
            return "/#sourcing"
        if "bigidea" in file:
            return "/#big-idea"
        if "statsstrip" in file:
            return "/#stats"
        if "howitworks" in file:
            return "/#how-it-works"
        if "certifications" in file:
            return "/#certifications"
        if "testimonials" in file:
            return "/#testimonials"
        if "ctabanner" in file:
            return "/#cta"
        return "/"
    if "network" in page:
        # Same idea for Network's two on-page slots (brief 10). network.astro's
        # map hero (id="map") sits before its capabilities section (id="capability-gallery")
        # in source order, so use the file:line the scan recorded rather than a
        # hardcoded section name — robust to future edits reshuffling line numbers,
        # as long as the map hero stays above the capabilities section.
        m = re.search(r":(\d+)$", file)
        line_no = int(m.group(1)) if m else 0
        if line_no and line_no < 50:
            return "/network#map"
        if line_no:
            return "/network#capability-gallery"
        return "/network"
    if "sustainab" in page:
        return "/sustainability#materials"
    for k, v in (("product", "/products"),
                 ("project", "/projects"), ("blog", "/blog"), ("contact", "/contact")):
        if k in page:
            return v
    return "/"


def opts_of(slot):
    if slot.get("options"):
        return slot["options"]
    if slot.get("direct_url"):
        return [{k: slot.get(k) for k in ("provider", "direct_url", "source_page",
                 "photographer", "photographer_url", "license", "source_wxh")}]
    return []


def slot_keywords(slot):
    for k in ("search_query", "keywords", "recycled_keywords", "intent_prompt"):
        v = slot.get(k)
        if v:
            return str(v)
    alt = slot.get("new_alt") or slot.get("current_alt") or ""
    return re.sub(r"\s+", " ", str(alt)).strip()[:90]


def keyword_groups(slot, is_hero):
    """Hero renders one slide keyword-set per group; group count follows use_count
    (was hardcoded to 4). Existing typed groups are preserved and padded up to N."""
    use = int(slot.get("use_count") or 1)
    n = use if is_hero else 1
    base = slot_keywords(slot)
    kg = slot.get("keyword_groups")
    if kg:
        kg = [str(x) for x in kg]
        if is_hero and len(kg) < n:
            kg = kg + [""] * (n - len(kg))
        return kg
    return [base] * n if is_hero else [base]


def opt_cell(sid, gi, o, use, checked="", order=""):
    """Checkbox pick (capped at use) + order # box when use>1. Used for ALL slots.
    checked/order pre-fill the pick + slide-order from the inventory (hero)."""
    if o:
        thumb = esc(o.get("thumb_url") or o.get("direct_url") or "")
        durl = esc(o.get("direct_url") or "")
        prov = esc(o.get("provider") or "—")
        _pl = (o.get("provider") or "").strip().lower()
        pbucket = _pl if _pl in ("pexels","pixabay","unsplash") else "manual"
        cap = f"{esc(o.get('photographer') or '—')} · {esc(o.get('source_wxh') or '')}<br>{esc(o.get('license') or '')}"
        empty = ""
        copybtn = (f'<button type="button" class="copyurl" data-url="{durl}" title="Copy this image URL">⧉ URL</button>' if durl else "")
    else:
        thumb = ""; durl = ""; prov = "EMPTY"; cap = "no stock — browse your own"; empty = "empty"; copybtn = ""; pbucket = "empty"
    ov = f'value="{order}"' if order != "" else ""
    ord_input = (f'<input type="number" class="ord" data-slot="{sid}" data-i="{gi}" min="1" max="{use}" {ov} placeholder="#" title="slide order">' if use > 1 else "")
    return f"""
        <label class="opt {empty}{' sel' if checked else ''}" data-slot="{sid}" data-i="{gi}" data-durl="{durl}" data-prov="{pbucket}">
          <input type="checkbox" class="pick" name="sel_{sid}" value="{gi}" data-max="{use}" {checked}>
          {ord_input}
          <span class="badge">{prov}</span>
          {copybtn}
          <img class="thumb" loading="lazy" src="{thumb}" data-osrc="{thumb}" alt="">
          <span class="cap">{cap}</span>
          <span class="browsewrap">
            <input type="file" accept="image/*" class="browse" data-slot="{sid}" data-i="{gi}">
            <span class="browsebtn">⤓ Browse</span>
          </span>
          <input type="text" class="opturl" data-slot="{sid}" data-i="{gi}" placeholder="…or paste image URL"><button type="button" class="loadurl" data-slot="{sid}" data-i="{gi}" title="load &amp; preview this URL">▶ load</button>
        </label>"""


def group_block(sid, g, kw, cells_html, is_hero, extra, defaulted):
    label = (f"Slide {g+1}" if is_hero else f"Keyword set {g+1}")
    cls = "kgroup" + (" hero4" if is_hero else "") + (" extra" if extra else "")
    style = ' style="display:none"' if extra else ""
    dtag = ('<span class="defaulttag"' + ('' if defaulted else ' hidden') + '>defaulted to slide 1</span>') if (is_hero and g >= 1) else ''
    rgsel = (f'<label class="rgsel-wrap" title="re-search only this slide on recycle"><input type="checkbox" class="rgsel" data-slot="{sid}" data-g="{g}"> ↻ recycle slide</label>' if is_hero else '')
    remk = ('<button type="button" class="remkw" title="remove this keyword set">✕</button>' if (not is_hero and g >= 1) else '')
    return f"""
      <div class="{cls}" data-slot="{sid}" data-g="{g}"{style}>
        <div class="kghead"><span class="kglabel">{label}</span>
          <input class="kwg" data-slot="{sid}" data-g="{g}" value="{esc(kw)}" placeholder="keywords for this set">
          {dtag}{rgsel}{remk}
          <span class="searchlinks">scan:
            <a class="slink" data-prov="pexels" target="_blank" rel="noopener">Pexels ↗</a>
            <a class="slink" data-prov="pixabay" target="_blank" rel="noopener">Pixabay ↗</a>
            <a class="slink" data-prov="unsplash" target="_blank" rel="noopener">Unsplash ↗</a>
            <a class="slink catlink" data-slot="{sid}" data-g="{g}" title="browse your photo catalogue for these keywords">Manual ↗</a>
          </span>
        </div>
        <div class="opts">{cells_html}</div>
      </div>"""


def card(slot, current=None):
    sid = esc(slot.get("slot_id"))
    prio = esc(slot.get("priority") or "Med")
    options = opts_of(slot)
    _dss = "".join(f'<button type="button" class="dss on" data-slot="{sid}" data-prov="{p}">{p}</button>' for p in ("pexels","pixabay","unsplash","manual"))
    dsrc_slot = f'<span class="dsrc-slot" data-slot="{sid}" title="show/hide photo sources for this placement">show: {_dss}</span>'
    use = int(slot.get("use_count") or 1)
    is_hero = use > 1  # team headshots are priority=HERO use_count=1 -> NOT hero
    default_sel = list(slot.get("selected") or list(range(min(use, max(1, len(options))))))
    pick_note = (f"pick up to {use} — any from any slide" if is_hero else "pick 1")
    recstatus = esc(slot.get("recycle_status") or "")
    status0 = esc(slot.get("status") or "undecided")
    rc0 = int(slot.get("recycle_count") or 0)
    kgs = keyword_groups(slot, is_hero)
    ngroups = len(kgs)
    gdef = set(slot.get("groups_defaulted") or [])

    lp = live_path(slot)
    live_url = SITE_URL.rstrip("/") + lp
    livelink = "" if not SITE_URL else f'<a class="livelink" href="{esc(live_url)}" target="_blank" rel="noopener" title="where this placement appears on the live site">↗ on {esc(re.sub(r"^https?://","",SITE_URL).rstrip("/"))}{esc(lp)}</a>'
    current_html = ""
    if current:
        cimgs = "".join('<div class="cimg"><img loading="lazy" onerror="this.parentElement.remove()" src="' + esc(im.get("url") or im.get("public_id") or "")
            + '"><span>' + esc(im.get("provider") or im.get("host_method") or "") + '</span></div>' for im in current)
        current_html = '<div class="current"><span class="clabel">CURRENT - live on site</span>' + livelink + cimgs + '</div>'
    if not current_html:
        current_html = '<div class="current notplaced"><span class="clabel">CURRENT - not placed yet</span>' + livelink + '</div>'

    by_group = {g: [] for g in range(ngroups)}
    for gi, o in enumerate(options):
        g = int(o.get("group", 0) or 0)
        if g >= ngroups:
            g = 0
        by_group.setdefault(g, []).append((gi, o))

    # hero: pre-check + number the saved picks (slide order = position in `selected`)
    sel_list = list(slot.get("selected") or []) if is_hero else []
    order_map = {int(idx): pos + 1 for pos, idx in enumerate(sel_list)}

    min_cells = 4 if is_hero else 2
    empty_idx = len(options)
    blocks = []
    for g in range(ngroups):
        cells = []
        for gi, o in by_group.get(g, []):
            ck = "checked" if gi in order_map else ""
            cells.append(opt_cell(sid, gi, o, use, ck, order_map.get(gi, "")))
        while len(cells) < min_cells:
            cells.append(opt_cell(sid, empty_idx, None, use)); empty_idx += 1
        extra = (not is_hero) and g >= 1 and not by_group.get(g) and not (kgs[g] or "").strip()
        defaulted = (g in gdef) or (is_hero and g >= 1 and not (kgs[g] or "").strip())
        blocks.append(group_block(sid, g, kgs[g], "".join(cells), is_hero, extra, defaulted))
    add_btn = ("" if is_hero or ngroups > 1 else f'<button type="button" class="addkg" data-slot="{sid}">＋ keyword set</button>')
    if not is_hero and ngroups == 1:
        cells = "".join(opt_cell(sid, empty_idx + k, None, use) for k in range(min_cells))
        blocks.append(group_block(sid, 1, "", cells, False, True, False))

    status_btns = "".join(f'<button type="button" class="stbtn" data-status="{s}">{lbl}</button>'
        for s, lbl in (("undecided", "Undecided"), ("done", "Done"), ("recycle", "Recycle"), ("manual", "Manual")))
    narch = len(slot.get("archived_options") or [])
    rescan_cls = ("" if not slot.get("is_new") else " rs-new") + ("" if not slot.get("text_changed") else " rs-changed") + ("" if not slot.get("removed") else " rs-removed")
    suggested = esc(slot.get("suggested_keywords") or "")
    rsbadges = ""
    if slot.get("is_new"): rsbadges += '<span class="rsbadge new">NEW</span>'
    if slot.get("text_changed"): rsbadges += '<span class="rsbadge chg" title="copy around this slot changed since the photo was placed">COPY CHANGED</span>'
    if slot.get("removed"): rsbadges += '<span class="rsbadge rm" title="this slot is gone from the repo">REMOVED FROM REPO</span>'
    chip = ""
    if suggested and (slot.get("is_new") or slot.get("text_changed")):
        chip = f'<div class="suggestbar">suggested keywords &nbsp;<button type="button" class="usekw" data-slot="{sid}" data-kw="{suggested}">＋ use “{suggested}”</button></div>'
    rs_attrs = f' data-isnew="{1 if slot.get("is_new") else 0}" data-changed="{1 if slot.get("text_changed") else 0}" data-removed="{1 if slot.get("removed") else 0}" data-page="{esc(slot.get("page") or "")}" data-team="{1 if "team" in (slot.get("section") or "").lower() else 0}"'

    return f"""
    <section class="slot {prio}{rescan_cls}" data-slot="{sid}" data-status="{status0}" data-status0="{status0}"
             data-recstatus="{recstatus}" data-archived="{narch}" data-hero="{1 if is_hero else 0}"
             data-rc="{rc0}" data-default='{json.dumps(default_sel)}' data-kw0="{esc(kgs[0])}"{rs_attrs}>
      <div class="slot-head">
        <span class="sid">{sid}</span>
        <span class="ptag">{esc(slot.get("page") or prio)}</span><span class="sect">{esc(slot.get("section") or "")} · {pick_note}</span>
        <span class="rcount" title="times recycled / sent back"></span>
        <span class="recbadge"></span>{rsbadges}
        <span class="updot" title="updated">●</span>
        <span class="alt">{esc(slot.get('new_alt') or slot.get('intent_prompt') or slot.get('current_alt'))}</span>
        <span class="curstatus" title="current status">{status0}</span>
        <span class="editedtag" title="you changed this — will be in recycle.json">Edited</span>
        {dsrc_slot}
        <span class="status-toggle" data-slot="{sid}"><button type="button" class="rsbtn" title="reset this placement to its original state (live image + exports unaffected)">↺ Reset</button>{status_btns}</span>
      </div>
{current_html}
      {chip}<div class="groups">{''.join(blocks)}</div>
      {add_btn}
      <div class="recycle" data-slot="{sid}" hidden>
        <span class="rmark">↻ marked for re-search on the next recycle run · source set globally in the Recycle source control (top bar)</span>
        <span class="rwarn" hidden></span>
      </div>
    </section>"""


def _pid(u):
    m = re.search(r"/photos?/(\d+)", str(u or ""))
    return m.group(1) if m else ""


def gallery_items(rows, man=None):
    man = man or {}
    # Dedup: ONE entry per unique photo. Keep the highest-priority appearance
    # (live > current > archived); record every slot the photo appears in.
    PRI = {"live": 3, "current": 2, "archived": 1}
    by_key = {}
    def key_of(o):
        return _pid(o.get("direct_url")) or (o.get("direct_url") or "").split("?")[0] or id(o)
    for r in rows:
        sid = r.get("slot_id"); kw = slot_keywords(r)
        live_ids = set()
        for im in man.get(sid, []):
            live_ids.add(_pid(im.get("source") or "")); live_ids.add(_pid(im.get("url") or ""))
        live_ids.discard("")
        def consider(o, cat, kwv):
            k = key_of(o)
            ent = {"slot": sid, "kw": kwv, "cat": cat, "archived": cat == "archived", "live": cat == "live",
                   "provider": o.get("provider"), "thumb": o.get("thumb_url") or o.get("direct_url"),
                   "url": o.get("direct_url"), "source": o.get("source_page")}
            prev = by_key.get(k)
            if prev is None:
                ent["slots"] = [sid]; by_key[k] = ent
            else:
                if sid not in prev.get("slots", []): prev.setdefault("slots", []).append(sid)
                if PRI[cat] > PRI[prev["cat"]]:
                    ent["slots"] = prev["slots"]; by_key[k] = ent   # upgrade to better appearance
        for o in (r.get("options") or []):
            islive = bool(_pid(o.get("direct_url")) and _pid(o.get("direct_url")) in live_ids)
            consider(o, "live" if islive else "current", kw)
        for o in (r.get("archived_options") or []):
            consider(o, "archived", o.get("archived_keywords") or kw)
    out = list(by_key.values())
    # show "slot" as the joined slot list when a photo is shared
    for e in out:
        sl = e.get("slots") or [e.get("slot")]
        e["slot"] = ", ".join(dict.fromkeys(sl))
    return out


PAGE = r"""<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Photo Sheet — %%N%% slots (%%VERSION%%)</title>
<style>
 :root{--gold:#C49A2E}
 *{box-sizing:border-box}
 body{font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;margin:0;background:#11100e;color:#eee}
 #mobilewarn{display:none;background:#7d2f2f;color:#fff;padding:9px 16px;font-size:13px;text-align:center;font-weight:600}
 @media (max-width:820px){#mobilewarn{display:block}}
 header{position:sticky;top:0;z-index:10;background:#1a1814;border-bottom:1px solid #322c22;padding:7px 22px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
 .titlebar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:0 0 8px;margin:0 0 12px;border-bottom:1px solid #2c2820} .titlebar h1{font-size:16px;margin:0;color:#fff;font-weight:600}
 .srcbox{font-size:12px;border-radius:7px;padding:3px 9px;display:inline-flex;align-items:center;gap:2px;white-space:nowrap} .srcbox b{font-weight:700;margin-right:2px} .srcbox label{margin:0 5px;cursor:pointer} .srcbox.rec{border:1px solid #6b4a1a;background:#211a10;color:#e7c98f} .srcbox.disp{border:1px solid #2f5a4a;background:#14211c;color:#9fd0c0}
 header .hrow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex-basis:100%;width:100%}
 header .htop{order:0} header .hsrc{order:1} header .hbtns{order:2}
 header .htop h1{margin-right:8px}
 header .hsrc{padding:2px 0;border-top:1px solid #241f18;border-bottom:1px solid #241f18}
 header .hsrc .gsrc-wrap,header .hsrc .dsrc-wrap{margin-left:0 !important}
 header h1{font-size:15px;margin:0;font-weight:600;color:#fff} header .meta{color:#9a9486;font-size:12px} .spacer{margin-left:auto} .profname{font-weight:800;font-size:15px;color:#fff;margin-right:8px;letter-spacing:.3px}
 header button,.filterbar button{background:#2c2820;color:#ddd;border:1px solid #3a342a;padding:8px 12px;border-radius:7px;font-weight:600;cursor:pointer;font-size:12px}
 header button.primary{background:var(--gold);color:#1a1814;border:0;font-weight:700;padding:10px 16px}
 header button.warn{background:#7d2f2f;color:#fff;border:0} header button.gallery{background:#274d3a;color:#cfeeda;border:1px solid #3a6b50}
 header button.savest{background:#234a6b;color:#cfe4f5;border:1px solid #3a6090}
 .filterbar{display:contents}
 .filterbar .nav{background:#11100e;border:1px solid #3a342a;color:#ddd;border-radius:6px;padding:6px 9px;font-size:12px} #psearch{width:170px}
 .filterbar .fb{opacity:.6} .filterbar .fb.on{opacity:1;border-color:var(--gold);color:#fff} .filterbar .fb[data-f="failed"].on{border-color:#d66} .filterbar .fb[data-f="new"].on{border-color:#5a9fd0} .filterbar .fb[data-f="changed"].on{border-color:#d0b35a} .filterbar .fb[data-f="removed"].on{border-color:#d66} .c-rescan{color:#cdbf99}
 .counts{color:#9a9486;font-size:12px;margin-left:auto}
 .counts b{color:#eee} .counts .c-done{color:#5fae6a} .counts .c-recycle{color:#d6a14a} .counts .c-manual{color:#6fa8d6} .counts .c-updated{color:#d98cd0} .counts .c-failed{color:#e07a7a}
 .wrap{padding:16px 22px;max-width:1240px;margin:0 auto} .hint{color:#9a9486;font-size:12px;margin:0 0 14px}
 .slot{background:#1a1814;border:1px solid #2c2820;border-radius:10px;padding:14px 16px;margin-bottom:16px}
 .slot.HERO{border-color:var(--gold)}
 .slot[data-status="done"]{border-left:4px solid #5fae6a} .slot[data-status="recycle"]{border-left:4px solid #d6a14a}
 .slot[data-status="manual"]{border-left:4px solid #6fa8d6} .slot[data-recstatus="failed"]{border-left:4px solid #e07a7a}
 .slot.hidden{display:none} .slot.recent{box-shadow:0 0 0 2px rgba(217,140,208,.5)}
 .slot-head{display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap}
 .sid{font-weight:700;color:#fff} .alt{color:#b8b2a4;font-size:13px}
 .ptag{font-size:11px;color:#1a1814;background:#6b6453;border-radius:5px;padding:2px 8px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
 .sect{font-size:11px;color:#b8b2a4;margin-left:6px}
 .slot.HERO .ptag{background:var(--gold)}
 .rcount{font-size:11px;color:#d6a14a;font-weight:700} .rcount:empty{display:none}
 .recbadge{font-size:11px;font-weight:700;padding:2px 8px;border-radius:5px} .recbadge:empty{display:none}
 .recbadge.upd{background:#274d3a;color:#9fe7bf} .recbadge.fail{background:#5a2424;color:#f0a8a8}
 .rsbadge{font-size:10px;font-weight:700;padding:2px 7px;border-radius:5px;margin-left:6px}
 .rsbadge.new{background:#1f3d5a;color:#9fd0f0} .rsbadge.chg{background:#5a4a1f;color:#f0d89f} .rsbadge.rm{background:#5a2424;color:#f0a8a8}
 .slot.rs-removed{opacity:.5} .slot.rs-new{box-shadow:inset 3px 0 0 #5a9fd0} .slot.rs-changed{box-shadow:inset 3px 0 0 #d0b35a}
 .suggestbar{padding:6px 14px;font-size:12px;color:#b8b2a4;background:#1c2230;border-bottom:1px solid #2c2820}
 .suggestbar .usekw{background:#26405a;color:#cfe6f7;border:1px solid #34506e;border-radius:6px;padding:3px 9px;cursor:pointer;font-size:11px;font-weight:600}
 .updot{color:#d98cd0;font-size:12px;display:none} .slot.updated .updot{display:inline}
 .status-toggle{margin-left:auto;display:inline-flex;gap:0;border:1px solid #3a342a;border-radius:6px;overflow:hidden}
 .stbtn{background:#15140f;color:#9a9486;border:0;padding:5px 10px;font-size:11px;cursor:pointer;font-weight:600} .stbtn.on{color:#1a1814;background:var(--gold)}
 .rsbtn{background:#2a2620;color:#cdbf99;border:1px solid #4a4030;border-radius:5px;padding:4px 8px;font-size:11px;cursor:pointer;font-weight:600;margin-right:8px} .rsbtn:hover{background:#3a3426}
 .curstatus{font-size:10px;font-weight:700;text-transform:uppercase;color:#8a8478;padding:2px 7px;border:1px solid #3a342a;border-radius:5px;margin-right:4px}
 .curstatus[data-st=done]{color:#9fe7bf;border-color:#2f5a36} .curstatus[data-st=recycle]{color:#f0d89f;border-color:#5a4a1f} .curstatus[data-st=manual]{color:#a8d0f0;border-color:#28455e} .curstatus[data-st=undecided]{color:#8a8478}
 .rmark{font-size:11px;color:#cdbf99}
 .editedtag{display:none;font-size:10px;font-weight:700;text-transform:uppercase;background:#4a3a5a;color:#e6cdf5;padding:2px 7px;border-radius:5px;margin-right:6px} .slot.edited .editedtag{display:inline-block}
 .slot.edited{box-shadow:inset 3px 0 0 #b07ad0} .counts .c-edited{color:#c79fe0}
 .filterbar .fb[data-f="edited"].on{border-color:#b07ad0}
 .filterbar .fb{opacity:.75}
 .filterbar .fb .fc{display:inline-block;min-width:15px;padding:0 5px;margin-left:3px;border-radius:9px;background:#0006;font-size:10px;font-weight:800;vertical-align:middle}
 .filterbar .fb[data-f="all"]{border-color:#8a8478}
 .filterbar .fb[data-f="done"]{border-color:#5fae6a;color:#bfe6c4}
 .filterbar .fb[data-f="manual"]{border-color:#6fa8d6;color:#c4ddf2}
 .filterbar .fb[data-f="recycle"]{border-color:#d6a14a;color:#f0d6a8}
 .filterbar .fb[data-f="updated"]{border-color:#d98cd0;color:#f2cdee}
 .filterbar .fb[data-f="undecided"]{border-color:#8a8478;color:#cfc9bd}
 .filterbar .fb[data-f="edited"]{color:#e6c8f2}
 .filterbar .fb[data-f="failed"]{color:#f2c4c4}
 .filterbar .fb.on{opacity:1;color:#fff;box-shadow:inset 0 0 0 2px currentColor}
 .ghostbtn{background:transparent;color:#9a948a;border:1px solid #3a342a;border-radius:7px;padding:8px 12px;font-size:12px;cursor:pointer} .ghostbtn:hover{color:#ddd;border-color:#5a5348}
 .dsrc-wrap label{margin:0 6px;cursor:pointer} .dsrc{accent-color:#7fd1a6}
 .opt.dhide{display:none}
 .dsrc-slot{display:inline-flex;gap:3px;align-items:center;font-size:10px;color:#8fb8a8}
 .dsrc-slot .dss{background:#15140f;border:1px solid #34302a;color:#8fb8a8;border-radius:5px;padding:2px 6px;cursor:pointer;font-weight:700;opacity:.5;text-transform:capitalize} .dsrc-slot .dss.on{opacity:1;border-color:#3a6b58;color:#bfe6d8}
 .kgroup{border:1px dashed #34302651;border-radius:9px;padding:10px;margin-bottom:10px;background:#16150f} .slot.HERO .kgroup{border-color:#4a3f1e}
 .kghead{display:flex;align-items:center;gap:10px;margin-bottom:9px;flex-wrap:wrap}
 .kglabel{font-size:11px;font-weight:700;color:var(--gold);text-transform:uppercase;letter-spacing:.04em;min-width:62px}
 .kwg{flex:1;min-width:180px;background:#11100e;border:1px solid #2c2820;border-radius:6px;color:#ddd;padding:7px 9px;font:12px sans-serif}
 .defaulttag{font-size:10px;font-weight:700;background:#3a3420;color:#e0c879;border-radius:4px;padding:2px 7px;text-transform:uppercase;letter-spacing:.03em}
 .rgsel-wrap{font-size:11px;color:#d6a14a;font-weight:600;cursor:pointer;white-space:nowrap} .rgsel{accent-color:#d6a14a;vertical-align:-2px}
 .searchlinks{font-size:11px;color:#7a7468} .slink{color:var(--gold);text-decoration:none;margin:0 4px;font-weight:600} .slink:hover{text-decoration:underline}
 .addkg{background:#221f18;color:#cdbf99;border:1px dashed #4a3f1e;border-radius:7px;padding:6px 12px;font-size:12px;cursor:pointer;margin-bottom:6px}
 .opts{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
 .kgroup.hero4 .opts{grid-template-columns:repeat(4,1fr)}
 @media (max-width:1024px){.kgroup.hero4 .opts{grid-template-columns:repeat(2,1fr)}}
 @media (max-width:620px){.opts,.kgroup.hero4 .opts{grid-template-columns:1fr}}
 .opt{position:relative;display:block;border:2px solid #2c2820;border-radius:9px;overflow:hidden;background:#000}
 .opt.sel{border-color:var(--gold);box-shadow:0 0 0 2px rgba(196,154,46,.35)} .opt.custom .badge{background:#2f7d32}
 .opt.empty .thumb{background:repeating-linear-gradient(45deg,#1c1a16,#1c1a16 10px,#221f1a 10px,#221f1a 20px)}
 .ord{position:absolute;top:36px;left:6px;z-index:3;width:48px;height:30px;background:rgba(0,0,0,.7);color:#fff;border:1px solid var(--gold);border-radius:5px;font-size:14px;padding:2px 4px;text-align:center}
 .pick{position:absolute;top:8px;left:8px;z-index:3;width:22px;height:22px;accent-color:var(--gold);cursor:pointer}
 .thumb{width:100%;height:150px;object-fit:cover;display:block}
 .badge{position:absolute;top:8px;right:8px;z-index:3;background:rgba(0,0,0,.65);color:#fff;font-size:10px;padding:2px 7px;border-radius:4px;text-transform:uppercase}
 .copyurl{position:absolute;top:8px;right:8px;z-index:4;transform:translateY(26px);background:rgba(0,0,0,.65);color:#fff;border:1px solid #4a4436;font-size:10px;padding:2px 6px;border-radius:4px;cursor:pointer;opacity:0;transition:opacity .15s}
 .opt:hover .copyurl{opacity:1} .copyurl.copied{background:#2f7d32;opacity:1}
 .cap{display:block;padding:6px 8px;font-size:11px;color:#9a9486;line-height:1.35;min-height:30px}
 .browsewrap{position:relative;display:block;margin:0 8px 6px} .browse{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
 .browsebtn{display:block;text-align:center;background:#2c2820;color:#ddd;border-radius:6px;padding:6px;font-size:12px;font-weight:600} .opt:hover .browsebtn{background:#3a342a}
 .opturl{width:calc(100% - 16px);margin:0 8px 8px;background:#11100e;border:1px solid #2c2820;border-radius:6px;color:#ddd;padding:5px 7px;font:11px sans-serif}
 .loadurl{width:calc(100% - 16px);margin:0 8px 8px;background:#2c2820;color:#cdbf99;border:1px solid #3a342a;border-radius:6px;padding:4px 8px;font-size:11px;cursor:pointer} .loadurl:hover{border-color:var(--gold)}
 .current.notplaced{opacity:.45}
 .current{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:8px 10px;background:#15140f;border:1px solid #3a3420;border-radius:8px}
 .clabel{font-size:10px;font-weight:700;letter-spacing:.06em;color:#C49A2E;text-transform:uppercase}
 .livelink{font-size:11px;font-weight:600;color:#7fd1a6;text-decoration:none;border:1px solid #2f5a45;background:#16271f;border-radius:5px;padding:3px 8px;white-space:nowrap} .livelink:hover{background:#1d3a2c;text-decoration:underline}
 .cimg{position:relative} .cimg img{height:64px;width:96px;object-fit:cover;border-radius:5px;display:block}
 .cimg span{position:absolute;bottom:2px;left:2px;background:rgba(0,0,0,.7);color:#fff;font-size:9px;padding:1px 5px;border-radius:3px;text-transform:uppercase}
 .recycle{display:flex;gap:14px;align-items:center;margin-top:10px;padding:8px 10px;background:#1d1a13;border:1px solid #3a3420;border-radius:8px;flex-wrap:wrap}
 .recycle select{background:#11100e;border:1px solid #3a342a;color:#ddd;border-radius:6px;padding:6px 8px;font-size:12px}
 .rprov{font-size:12px;color:#b8b2a4} .rprov label{margin:0 6px;cursor:pointer} .rp{accent-color:var(--gold)}
 .rwarn{font-size:12px;color:#f0b46a;font-weight:600;background:#3a2a14;border:1px solid #6b4a1a;border-radius:6px;padding:4px 9px}
 .note{margin-top:10px;width:100%;background:#11100e;border:1px solid #2c2820;border-radius:6px;color:#ddd;padding:7px 9px;font:12px sans-serif}
 #toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#2c2820;color:#fff;padding:10px 18px;border-radius:8px;border:1px solid var(--gold);font-size:13px;opacity:0;transition:opacity .2s;z-index:50;max-width:80vw} #toast.show{opacity:1}
</style></head><body>
<div id="mobilewarn">⚠ Best viewed on Chrome on a laptop/PC. On a small screen the grid is cramped and some controls are fiddly.</div>
<header>
 <span class="profname" title="active repo profile">%%SITENAME%%</span>
 <button type="button" class="gallery" onclick="openGallery()">▦ Gallery</button>
 <button type="button" onclick="addManualCatalog()" title="rebuild catalog.json from the project photo library (photos/galleries)">🗂 Add Catalog</button>
 <button type="button" onclick="updateLiveFromRepo()" title="re-read each slot’s current live photo from the repo — catches manual placements made outside the tool">↻ Sync live from repo</button>
 <button type="button" onclick="openStatusWindow()">📋 Status</button>
 <button type="button" onclick="openSettings()">⚙ Settings</button>
 <button type="button" class="primary" onclick="exportSel()">Export Selections</button>
 <button type="button" onclick="exportRecycle()">Export Recycled</button>
 <button type="button" onclick="placeSelections()" title="upload the selected photos to Cloudinary + wire them into the repo + push — copies a ready-to-run prompt">🚀 Place selections</button>
 <button type="button" onclick="runSearch()" title="search every empty placement + re-search any marked Recycle — copies a ready-to-run prompt">🔍 Search / Recycle</button>
 <div class="filterbar">
 <select id="pagenav" class="nav" onchange="navTo(this.value)" title="jump to a page/section"><option value="">Jump to…</option>%%PAGENAV%%</select>
 <input id="psearch" class="nav" placeholder="🔍 Search…" oninput="searchPlace(this.value)">
 <span class="meta">Filter:</span>
 <button type="button" class="fb on" data-f="all">All <span class="fc" data-fc="all">0</span></button>
 <button type="button" class="fb" data-f="edited">Edited <span class="fc" data-fc="edited">0</span></button>
 <button type="button" class="fb" data-f="done">Done <span class="fc" data-fc="done">0</span></button>
 <button type="button" class="fb" data-f="manual">Manual <span class="fc" data-fc="manual">0</span></button>
 <button type="button" class="fb" data-f="recycle">Recycle <span class="fc" data-fc="recycle">0</span></button>
 <button type="button" class="fb" data-f="updated">Refreshed <span class="fc" data-fc="updated">0</span></button>
 <button type="button" class="fb" data-f="failed">Failed Keywords <span class="fc" data-fc="failed">0</span></button>
 <button type="button" class="fb" data-f="undecided">Undecided <span class="fc" data-fc="undecided">0</span></button>
 <button type="button" class="ghostbtn" onclick="resetFilters()">Reset filters</button>
 </div>
 <span class="srcbox rec"><b>Recycle:</b> <label><input type="checkbox" class="gsrc" value="pexels"> Pexels</label> <label><input type="checkbox" class="gsrc" value="pixabay"> Pixabay</label> <label><input type="checkbox" class="gsrc" value="unsplash"> Unsplash</label> <label><input type="checkbox" class="gsrc" value="manual"> Manual</label></span>
 <span class="srcbox disp"><b>Display:</b> <label><input type="checkbox" class="dsrc" value="pexels" checked> Pexels</label> <label><input type="checkbox" class="dsrc" value="pixabay" checked> Pixabay</label> <label><input type="checkbox" class="dsrc" value="unsplash" checked> Unsplash</label> <label><input type="checkbox" class="dsrc" value="manual" checked> Manual</label></span>
</header>
<div class="wrap">
 <div class="titlebar"><h1>Photo Sheet <span class="meta" title="sheet build · generator · config schema · date">%%STAMP%%</span></h1> <span class="meta">%%N%% slots · %%PLACED%% placed · %%HERO%% hero</span></div>
 <p class="hint">Hero = <b>pick any 4 from any slide</b> (the # box = slide 1–4). <b>Replace one slide only:</b> pick a single image and set its # to that slide number. Use <b>Jump to page</b> / <b>search</b> (top-left) to navigate. Each slide has its own keyword field + a <b>↻ recycle slide</b> toggle — only ticked slides get re-searched on the next recycle run. Normal slots: keyword sets + ＋ keyword set. Status persists; <b>💾 Save status</b> writes it to disk; old photos go to the <b>▦ Gallery</b>.</p>
 %%CARDS%%
</div>
<div id="toast"></div>
<script>
var STORAGE_KEY = "%%STORAGE_KEY%%";
var GEN_ID = "%%GEN%%";
var GLOBAL_SOURCES = ["pexels","pixabay"];
var WORKSPACE=%%WORKSPACE%%; var SITE=%%SITE%%; var REPO=%%REPO%%; var BRANCH=%%BRANCH%%; var SHEETFILE=(typeof SITE!=='undefined'&&SITE)?("photo-sheet-"+SITE+".html"):"contact-sheet.html";
var GALLERY = %%GALLERY%%;
var CATALOG = %%CATALOG%%;
var CAT_SYN = %%CATSYN%%;
var state = {};

function load(){ try{ state = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }catch(e){ state={}; }
  if(state.gen !== GEN_ID){ state={ gen:GEN_ID, slots:{}, opts:{}, gdel:(state.gdel||{}), rules:state.rules, sources:state.sources, dglobal:state.dglobal, dslot:state.dslot }; }
  if(!state.slots) state.slots={}; if(!state.opts) state.opts={}; if(!state.gdel) state.gdel={};
  if(state.sources && state.sources.length) GLOBAL_SOURCES=state.sources.slice(); }
function save(){ try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch(e){ try{ var lean=JSON.parse(JSON.stringify(state)); for(var k in lean.opts){ if(lean.opts[k].src && lean.opts[k].src.length>2000) delete lean.opts[k].src; }
         localStorage.setItem(STORAGE_KEY, JSON.stringify(lean)); }catch(e2){} } }
function okey(s,i){ return s+"#"+i; }
function sslot(s){ if(!state.slots[s]) state.slots[s]={}; return state.slots[s]; }
function sopt(s,i){ var k=okey(s,i); if(!state.opts[k]) state.opts[k]={}; return state.opts[k]; }
function secOf(s){ return document.querySelector('.slot[data-slot="'+CSS.escape(s)+'"]'); }
function toast(msg){ var t=document.getElementById('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(function(){t.classList.remove('show')},2600); }
document.addEventListener('click',function(e){ var b=e.target.closest?e.target.closest('.usekw'):null; if(!b) return; var sec=document.querySelector('.slot[data-slot="'+b.dataset.slot+'"]'); var inp=sec&&sec.querySelector('.kwg'); if(inp){ inp.value=b.dataset.kw; inp.dispatchEvent(new Event('input',{bubbles:true})); toast('Keywords set — mark Recycle to re-search this slot'); } });

function siblings(inp){ return document.querySelectorAll('input.pick[name="'+inp.name+'"]'); }
function enforce(inp){ var max=parseInt(inp.dataset.max||'1',10); var checked=Array.prototype.filter.call(siblings(inp),function(x){return x.checked});
  if(inp.checked && checked.length>max){ if(max===1){ checked.forEach(function(x){ if(x!==inp) x.checked=false; }); } else { inp.checked=false; toast('Hero takes up to '+max+' — untick one first'); } } }
function sync(){ document.querySelectorAll('.opt').forEach(function(l){ var p=l.querySelector('.pick'); l.classList.toggle('sel', p&&p.checked); }); }
// A manually-picked photo (catalogue add / URL paste / file browse) lands in whichever slide's
// option cell it's placed on; if that cell's slide-order # box is still blank, default it to the
// slide the cell physically belongs to, so it can't silently collide with / overwrite another slide.
function autoOrd(cell){ if(!cell) return; var oe=cell.querySelector('.ord'); var cg=cell.closest('.kgroup'); if(oe && !oe.value && cg && cg.dataset.g!=null){ oe.value=(parseInt(cg.dataset.g,10)+1); } }

function setLabel(sec,status){ var cs=sec&&sec.querySelector('.curstatus'); if(cs){ cs.textContent=status; cs.setAttribute('data-st',status); } }
function markChanged(s){ var st=sslot(s); st.changed=true; st.changedAt=Date.now(); var sec=secOf(s); if(sec){ sec.classList.add('edited'); } save(); renderCounts(); }
function persistOpt(l){ var s=l.dataset.slot, i=l.dataset.i, o=sopt(s,i); var pk=l.querySelector('.pick'); o.checked=!!(pk&&pk.checked);
  var oe=l.querySelector('.ord'); o.ord=(oe&&oe.value)?oe.value:""; var ue=l.querySelector('.opturl'); o.url=ue?ue.value.trim():""; if(l.dataset.customSrc) o.src=l.dataset.customSrc; save(); }
function defSel(sec){ try{ return (JSON.parse(sec.dataset.default||'[]')).slice().sort(function(x,y){return x-y}); }catch(e){ return []; } }
function eqArr(a,b){ return a.length===b.length && a.every(function(x,i){return x===b[i]}); }
function kwgVals(sec){ var v=[]; sec.querySelectorAll('.kwg').forEach(function(k){ v.push((k.value||'').trim()); }); return v; }
function primaryKw(sec){ var k=sec.querySelector('.kwg'); return k?(k.value||''):''; }
function rcOf(sec){ var st=sslot(sec.dataset.slot); return Math.max(parseInt(sec.dataset.rc||'0',10), st.rc||0); }

function updateWarn(sec){ var rc=rcOf(sec); var w=sec.querySelector('.rwarn'); if(!w) return;
  if(rc>=3){ w.hidden=false; w.textContent='↻'+rc+' — stock may not exist; change keywords or supply a manual photo'; } else w.hidden=true; }
function recBadge(sec){ var b=sec.querySelector('.recbadge'); if(!b) return; var rs=sec.dataset.recstatus||'';
  if(rs==='updated'){ b.className='recbadge upd'; b.textContent='✓ new options'; } else if(rs==='failed'){ b.className='recbadge fail'; b.textContent='✗ none found — change keywords'; } else { b.className='recbadge'; b.textContent=''; } }
function showRc(sec){ var rc=rcOf(sec); var rcb=sec.querySelector('.rcount'); if(rcb) rcb.textContent=(rc?'↻'+rc:''); }
function setLinks(block,kw){ var q=encodeURIComponent(((kw||'').replace(/[^\w\s-]+/g,' ').replace(/\s+/g,' ').trim())); var urls={pexels:'https://www.pexels.com/search/'+q+'/',pixabay:'https://pixabay.com/images/search/'+q+'/',unsplash:'https://unsplash.com/s/photos/'+q};
  block.querySelectorAll('.slink').forEach(function(a){ a.href=urls[a.dataset.prov]; }); }
function buildLinks(block){ setLinks(block, (block.querySelector('.kwg')||{}).value); }
function updateDefault(sec){ if(sec.dataset.hero!=='1') return; var g0=sec.querySelector('.kgroup[data-g="0"] .kwg'); var base=g0?(g0.value||'').trim():'';
  sec.querySelectorAll('.kgroup').forEach(function(blk){ if(blk.dataset.g==='0'){ buildLinks(blk); return; } var k=blk.querySelector('.kwg'); var tag=blk.querySelector('.defaulttag');
    var empty=!((k.value||'').trim()); if(tag) tag.hidden=!empty; setLinks(blk, empty?base:k.value); }); }

function setStatus(s, status, bump){ var st=sslot(s); var prev=st.status||(secOf(s)?secOf(s).dataset.status0:'undecided')||'undecided'; st.status=status; st.statusSet=true; var sec=secOf(s);
  if(sec){ sec.dataset.status=status; sec.querySelectorAll('.stbtn').forEach(function(b){ b.classList.toggle('on', b.dataset.status===status); }); setLabel(sec,status); var rec=sec.querySelector('.recycle'); if(rec) rec.hidden=(status!=='recycle'); }
  if(status==='recycle' && prev!=='recycle'){ if(bump!==false){ st.rc=(rcOf(sec)||0)+1; } markChanged(s); }
  if(sec){ showRc(sec); if(sec.querySelector('.recycle')) updateWarn(sec); } save(); applyFilter(); renderCounts(); }

function restore(){
  document.querySelectorAll('.slot').forEach(function(sec){
    var s=sec.dataset.slot, st=state.slots[s]||{};
    if(st.kwg){ sec.querySelectorAll('.kwg').forEach(function(k){ var g=k.dataset.g; if(st.kwg[g]!==undefined) k.value=st.kwg[g]; }); }
    if(st.rgsel){ sec.querySelectorAll('.rgsel').forEach(function(c){ if(st.rgsel[c.dataset.g]) c.checked=true; }); }
    if(st.shown2){ var ex=sec.querySelector('.kgroup.extra'); if(ex){ ex.style.display=''; var ab=sec.querySelector('.addkg'); if(ab) ab.textContent='✕ remove keyword set'; } }
    if(st.note!==undefined){ var n=sec.querySelector('.note'); if(n) n.value=st.note; }
    var invStatus = sec.dataset.status0 || 'undecided';
    var curStatus = st.status || invStatus;
    setLabel(sec, curStatus);
    if(st.statusSet){ sec.dataset.status=curStatus; sec.querySelectorAll('.stbtn').forEach(function(b){ b.classList.toggle('on', b.dataset.status===curStatus); }); var rcp=sec.querySelector('.recycle'); if(rcp) rcp.hidden=(curStatus!=='recycle'); }
    else { sec.dataset.status=invStatus; }
    showRc(sec); recBadge(sec);
    if(sec.dataset.recstatus==='updated'){ sec.classList.add('updated'); }
    if(st.changed){ sec.classList.add('edited'); }
    if(sec.querySelector('.recycle')) updateWarn(sec);
    updateDefault(sec);
  });
  document.querySelectorAll('.opt').forEach(function(l){ var s=l.dataset.slot, i=l.dataset.i, o=state.opts[okey(s,i)]; if(!o) return;
    var pk=l.querySelector('.pick'); if(pk&&o.checked) pk.checked=true; var oe=l.querySelector('.ord'); if(oe&&o.ord) oe.value=o.ord;
    var ue=l.querySelector('.opturl'); if(ue&&o.url){ ue.value=o.url; l.dataset.customUrl=o.url; l.querySelector('.badge').textContent='CUSTOM-URL'; l.classList.add('custom'); }
    if(o.src){ l.dataset.customSrc=o.src; l.querySelector('.thumb').src=o.src; l.querySelector('.badge').textContent='CUSTOM'; l.classList.add('custom'); l.classList.remove('empty'); } });
  sync();
}

document.addEventListener('change',function(e){ var t=e.target;
  if(t.classList.contains('gsrc')){ var src=[]; document.querySelectorAll('.gsrc:checked').forEach(function(c){src.push(c.value)}); GLOBAL_SOURCES=src.length?src:['pexels','pixabay']; state.sources=GLOBAL_SOURCES.slice(); save(); return; }
  if(t.classList.contains('dsrc')){ var dg=[]; document.querySelectorAll('.dsrc:checked').forEach(function(c){dg.push(c.value)}); state.dglobal=dg; save(); applyDisplaySource(); return; }
  if(t.classList.contains('pick')){ enforce(t); if(t.checked) autoOrd(t.closest('.opt')); sync(); document.querySelectorAll('.opt').forEach(persistOpt); markChanged(t.closest('.slot').dataset.slot); }
  if(t.classList.contains('browse')){ var f=t.files&&t.files[0]; if(!f) return; var card=t.closest('.opt'); var rd=new FileReader();
    rd.onload=function(){ card.dataset.customSrc=rd.result; card.querySelector('.thumb').src=rd.result; card.querySelector('.badge').textContent='CUSTOM'; card.classList.add('custom'); card.classList.remove('empty');
      var pk=card.querySelector('.pick'); pk.checked=true; enforce(pk); autoOrd(card); sync(); persistOpt(card); markChanged(card.dataset.slot); setStatus(card.dataset.slot,'manual'); }; rd.readAsDataURL(f); }
  if(t.classList.contains('rgsel')){ var sec=t.closest('.slot'); var st=sslot(sec.dataset.slot); st.rgsel=st.rgsel||{}; st.rgsel[t.dataset.g]=t.checked; markChanged(sec.dataset.slot); save(); }
});
document.addEventListener('input',function(e){ var t=e.target;
  if(t.classList.contains('opturl')){ var card=t.closest('.opt'); var v=driveDirect(t.value.trim()); if(v!==t.value.trim()) t.value=v;
    if(v){ card.dataset.customUrl=v; card.querySelector('.badge').textContent='CUSTOM-URL'; card.classList.add('custom'); var pk=card.querySelector('.pick'); if(!pk.checked){ pk.checked=true; enforce(pk); } autoOrd(card); sync(); setStatus(card.dataset.slot,'manual'); } else delete card.dataset.customUrl;
    persistOpt(card); markChanged(card.dataset.slot); }
  if(t.classList.contains('ord')){ persistOpt(t.closest('.opt')); }
  if(t.classList.contains('kwg')){ var sec=t.closest('.slot'); var st=sslot(sec.dataset.slot); st.kwg=st.kwg||{}; st.kwg[t.dataset.g]=t.value; var _b=t.closest('.kgroup'); if(_b) buildLinks(_b);
    if(!st.reasonManual){ st.reason='new keywords'; var rsel=sec.querySelector('.recycle select'); if(rsel) rsel.value='new keywords'; }
    st.rc=0; sec.dataset.rc='0'; showRc(sec); updateDefault(sec); if(sec.querySelector('.recycle')) updateWarn(sec); markChanged(sec.dataset.slot); save(); }
});
document.addEventListener('click',function(e){ var t=e.target;
  if(t.classList.contains('rsbtn')){ e.preventDefault(); resetSlot(t.closest('.slot').dataset.slot); return; }
  if(t.classList.contains('catlink')){ e.preventDefault(); openCatalog(t.dataset.slot, t.dataset.g); return; }
  if(t.classList.contains('loadurl')){ e.preventDefault(); var lc=t.closest('.opt'); var lue=lc.querySelector('.opturl'); var lu=driveDirect((lue.value||'').trim()); if(!lu){ toast('Paste an image URL first'); return; } if(lu!==(lue.value||'').trim()) lue.value=lu; var lth=lc.querySelector('.thumb'); lth.onerror=function(){ toast('⚠ image failed to load — check the URL'); lth.onerror=null; }; lth.onload=function(){ toast('✓ image loaded OK'); lth.onload=null; }; lth.src=lu; lc.dataset.customUrl=lu; var lbd=lc.querySelector('.badge'); if(lbd) lbd.textContent='CUSTOM-URL'; lc.classList.add('custom'); lc.classList.remove('empty'); var lpk=lc.querySelector('.pick'); if(lpk&&!lpk.checked){ lpk.checked=true; enforce(lpk); } autoOrd(lc); sync(); setStatus(lc.dataset.slot,'manual'); return; }
  if(t.classList.contains('dss')){ e.preventDefault(); t.classList.toggle('on'); var dsec=t.closest('.slot'); var don=[]; dsec.querySelectorAll('.dss.on').forEach(function(b){don.push(b.dataset.prov)}); state.dslot=state.dslot||{}; state.dslot[dsec.dataset.slot]=don; save(); applyDisplaySource(dsec); return; }
  if(t.classList.contains('remkw')){ e.preventDefault(); var sec=t.closest('.slot'); var ex=t.closest('.kgroup'); if(ex){ var k=ex.querySelector('.kwg'); if(k){ k.value=''; k.dispatchEvent(new Event('input',{bubbles:true})); } ex.style.display='none'; var ab=sec.querySelector('.addkg'); if(ab){ ab.style.display=''; ab.textContent='＋ keyword set'; } sslot(sec.dataset.slot).shown2=false; save(); } return; }
  if(t.classList.contains('stbtn')){ e.preventDefault(); setStatus(t.closest('.status-toggle').dataset.slot, t.dataset.status); }
  if(t.classList.contains('addkg')){ e.preventDefault(); var sec=t.closest('.slot'); var ex=sec.querySelector('.kgroup.extra'); if(!ex) return;
    if(!ex.style.display || ex.style.display==='none'){ ex.style.display=''; t.textContent='✕ remove keyword set'; sslot(sec.dataset.slot).shown2=true; }
    else { var k=ex.querySelector('.kwg'); if(k){ k.value=''; k.dispatchEvent(new Event('input',{bubbles:true})); } ex.style.display='none'; t.textContent='＋ keyword set'; sslot(sec.dataset.slot).shown2=false; } save(); }
  if(t.classList.contains('copyurl')){ e.preventDefault(); var u=t.dataset.url||''; navigator.clipboard&&navigator.clipboard.writeText(u); t.classList.add('copied'); var o=t.textContent; t.textContent='✓ copied'; setTimeout(function(){ t.classList.remove('copied'); t.textContent=o; },1200); toast('URL copied'); }
  if(t.classList.contains('fb')){ document.querySelectorAll('.fb').forEach(function(b){ b.classList.remove('on'); }); t.classList.add('on'); applyFilter(t.dataset.f); }
});

var curFilter='all';
function matchFilter(sec){ if(curFilter==='all') return true; if(curFilter==='updated') return sec.classList.contains('updated'); if(curFilter==='edited') return sec.classList.contains('edited');
  if(curFilter==='failed') return (sec.dataset.recstatus||'')==='failed';
  if(curFilter==='new') return sec.dataset.isnew==='1'; if(curFilter==='changed') return sec.dataset.changed==='1'; if(curFilter==='removed') return sec.dataset.removed==='1';
  return (sec.dataset.status||'undecided')===curFilter; }
function applyFilter(f){ if(f) curFilter=f; document.querySelectorAll('.slot').forEach(function(sec){ sec.classList.toggle('hidden', !matchFilter(sec)); }); }
function renderCounts(){ var c={all:0,undecided:0,done:0,recycle:0,manual:0,updated:0,failed:0,edited:0};
  document.querySelectorAll('.slot').forEach(function(sec){ c.all++; c[sec.dataset.status||'undecided']++; if(sec.classList.contains('updated')) c.updated++; if(sec.classList.contains('edited')) c.edited++; if((sec.dataset.recstatus||'')==='failed') c.failed++; });
  ['all','edited','done','manual','recycle','updated','failed','undecided'].forEach(function(k){ var el=document.querySelector('.fc[data-fc="'+k+'"]'); if(el) el.textContent=c[k]||0; }); }
function activeDisp(sec){ var s=sec.dataset.slot; if(state.dslot && state.dslot[s]) return state.dslot[s]; return (state.dglobal && state.dglobal.length)?state.dglobal:['pexels','pixabay','unsplash','manual']; }
function applyDisplaySource(only){ var secs=only?[only]:document.querySelectorAll('.slot'); Array.prototype.forEach.call(secs,function(sec){ var act=activeDisp(sec);
  sec.querySelectorAll('.dss').forEach(function(b){ b.classList.toggle('on', act.indexOf(b.dataset.prov)>=0); });
  sec.querySelectorAll('.opt').forEach(function(o){ var pk=o.querySelector('.pick'); if(o.classList.contains('empty')||(pk&&pk.checked)){ o.classList.remove('dhide'); return; } var p=(o.dataset.prov||''); var show=(!p)||p==='empty'||act.indexOf(p)>=0; o.classList.toggle('dhide', !show); }); }); }
function resetFilters(){ curFilter='all'; document.querySelectorAll('.fb').forEach(function(b){ b.classList.toggle('on', b.dataset.f==='all'); }); var ps=document.getElementById('psearch'); if(ps) ps.value=''; document.querySelectorAll('.slot').forEach(function(s){ s.classList.remove('hidden'); }); applyFilter('all'); toast('Filters reset'); }
function driveDirect(u){ if(!u||u.indexOf('drive.google.com')<0) return u; var m=u.match(/\/file\/d\/([^/]+)/)||u.match(/[?&]id=([^&]+)/); return m?('https://drive.google.com/uc?export=view&id='+m[1]):u; }
function resetSlot(s){ var sec=secOf(s); if(!sec) return; if(!confirm('Reset '+s+' to its original state? Your edits to this placement are discarded; the live image and your exports are unaffected.')) return;
  delete state.slots[s]; for(var k in state.opts){ if(k.indexOf(s+'#')===0) delete state.opts[k]; }
  var def=defSel(sec);
  sec.querySelectorAll('.opt').forEach(function(l){ var i=parseInt(l.dataset.i,10); var pk=l.querySelector('.pick'); if(pk) pk.checked=def.indexOf(i)>=0;
    var ue=l.querySelector('.opturl'); if(ue) ue.value=ue.defaultValue||''; var oe=l.querySelector('.ord'); if(oe) oe.value=oe.defaultValue||'';
    delete l.dataset.customUrl; delete l.dataset.customSrc; l.classList.remove('custom');
    var th=l.querySelector('.thumb'); if(th&&th.dataset.osrc) th.src=th.dataset.osrc; });
  sec.querySelectorAll('.kwg').forEach(function(k){ k.value=k.defaultValue||''; });
  var ex=sec.querySelector('.kgroup.extra'); if(ex){ ex.style.display='none'; var ab=sec.querySelector('.addkg'); if(ab) ab.textContent='＋ keyword set'; }
  sec.classList.remove('edited'); sec.classList.remove('recent');
  var init=sec.dataset.status0||'undecided'; sec.dataset.status=init;
  sec.querySelectorAll('.stbtn').forEach(function(b){ b.classList.remove('on'); });
  setLabel(sec,init); var rc=sec.querySelector('.recycle'); if(rc) rc.hidden=true;
  showRc(sec); sync(); save(); renderCounts(); applyFilter(); toast('Reset '+s); }

function collectDupes(){ var byUrl={}; document.querySelectorAll('.opt').forEach(function(l){ var pk=l.querySelector('.pick'); if(!(pk&&pk.checked)) return; var u=l.dataset.customUrl||l.dataset.durl; if(!u) return; (byUrl[u]=byUrl[u]||[]).push(l.dataset.slot); });
  var dupes=[]; for(var u in byUrl){ var s=Array.from(new Set(byUrl[u])); if(s.length>1) dupes.push({url:u,slots:s}); } return dupes; }
function checkDupes(announce){ var d=collectDupes(); if(announce){ if(!d.length) toast('No duplicate images across slots ✓'); else alert('Duplicate image(s) used in 2+ slots:\n\n'+d.map(function(x){return '• '+x.slots.join(', ')+'\n  '+x.url;}).join('\n\n')); } return d; }
function copyStatus(){ var lines=['slot\tstatus\trecstatus\trecycled\tkeywords']; document.querySelectorAll('.slot').forEach(function(sec){ lines.push(sec.dataset.slot+'\t'+(sec.dataset.status||'undecided')+'\t'+(sec.dataset.recstatus||'')+'\t'+rcOf(sec)+'\t'+kwgVals(sec).filter(Boolean).join(' | ')); });
  if(navigator.clipboard) navigator.clipboard.writeText(lines.join('\n')); toast('Copied status of '+document.querySelectorAll('.slot').length+' slots'); }

window.galleryDelete=function(url){ state.gdel[url]=1; save(); };
window.collectDupes=collectDupes; window.exportStatus2=function(){exportStatus();};
function esc2(x){ return String(x==null?'':x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
// Mirror catalog.py _terms(): tokenize + synonym-expand a query phrase to a token set.
function catQueryToks(kw){ var out={}; (kw||'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).forEach(function(w){ if(!w) return; var t=(CAT_SYN&&CAT_SYN[w])||w; out[t]=1; }); return Object.keys(out); }
// Mirror catalog.py score(): strong=3, mid=2, desc=1, normalised by len(q)*3.
function catScore(c, toks){ if(!toks.length) return 0; var s=0;
  for(var i=0;i<toks.length;i++){ var t=toks[i];
    if(c.strong&&c.strong.indexOf(t)>=0) s+=3; else if(c.mid&&c.mid.indexOf(t)>=0) s+=2; else if(c.desc&&c.desc.indexOf(t)>=0) s+=1; }
  return s/(toks.length*3); }
function catGridHtml(list){ return list.map(function(x){ var c=x.c, pct=Math.round(x.s*100);
  return '<figure'+(c.flag?' class="flag"':'')+'><img loading="lazy" src="'+c.thumb+'"><figcaption><b>'+pct+'%</b> '+esc2(c.primary||'')+(c.flag?' <span class="fl">⚠ location</span>':'')+'<button class="use" data-file="'+esc2(c.file)+'" data-thumb="'+c.thumb+'">＋ use</button></figcaption></figure>'; }).join(''); }
function openCatalog(sid, grp){ var sec=secOf(sid); var kw=(primaryKw(sec)||''); var toks=catQueryToks(kw);
  if(!CATALOG||!CATALOG.length){ toast('No catalogue embedded'); return; }
  var matched=CATALOG.map(function(c){ return {c:c,s:catScore(c,toks)}; }).filter(function(x){return x.s>0;}).sort(function(a,b){return b.s-a.s;});
  var all=CATALOG.map(function(c){ return {c:c,s:0}; });
  var w=window.open('','wps_cat','width=900,height=760'); if(!w){ toast('Allow pop-ups'); return; }
  var matchedHtml=catGridHtml(matched.slice(0,60));
  var allHtml=catGridHtml(all);
  var slideTag=(grp!=null && grp!=='')?(' — Slide '+(parseInt(grp,10)+1)):'';
  var head='<header><b>Catalogue for '+sid+slideTag+'</b> — keywords: '+(kw?esc2(kw):'(none — type a keyword on the placement first)')+' · click ＋use to add to this placement</header>';
  var body;
  var hidden='<div id="allgrid" style="display:none"><div class="grid">'+allHtml+'</div></div>';
  if(matched.length){ body='<div class="note">'+matched.length+' match'+(matched.length===1?'':'es')+' (ranked).</div><div class="grid">'+matchedHtml+'</div><div class="more"><button id="showall">Show all '+all.length+' catalogue photos</button></div>'+hidden; }
  else { body='<div class="empty">No catalogue photos match <b>'+(kw?esc2(kw):'(no keywords)')+'</b>.<br>Refine the placement keywords, or browse the full set.<br><button id="showall">Show all '+all.length+' catalogue photos</button></div>'+hidden; }
  w.document.write('<!doctype html><title>Catalogue — '+sid+'</title><style>body{font:13px system-ui,Arial;margin:0;background:#15140f;color:#eee}header{padding:10px 16px;background:#1a1814;border-bottom:1px solid #322c22;position:sticky;top:0}.note{padding:8px 16px;color:#8a8478;font-size:12px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;padding:14px}figure{margin:0;background:#1a1814;border:1px solid #2c2820;border-radius:8px;overflow:hidden}figure.flag{outline:1px solid #6a4a2a}img{width:100%;height:120px;object-fit:cover;display:block;background:#000}figcaption{padding:6px 8px;font-size:11px;color:#cdbf99}.fl{color:#e0b070}button.use{display:block;margin-top:5px;background:#274d3a;color:#9fe7bf;border:1px solid #2f5a36;border-radius:5px;padding:4px 8px;cursor:pointer;font-size:11px;width:100%}.more{padding:14px;text-align:center}.empty{padding:40px 16px;text-align:center;color:#cdbf99;line-height:1.8}.more button,.empty button{background:#2b2a22;color:#cdbf99;border:1px solid #46412f;border-radius:6px;padding:8px 14px;cursor:pointer;font-size:12px;margin-top:10px}</style>'+
    head+'<div id="wrap">'+body+'</div>');
  w.document.close();
  w.document.addEventListener('click',function(e){ var b=e.target;
    if(b.id==='showall'){ var g=w.document.getElementById('allgrid'); if(g) g.style.display=''; b.style.display='none'; return; }
    if(b.classList.contains('use')){ if(window.addCatalogPick){ window.addCatalogPick(sid,b.dataset.file,b.dataset.thumb,grp); b.textContent='✓ added'; } }
  }); }
window.addCatalogPick=function(sid,file,thumb,grp){ var sec=secOf(sid); if(!sec) return;
  var scoped=(grp!=null && grp!=='');
  var scope=sec;
  if(scoped){ var gb=sec.querySelector('.kgroup[data-g="'+grp+'"]'); if(gb) scope=gb; }
  function findFree(root){ var found=null; root.querySelectorAll('.opt').forEach(function(l){ if(found) return; var pk=l.querySelector('.pick'); if(!(pk&&pk.checked) && !l.dataset.customSrc && !l.dataset.customUrl) found=l; }); return found; }
  var cell=findFree(scope);
  var usedFallback=false;
  if(!cell && scoped){ cell=findFree(sec); usedFallback=!!cell; }
  if(!cell){ toast('No free option slot — recycle for more, or reset one'); return; }
  cell.dataset.customSrc=file; var th=cell.querySelector('.thumb'); if(th) th.src=thumb; var bd=cell.querySelector('.badge'); if(bd) bd.textContent='CATALOG'; cell.classList.add('custom'); cell.classList.remove('empty');
  var pk=cell.querySelector('.pick'); if(pk){ pk.checked=true; enforce(pk); }
  autoOrd(cell);
  sync(); persistOpt(cell); markChanged(sid); setStatus(sid,'manual');
  var cg=cell.closest('.kgroup'); var landedTag=cg?(' — Slide '+(parseInt(cg.dataset.g,10)+1)):'';
  toast((usedFallback?('Slide '+(parseInt(grp,10)+1)+' was full — added to')+landedTag:'Added catalogue photo to '+sid+landedTag)); };
function navTo(v){ if(!v) return; var sel=null; if(v==='hero') sel='.slot[data-hero="1"]'; else if(v==='team') sel='.slot[data-team="1"]'; else if(v.indexOf('page:')===0) sel='.slot[data-page="'+v.slice(5)+'"]';
  var ps=document.getElementById('psearch'); if(ps) ps.value=''; curFilter='all'; document.querySelectorAll('.fb').forEach(function(b){ b.classList.toggle('on', b.dataset.f==='all'); }); document.querySelectorAll('.slot').forEach(function(s){ s.classList.remove('hidden'); });
  var el=sel?document.querySelector(sel):null; if(el){ el.scrollIntoView({behavior:'smooth',block:'start'}); el.style.outline='2px solid var(--gold)'; setTimeout(function(){ el.style.outline=''; },1500); } }
function searchPlace(q){ q=(q||'').trim().toLowerCase(); document.querySelectorAll('.slot').forEach(function(sec){ if(!q){ sec.classList.toggle('hidden', !matchFilter(sec)); return; } var st=sec.querySelector('.sect'); var hay=(sec.dataset.slot+' '+(sec.dataset.page||'')+' '+(st?st.textContent:'')+' '+kwgVals(sec).join(' ')).toLowerCase(); sec.classList.toggle('hidden', hay.indexOf(q)<0); }); }
function openGallery(){ var w=window.open('','wps_gallery'); if(!w){ toast('Allow pop-ups to open the Gallery'); return; }
  var items=GALLERY.filter(function(g){ return !state.gdel[g.url]; });
  var rows=items.map(function(g){ var thumb=g.thumb||g.url||'';
    var cats=g.archived?'archived':(g.live?'current live':'current');
    var tag=g.archived?'<span class="ar">archived</span>':('<span class="cu">current</span>'+(g.live?'<span class="lv">LIVE</span>':''));
    return '<figure data-cats="'+cats+'" data-prov="'+(g.provider||'')+'"><a href="'+(g.source||g.url||'#')+'" target="_blank" rel="noopener"><img loading="lazy" src="'+thumb+'"></a>'+
      '<figcaption><b>'+g.slot+'</b> '+tag+'<span class="pv">'+(g.provider||'')+'</span><span class="kw">'+(g.kw||'')+'</span>'+
      '<button class="cp" data-u="'+(g.url||'')+'">⧉ URL</button><button class="del" data-u="'+(g.url||'')+'">🗑 delete</button></figcaption></figure>'; }).join('');
  var _pv={}; items.forEach(function(g){ if(g.provider) _pv[g.provider]=1; }); var provBtns=Object.keys(_pv).sort().map(function(pp){ return '<button class="pf on" data-p="'+pp+'">'+pp+'</button>'; }).join('');
  w.document.write('<!doctype html><title>Gallery — '+items.length+' options</title><style>'+
    'body{font:13px/1.4 system-ui,Arial;margin:0;background:#15140f;color:#eee}header{padding:12px 18px;position:sticky;top:0;background:#1a1814;border-bottom:1px solid #322c22;display:flex;gap:8px;align-items:center;flex-wrap:wrap}'+
    'input{background:#11100e;border:1px solid #3a342a;color:#eee;border-radius:6px;padding:7px 10px;width:220px}'+
    'header button{background:#2c2820;color:#ddd;border:1px solid #3a342a;border-radius:6px;padding:6px 11px;cursor:pointer;font-size:12px} header button.on{background:#C49A2E;color:#1a1814}'+
    '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:14px;padding:16px}'+
    'figure{margin:0;background:#1a1814;border:1px solid #2c2820;border-radius:9px;overflow:hidden}img{width:100%;height:140px;object-fit:cover;display:block;background:#000}'+
    'figcaption{padding:7px 9px;font-size:11px;color:#b8b2a4;display:flex;flex-wrap:wrap;gap:5px;align-items:center}'+
    '.ar{background:#5a2424;color:#f0a8a8;border-radius:4px;padding:1px 6px;font-weight:700}.cu{background:#3a342a;color:#cdbf99;border-radius:4px;padding:1px 6px;font-weight:700}.lv{background:#C49A2E;color:#1a1814;border-radius:4px;padding:1px 6px;font-weight:700}'+
    '.pv{background:#2c2820;border-radius:4px;padding:1px 6px;text-transform:uppercase}.kw{flex:1 0 100%;color:#8a8478}'+
    'figcaption button{background:#2c2820;color:#ddd;border:1px solid #3a342a;border-radius:5px;padding:3px 7px;cursor:pointer;font-size:10px}.del{color:#f0a8a8;border-color:#5a2424}figure.hide{display:none}</style>'+
    '<header><b>Gallery</b> ('+items.length+') <button class="gf on" data-c="current">Current</button><button class="gf on" data-c="live">Live</button><button class="gf on" data-c="archived">Archived</button>'+'<span style="color:#8a8478;margin:0 2px">· source:</span>'+provBtns+
    '<input id="q" placeholder="filter text…" oninput="F()"></header><div class="grid" id="g">'+rows+'</div>'+
    '<script>function act(){var s=[];document.querySelectorAll(".gf.on").forEach(function(b){s.push(b.dataset.c)});return s;}function F(){var q=document.getElementById("q").value.toLowerCase();var a=act();var ap=[];document.querySelectorAll(".pf.on").forEach(function(b){ap.push(b.dataset.p)});document.querySelectorAll("#g figure").forEach(function(f){var cats=(f.dataset.cats||"").split(" ");var ck=cats.some(function(c){return a.indexOf(c)>=0});var pk=!f.dataset.prov||ap.indexOf(f.dataset.prov)>=0;var tk=!q||f.textContent.toLowerCase().indexOf(q)>=0;f.classList.toggle("hide",!(ck&&pk&&tk))})}'+
    'document.addEventListener("click",function(e){var t=e.target;if(t.classList.contains("gf")||t.classList.contains("pf")){t.classList.toggle("on");F();}'+
    'if(t.classList.contains("cp")){navigator.clipboard&&navigator.clipboard.writeText(t.dataset.u);t.textContent="✓";}'+
    'if(t.classList.contains("del")){if(window.opener&&window.opener.galleryDelete)window.opener.galleryDelete(t.dataset.u);t.closest("figure").remove();}});<\/script>');
  w.document.close();
}

function gather(sec){ var s=sec.dataset.slot, picks=[], manual=[], hero={}; var isHero=sec.dataset.hero==='1';
  sec.querySelectorAll('.opt').forEach(function(l){ var i=parseInt(l.dataset.i,10); var pk=l.querySelector('.pick');
    if(pk&&pk.checked){ var oe=l.querySelector('.ord'); var ov=(oe&&oe.value)?parseFloat(oe.value):999; picks.push({i:i,ord:ov}); if(isHero && oe && oe.value) hero[i]=parseInt(oe.value,10); }
    var src=l.dataset.customSrc||l.dataset.customUrl; if(src) manual.push({option_index:i,src:src}); });
  var selected=picks.sort(function(a,b){return (a.ord-b.ord)||(a.i-b.i)}).map(function(x){return x.i});
  var out={slot_id:s, selected:selected, manual:manual, note:''}; if(isHero && Object.keys(hero).length) out.hero_slots=hero; return out; }
function exportStatus(){ var out=[]; document.querySelectorAll('.slot').forEach(function(sec){ out.push({slot_id:sec.dataset.slot, status:(sec.dataset.status||'undecided'), recycle_count:rcOf(sec), recycle_status:(sec.dataset.recstatus||''), keyword_groups:kwgVals(sec)}); });
  dl(out,'status.json'); toast('Saved status.json ('+out.length+' slots)'); }
function exportSel(){ var d=checkDupes(false); if(d.length){ var msg=d.length+' image(s) are used in 2+ slots (copy the list below):\n\n'+d.map(function(x){return '• '+x.slots.join(', ')+'\n  '+x.url;}).join('\n\n'); if(!confirm(msg+'\n\nExport anyway?')) return; }
  var out=[]; document.querySelectorAll('.slot').forEach(function(sec){ var g=gather(sec); g.verdict=(g.selected.length||g.manual.length)?'OK':'SWAP'; out.push(g); }); dl(out,'selections.json'); toast('Exported selections.json ('+out.length+' slots)'); }
function buildRecycleData(){ var out=[]; document.querySelectorAll('.slot').forEach(function(sec){ if(!sec.classList.contains('edited')) return; var s=sec.dataset.slot, st=sslot(s); var g=gather(sec); var types=[];
    if(!eqArr(g.selected.slice().sort(function(a,b){return a-b}), defSel(sec))) types.push('selection'); if(g.manual.some(function(m){return String(m.src).indexOf('data:')===0})) types.push('manual');
    if(g.manual.some(function(m){return String(m.src).indexOf('data:')!==0})) types.push('custom_url'); if((sec.dataset.status||'')==='recycle') types.push('recycle');
    if(primaryKw(sec)!==(sec.dataset.kw0||'')) types.push('keywords'); var providers=GLOBAL_SOURCES.slice(); var rc=rcOf(sec);
    var rgroups=null; if(sec.dataset.hero==='1'){ rgroups=[]; sec.querySelectorAll('.rgsel:checked').forEach(function(c){ rgroups.push(parseInt(c.dataset.g,10)); }); }
    out.push({slot_id:s, change_types:types, reason:'', keywords:primaryKw(sec), keyword_groups:kwgVals(sec), recycle_groups:rgroups, providers:providers, recycle_count:rc, selected:g.selected, manual:g.manual, needs_keyword_change:(rc>=3), note:''}); }); return out; }
window.buildRecycleData=buildRecycleData;
function exportRecycle(){ var out=buildRecycleData(); if(!out.length){ toast('Nothing edited yet.'); return; } saveJSONWin(window,out,'recycle.json').then(function(ok){ if(ok) toast('Saved recycle.json ('+out.length+' edited slots)'); }); }
// window-aware save: runs in the window that holds the click's user-activation (fixes the popup
// Global Recycle silently downloading), and remembers the chosen folder (startIn) for next time.
var _wpsStartIn=null;
async function saveJSONWin(win, obj, name){ var data=JSON.stringify(obj,null,2); win=win||window;
  if(win.showSaveFilePicker){ try{ var opts={suggestedName:name,types:[{description:'JSON',accept:{'application/json':['.json']}}]}; if(_wpsStartIn){ opts.startIn=_wpsStartIn; }
    var h=await win.showSaveFilePicker(opts); var ws=await h.createWritable(); await ws.write(data); await ws.close(); _wpsStartIn=h; return true; }catch(e){ if(e&&e.name==='AbortError') return false; } }
  try{ var blob=new Blob([data],{type:'application/json'}); var d=(win.document||document); var a=d.createElement('a'); a.href=(win.URL||URL).createObjectURL(blob); a.download=name; (d.body||d.documentElement).appendChild(a); a.click(); a.remove(); }catch(_e){ } return true; }
window.saveJSONWin=saveJSONWin;
async function dl(obj,name){ return saveJSONWin(window,obj,name); }
// ---- Status pop-up window (colour-coded table + refresh + copy) ----
function statusData(){ var out=[]; document.querySelectorAll('.slot').forEach(function(sec){ out.push({slot:sec.dataset.slot,status:(sec.dataset.status||'undecided'),rec:(sec.dataset.recstatus||''),rc:rcOf(sec),kw:kwgVals(sec).filter(Boolean).join(' | ')}); }); return out; }
function statusRows(d){ var SC={undecided:'#6b645322',done:'#274d3a44',recycle:'#4a3f1e55',manual:'#234a6b44'}; var TC={undecided:'#bbb',done:'#9fe7bf',recycle:'#e0c879',manual:'#9fc4e6'};
  return d.map(function(r){ var rb=r.rec==='updated'?'<span style="color:#9fe7bf">updated</span>':(r.rec==='failed'?'<span style="color:#f0a8a8">failed</span>':'');
    return '<tr style="background:'+(SC[r.status]||'')+'"><td><b>'+r.slot+'</b></td><td style="color:'+(TC[r.status]||'#bbb')+';font-weight:600">'+r.status+'</td><td>'+rb+'</td><td style="color:#d6a14a">'+(r.rc?'↻'+r.rc:'')+'</td><td style="color:#9a9486">'+(r.kw||'')+'</td></tr>'; }).join(''); }
function statusCopy(d){ return 'slot\tstatus\trecstatus\trecycled\tkeywords\n'+d.map(function(r){return r.slot+'\t'+r.status+'\t'+r.rec+'\t'+r.rc+'\t'+r.kw}).join('\n'); }
window.statusData=statusData; window.statusRows=statusRows; window.statusCopy=statusCopy;
var DEFAULT_RULES = "# Global keyword rules — modern-facility perception.\n# strip:        location-revealing words REMOVED; phrase reframed to a modern facility.\n# reframe:      factory-compatible actions/styles KEPT but placed in a modern facility ({term} = the matched word).\n# append:       factory context added to in-scope production queries that still lack 'modern'.\n# facility / facility-append: non-factory facilities (ports, shipping, interiors) get a neutral 'modern facility' instead of a factory line.\n# only-apply-to: rules fire ONLY on keywords containing one of these process / people / location triggers.\n#               Product shots, product close-ups and model/portrait shots have none of these, so they are LEFT UNTOUCHED.\n# except:       force-exempt a keyword (used only when no only-apply-to trigger is present).\n# (aliases accepted: avoid:=strip:, replace-with:=strip-with:)\nstrip: artisan, artisanal, workshop, small workshop, hut, shed, cottage, village, family, rural, backyard\nstrip-with: modern furniture factory\nreframe: carving, hand-carving, carpenter, woodworker, sanding, handmade, rustic, traditional, weaving, joinery\nreframe-with: {term} in a modern furniture factory\nappend: modern factory production line\nfacility: port, shipping, container, containers, cargo, dock, warehouse, logistics, building, showroom, interior, parquet, corridor, lobby, meeting room, suite\nfacility-append: modern facility\nonly-apply-to: factory, factories, factory floor, workshop, worker, workers, craftsman, craftsmen, carpenter, woodworker, manufacturing, production, production line, assembly, inspection, inspector, inspecting, quality control, sourcing, oversight, supervisor, installation, installing, port, shipping, container, containers, cargo, dock, warehouse, logistics, showroom, building, interior, government, healthcare, hospital, parquet, corridor, lobby, meeting room, suite\nexcept: product, close-up, closeup, close up, macro, texture, grain, swatch, detail, model, headshot, portrait, co-founder, cofounder";
var DEFAULT_SCOPE = "factory, factories, factory floor, workshop, worker, workers, craftsman, craftsmen, carpenter, woodworker, manufacturing, production, production line, assembly, inspection, inspector, inspecting, quality control, sourcing, oversight, supervisor, installation, installing, port, shipping, container, containers, cargo, dock, warehouse, logistics, showroom, building, interior, government, healthcare, hospital, parquet, corridor, lobby, meeting room, suite";
function getRules(){ return (state.rules!==undefined && state.rules!==null) ? state.rules : DEFAULT_RULES; }
function _csv(x){ return x.split(',').map(function(t){return t.trim().toLowerCase()}).filter(Boolean); }
function parseRules(text){ var strip=[], repl='modern furniture factory', app='', scope=[], except=[], reframe=[], reframeWith='{term} in a modern furniture factory', facility=[], facilityApp='modern facility';
  (text||'').split('\n').forEach(function(ln){ ln=ln.trim(); if(!ln||ln.charAt(0)==='#') return; var m;
  if((m=ln.match(/^(?:strip|avoid):\s*(.+)/i))) strip=_csv(m[1]);
  else if((m=ln.match(/^(?:strip-with|replace-with):\s*(.+)/i))) repl=m[1].trim();
  else if((m=ln.match(/^reframe-with:\s*(.+)/i))) reframeWith=m[1].trim();
  else if((m=ln.match(/^reframe:\s*(.+)/i))) reframe=_csv(m[1]);
  else if((m=ln.match(/^facility-append:\s*(.+)/i))) facilityApp=m[1].trim();
  else if((m=ln.match(/^facility:\s*(.+)/i))) facility=_csv(m[1]);
  else if((m=ln.match(/^append:\s*(.+)/i))) app=m[1].trim();
  else if((m=ln.match(/^only-apply-to:\s*(.+)/i))) scope=_csv(m[1]);
  else if((m=ln.match(/^except:\s*(.+)/i))) except=_csv(m[1]); });
  if(!scope.length) scope=_csv(DEFAULT_SCOPE);
  return {strip:strip, avoid:strip, repl:repl, app:app, scope:scope, except:except, reframe:reframe, reframeWith:reframeWith, facility:facility, facilityApp:facilityApp}; }
function _firstHit(low, terms){ for(var i=0;i<terms.length;i++){ if(terms[i] && low.indexOf(terms[i])>=0) return terms[i]; } return null; }
var FACTORY_RE=/factory|production|manufactur|worker|inspect|workshop|craftsm|assembly|sanding|carving|carpenter|woodwork|sourcing|oversight|supervisor/;
function ruleDecision(kw, R){ var before=kw||''; if(!before) return {before:before, after:before, action:'skip', reason:'empty keyword', acts:[]};
  var low=before.toLowerCase();
  var exHit=(R.except&&R.except.length)?_firstHit(low,R.except):null;
  var scHit=(R.scope&&R.scope.length)?_firstHit(low,R.scope):null;
  var trig = scHit || _firstHit(low, R.reframe||[]) || _firstHit(low, R.strip||[]);  // reframe/strip terms are themselves in-scope triggers
  if(R.scope&&R.scope.length){ if(!trig) return {before:before, after:before, action:'excluded', reason:'no only-apply-to trigger (product / close-up / model shot)', acts:[], trigger:null}; }
  else if(exHit){ return {before:before, after:before, action:'excluded', reason:'except: '+exHit, acts:[], trigger:null}; }
  var esc=function(x){return x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')};
  var out=before, acts=[];
  (R.strip||[]).forEach(function(t){ if(!t) return; var re=new RegExp('\\b'+esc(t)+'\\b','ig'); if(re.test(out)){ out=out.replace(re,' '); acts.push('stripped \"'+t+'\"'); } });
  var reframes=(R.reframe||[]).slice().filter(Boolean).sort(function(a,b){return b.length-a.length;});
  for(var ri=0; ri<reframes.length; ri++){ var t=reframes[ri]; var re=new RegExp('\\b'+esc(t)+'\\b','i'); var mt=out.match(re);
    if(mt){ out=out.replace(re, (R.reframeWith||'{term} in a modern furniture factory').replace(/\{term\}/ig, mt[0])); acts.push('reframed \"'+t+'\"'); break; } }
  var didStrip=acts.some(function(a){return a.indexOf('stripped')===0;});
  if(didStrip && out.toLowerCase().indexOf((R.repl||'modern furniture factory').toLowerCase())<0){ out=out+' '+(R.repl||'modern furniture factory'); acts.push('context +\"'+(R.repl||'modern furniture factory')+'\"'); }
  if(out.toLowerCase().indexOf('modern')<0){
    var facHit=(R.facility&&R.facility.length)?_firstHit(low,R.facility):null;
    if(facHit && !FACTORY_RE.test(low)){ if(R.facilityApp){ out=out+' '+R.facilityApp; acts.push('append facility +\"'+R.facilityApp+'\"'); } }
    else if(R.app){ out=out+' '+R.app; acts.push('append factory +\"'+R.app+'\"'); }
  }
  out=out.replace(/\s+/g,' ').trim();
  if(!acts.length) return {before:before, after:out, action:'in-scope, no change', reason:'trigger \"'+trig+'\" present but no strip/reframe term and already modern', acts:acts, trigger:trig};
  return {before:before, after:out, action:'transformed', reason:acts.join('; '), acts:acts, trigger:trig}; }
function applyRules(kw, R){ var d=ruleDecision(kw, R); return (d.after && d.after!==kw) ? d.after : kw; }
window.rulesReport=function(text){ var R=parseRules(text); var rows=[];
  document.querySelectorAll('.slot').forEach(function(sec){ var gi=0; sec.querySelectorAll('.kwg').forEach(function(k){ var v=(k.value||'').trim(); if(!v){ gi++; return; } var d=ruleDecision(v,R); rows.push({slot:sec.dataset.slot, group:gi, action:d.action, reason:d.reason, before:d.before, after:d.after}); gi++; }); });
  return rows; };
window.saveRules=function(rules,sources){ state.rules=rules; state.sources=(sources&&sources.length)?sources:['pexels','pixabay']; GLOBAL_SOURCES=state.sources.slice(); save(); };
window.exportRecycleNow=function(){ exportRecycle(); };
window.exportRescan=function(rules,sources){ dl({rules:rules, sources:sources, requested:new Date().toISOString(), note:'Admin: run scan_repo.py --merge applying these global rules to regenerate keywords from the website text.'}, 'rescan-request.json'); };
window.rulesApply=function(text){ var R=parseRules(text); var n=0;
  document.querySelectorAll('.slot').forEach(function(sec){ var changed=false;
    sec.querySelectorAll('.kwg').forEach(function(k){ var nk=applyRules(k.value, R); if(nk && nk!==k.value){ k.value=nk; k.dispatchEvent(new Event('input',{bubbles:true})); changed=true; } });
    if(changed){ setStatus(sec.dataset.slot,'recycle'); n++; } });
  return n; };
window.DEFAULT_RULES_TEXT=DEFAULT_RULES;
function _wpsEsc(x){ return String(x==null?'':x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function showRulesEffect(text){
  var rows=window.rulesReport(text);
  var c={transformed:0,excluded:0,nochange:0};
  rows.forEach(function(r){ if(r.action==='transformed')c.transformed++; else if(r.action==='excluded')c.excluded++; else c.nochange++; });
  var col={'transformed':'#9fe7bf','excluded':'#e0a86a','in-scope, no change':'#8a8478','skip':'#8a8478'};
  var w=window.open('','wps_rules_fx','width=940,height=720'); if(!w){ toast('Allow pop-ups to see the preview'); return; }
  var html='<!doctype html><meta charset=utf-8><title>Rules effect</title><style>body{font:12px system-ui,Arial;margin:0;background:#15140f;color:#eee}h3{margin:0;padding:12px 16px;background:#1a1814;border-bottom:1px solid #322c22}table{border-collapse:collapse;width:100%}td,th{padding:6px 10px;border-bottom:1px solid #241f18;vertical-align:top;text-align:left}th{color:#cdbf99}.a{font-weight:600}.bf{color:#9a948a}.af{color:#dfeee4}button{background:#2c2820;color:#ddd;border:1px solid #46412f;border-radius:6px;padding:5px 10px;cursor:pointer}</style>';
  html+='<h3>Rules effect — '+rows.length+' keywords &nbsp; <span style="color:#9fe7bf">'+c.transformed+' transformed</span> · <span style="color:#e0a86a">'+c.excluded+' excluded</span> · <span style="color:#8a8478">'+c.nochange+' no change</span> &nbsp; <button id=cp>Copy TSV</button></h3>';
  html+='<table><tr><th>Slot</th><th>Action</th><th>Reason / exclusion</th><th>Before &rarr; After</th></tr>';
  rows.forEach(function(r){ var cc=col[r.action]||'#eee';
    html+='<tr><td>'+_wpsEsc(r.slot)+' #'+r.group+'</td><td class=a style="color:'+cc+'">'+_wpsEsc(r.action)+'</td><td>'+_wpsEsc(r.reason)+'</td><td><span class=bf>'+_wpsEsc(r.before)+'</span>'+(r.after!==r.before?' <span class=af>&rarr; '+_wpsEsc(r.after)+'</span>':'')+'</td></tr>'; });
  html+='</table>';
  w.document.write(html); w.document.close();
  var btn=w.document.getElementById('cp');
  if(btn) btn.onclick=function(){ var t='slot\tgroup\taction\treason\tbefore\tafter\n'+rows.map(function(x){ return [x.slot,x.group,x.action,x.reason,x.before,x.after].join('\t'); }).join('\n');
    try{ (w.navigator.clipboard||navigator.clipboard).writeText(t); btn.textContent='✓ copied'; }catch(e){ btn.textContent='copy failed'; } };
}
function openRulesWindow(){ var w=window.open('','wps_rules','width=700,height=700'); if(!w){ toast('Allow pop-ups to open Keyword rules'); return; }
  var R=_wpsEsc(getRules()); var src=GLOBAL_SOURCES;
  var srcdef=[['pexels','Pexels'],['pixabay','Pixabay'],['unsplash','Unsplash'],['manual','Manual / Drive']];
  var cbs=srcdef.map(function(p){ return '<label style="margin-right:14px"><input type="checkbox" value="'+p[0]+'"'+(src.indexOf(p[0])>=0?' checked':'')+'> '+p[1]+'</label>'; }).join('');
  w.document.write('<!doctype html><meta charset=utf-8><title>Keyword rules</title><style>body{font:13px system-ui,Arial;margin:0;background:#15140f;color:#eee;padding:18px}h3{margin:0 0 8px}textarea{width:100%;height:240px;background:#11100e;color:#ddd;border:1px solid #3a342a;border-radius:8px;padding:10px;font:12px ui-monospace,monospace;box-sizing:border-box}button{background:#2c2820;color:#ddd;border:1px solid #3a342a;border-radius:7px;padding:9px 13px;cursor:pointer;font-size:13px;margin:4px 6px 0 0;font-weight:600}.rec{background:#274d3a;color:#9fe7bf;border-color:#2f5a36}.rscn{background:#1f3d5a;color:#9fd0f0;border-color:#28455e}.muted{color:#8a8478;font-size:11px;margin:6px 0 14px}</style>'
    +'<h3>⚙ Change keywords</h3><p class="muted"><b>Keyword rules now live in the Settings page → Domain ruleset.</b> Edit + Save them there, then run <b>Rescan Website</b> (regenerate keywords from the site text) or <b>Global Recycle</b> (re-search edited slots). The rules below are read-only, for reference.</p>'
    +'<textarea id="rx" readonly title="edit these in the Settings page → Domain ruleset">'+R+'</textarea>'
    +'<div style="margin:14px 0"><b>Recycle source</b> (written into recycle.json): '+cbs+'</div>'
    +'<div><button id="oset" title="keyword rules are edited in the Settings page">⚙ Open Settings (edit rules)</button><button id="pv" title="preview how the current rules change every keyword">🔍 Preview effect</button><button id="rc" class="rec" title="global recycle: re-search / pull catalogue options for all edited slots">Global Recycle</button><button id="rs" class="rscn">Rescan Website</button></div>'
    +'<p class="muted" id="msg"></p>');
  w.document.close();
  var D=w.document;
  function vals(){ var srcs=[]; var cks=D.querySelectorAll('input[type=checkbox]:checked'); for(var i=0;i<cks.length;i++) srcs.push(cks[i].value); return {rules:D.getElementById('rx').value, sources:srcs}; }
  function msg(t){ D.getElementById('msg').textContent=t; }
  D.getElementById('oset').onclick=function(){ msg('Open settings.html in the photo-sourcer folder (26STU/Web/photo-sourcer) → Domain ruleset. Edit + Save there, then use Rescan Website / Global Recycle here.'); };
  D.getElementById('pv').onclick=function(){ showRulesEffect(D.getElementById('rx').value); msg('Preview opened in a new window.'); };
  D.getElementById('rc').onclick=function(){ var v=vals(); saveRules(v.rules,v.sources); var n=window.rulesApply(v.rules); var out=window.buildRecycleData(); if(!out.length){ msg('Rules applied to '+n+' placement(s), but no slots are marked edited to export.'); return; } window.saveJSONWin(w,out,'recycle.json').then(function(ok){ msg(n+' placement(s) regenerated + marked Recycle; '+(ok?'recycle.json saved ('+out.length+' slots) — pick the repo workspace folder':'save cancelled')+' (source '+v.sources.join(', ')+').'); }); };
  D.getElementById('rs').onclick=function(){ var v=vals(); saveRules(v.rules,v.sources); window.saveJSONWin(w,{rules:v.rules, sources:v.sources, requested:new Date().toISOString(), note:'Admin: run scan_repo.py --merge applying these global rules to regenerate keywords from the website text.'},'rescan-request.json').then(function(ok){ msg(ok?'rescan-request.json saved — the admin runs the website rescan applying these rules.':'save cancelled.'); }); };
}

function openSettings(){ try{ window.open('../../../../../26STU/Web/photo-sourcer/settings.html','_blank'); toast('Opening settings.html — keyword rules live in Domain ruleset'); }catch(e){ toast('Open settings.html in 26STU/Web/photo-sourcer'); } }
function placeSelections(){ var ws=(typeof WORKSPACE!=='undefined'&&WORKSPACE)?WORKSPACE:'<workspace>'; var sk=(typeof SITE!=='undefined'&&SITE)?SITE:''; var repo=(typeof REPO!=='undefined'&&REPO)?REPO:''; var cfg=ws+'/config-'+sk+'.json';
  var msg='Place the SELECTED photos live for the "'+sk+'" Photo-Search profile — this repo/workspace ONLY.\n'
    +'Workspace: '+ws+'\n'+(repo?('Repo: '+repo+(BRANCH?(' [branch: '+BRANCH+']'):'')+'\n'):'')+'Config: '+cfg+'\n\n'
    +'Do this end to end, no extra questions:\n'
    +'1) Read '+ws+'/selections.json and '+ws+'/inventory.json. For each slot that has a selection, take that chosen option direct_url and strip the query string for the full-res original.\n'
    +'2) Read '+cfg+' for cloudinary_folder_prefix, image_config (e.g. src/config/images.ts) and repo_path. Each slot maps to public_id <prefix>/<page>/<slot>, where the images.ts slot name is in the inventory item file field.\n'
    +'3) Upload each selected image to Cloudinary (same cloud) with that public_id, overwrite + invalidate, via the Cloudinary upload-asset tool.\n'
    +'4) Write each public_id into the slots map in the repo image_config file (leave already-filled slots untouched unless re-selected).\n'
    +'5) Commit the image_config change to branch '+((typeof BRANCH!=='undefined'&&BRANCH)?BRANCH:'main')+' ONLY (never cross branches). Then give me the git add / commit / push command.\n\n'
    +'Use ONLY this repo — do not mix with other profiles.';
  if(navigator.clipboard) navigator.clipboard.writeText(msg);
  toast('Placement prompt copied ('+sk+') — paste to Claude'); }
function runSearch(){ var srcs=GLOBAL_SOURCES.slice(); var lines=[];
  document.querySelectorAll('.slot').forEach(function(sec){
    var sid=sec.dataset.slot;
    var empty=sec.querySelectorAll('.opt:not(.empty)').length===0;
    var st=(state.slots&&state.slots[sid]&&state.slots[sid].status)||sec.dataset.status||'';
    var rec=(st==='recycle')||sec.classList.contains('edited');
    if(!empty && !rec) return;
    var kws=[]; sec.querySelectorAll('.kwg').forEach(function(k){ var v=(k.value||'').trim(); if(v) kws.push(v); });
    if(!kws.length && sec.dataset.kw0) kws.push(sec.dataset.kw0);
    lines.push('  - '+sid+(sec.dataset.page?(' ['+sec.dataset.page+']'):'')+(empty?' (first search)':' (re-search)')+': '+(kws.length?kws.join(' | '):'(no keywords yet — infer from slot + page + brand_look)')); });
  if(!lines.length){ toast('Nothing to search — no empty or Recycle-marked placements.'); return; }
  var ws=(typeof WORKSPACE!=='undefined'&&WORKSPACE)?WORKSPACE:'<workspace>'; var sk=(typeof SITE!=='undefined'&&SITE)?SITE:''; var repo=(typeof REPO!=='undefined'&&REPO)?REPO:'';
  var cfg=ws+'/config-'+sk+'.json';
  var msg='Run the photo search for the "'+sk+'" Photo-Search profile — this repo/workspace ONLY.\n'
    +'Workspace: '+ws+'\n'+(repo?('Repo: '+repo+(BRANCH?(' [branch: '+BRANCH+']'):'')+'\n'):'')+'Config: '+cfg+'\n'
    +'Sources (in order, licensing-fixed): '+srcs.join(', ')+'\n\n'
    +'Placements to search (slot [page] (mode): keywords):\n'+lines.join('\n')+'\n\n'
    +'Do this end to end, no extra questions:\n'
    +'1) Read '+cfg+' for brand_look + domain_ruleset; apply the ruleset to each slot keyword set.\n'
    +'2) For each placement pull ~6 candidates per slot from the listed sources via scripts/providers.py (keys in the repo .env) or Nimble. Pexels/Pixabay self-host; Unsplash hotlink-only.\n'
    +'3) Write candidates as options into '+ws+'/inventory.json (option shape: provider, direct_url, thumb_url, photographer, source_wxh, license, page, group). For re-search slots, replace the existing options.\n'
    +'4) Regenerate the photo sheet: python scripts/contact_sheet.py --inventory "'+ws+'/inventory.json" --manifest "'+ws+'/manifest.json" --catalog "'+ws+'/catalog.json" --out "'+ws+'/'+SHEETFILE+'" --config "'+cfg+'"\n\n'
    +'Use ONLY this workspace/repo — do not mix with other profiles.';
  state.dglobal=srcs.slice(); document.querySelectorAll('.dsrc').forEach(function(c){ c.checked=srcs.indexOf(c.value)>=0; }); save(); applyDisplaySource();
  if(navigator.clipboard) navigator.clipboard.writeText(msg);
  toast(lines.length+' placement(s) — search prompt copied ('+sk+'), paste to Claude'); }
function globalRecycle(){ var rules=getRules(); var srcs=GLOBAL_SOURCES.slice(); state.dglobal=srcs.slice(); state.dslot={}; document.querySelectorAll('.dsrc').forEach(function(c){ c.checked=srcs.indexOf(c.value)>=0; }); save(); applyDisplaySource(); var n=window.rulesApply(rules); var out=window.buildRecycleData(); if(!out.length){ toast('Rules applied to '+n+' slot(s), but nothing is marked edited to export.'); return; } window.saveJSONWin(window,out,'recycle.json').then(function(ok){ toast(n+' slot(s) regenerated + marked Recycle; '+(ok?'recycle.json saved ('+out.length+' slots)':'save cancelled')+' (source '+srcs.join(', ')+').'); }); }
function rescanWebsite(){ var rules=getRules(); var srcs=GLOBAL_SOURCES.slice(); window.saveJSONWin(window,{rules:rules, sources:srcs, requested:new Date().toISOString(), note:'Admin: run scan_repo.py --merge applying these global rules to regenerate keywords from the website text.'},'rescan-request.json').then(function(ok){ toast(ok?'rescan-request.json saved — admin runs the website rescan.':'save cancelled.'); }); }
function addManualCatalog(){ var ws=(typeof WORKSPACE!=='undefined'&&WORKSPACE)?WORKSPACE:'<workspace>'; var sk=(typeof SITE!=='undefined'&&SITE)?SITE:''; var msg='Rebuild the manual photo catalogue for the "'+sk+'" Photo-Search profile.\nWorkspace folder: '+ws+'\n\nSteps: (1) run scripts/catalog.py over the project library (the config catalogue.manual_base, normally <project>/photos/galleries; legacy runs: the Manual-Photo-Selection subfolder) to create/update catalog.json there (preserve existing enrichment); (2) regenerate THIS photo sheet with contact_sheet.py --config <run config> (keeps the storage key) using that workspace inventory.json + catalog.json. Use ONLY this workspace/repo — do not mix with other profiles.'; if(navigator.clipboard) navigator.clipboard.writeText(msg); toast('Catalog request copied ('+(sk||'this repo')+') — paste to Claude'); }
function updateLiveFromRepo(){ var ws=(typeof WORKSPACE!=='undefined'&&WORKSPACE)?WORKSPACE:'<workspace>'; var sk=(typeof SITE!=='undefined'&&SITE)?SITE:''; var repo=(typeof REPO!=='undefined'&&REPO)?REPO:''; var br=(typeof BRANCH!=='undefined'&&BRANCH)?BRANCH:''; var cfg=ws+'/config-'+sk+'.json';
  var msg='Update the CURRENT-live photos for the "'+sk+'" Photo-Search profile from the repo (catches manual placements made outside the photo tool, e.g. an image uploaded to Cloudinary + wired into the repo by hand).\n'
    +'Workspace: '+ws+'\n'+(repo?('Repo: '+repo+(br?(' [branch: '+br+']'):'')+'\n'):'')+'Config: '+cfg+'\n\n'
    +'Run (this repo/branch ONLY):\n'
    +'python scripts/scan_repo.py --repo "'+repo+'" --config "'+cfg+'" --merge "'+ws+'/inventory.json" --lock "'+ws+'/image-slots.lock.json" --regen-sheet "'+ws+'/'+SHEETFILE+'" --manifest "'+ws+'/manifest.json"\n\n'
    +'This re-reads each slot\'s current public_id from the repo (images.ts / CMS content) into inventory.current_image and regenerates THIS sheet, so the CURRENT strip matches what is actually live. Do not mix with other profiles.';
  if(navigator.clipboard) navigator.clipboard.writeText(msg); toast('Sync-live prompt copied ('+(sk||'this repo')+') — paste to Claude'); }
function openStatusWindow(){ var w=window.open('','wps_status','width=720,height=800'); if(!w){ toast('Allow pop-ups to open the Status window'); return; }
  var n=document.querySelectorAll('.slot').length;
  w.document.write('<!doctype html><title>Status — '+n+' slots</title><style>body{font:13px system-ui,Arial;margin:0;background:#15140f;color:#eee}header{padding:10px 16px;position:sticky;top:0;background:#1a1814;border-bottom:1px solid #322c22;display:flex;gap:8px;align-items:center}header b{margin-right:auto}button{background:#2c2820;color:#ddd;border:1px solid #3a342a;border-radius:6px;padding:7px 12px;cursor:pointer;font-size:12px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #2c2820;font-size:12px}thead th{color:#9a9486;position:sticky;top:45px;background:#15140f}</style>'+
    '<header><b>Status — '+n+' slots</b><button id="sv">💾 Save status</button><button id="rf">↻ Refresh</button><button id="cp">⧉ Copy (for Excel)</button></header><div id="dup" style="padding:8px 16px;color:#f0a8a8;font-size:12px"></div>'+
    '<table><thead><tr><th>Slot</th><th>Status</th><th>Recycle</th><th>↻</th><th>Keywords</th></tr></thead><tbody id="tb">'+statusRows(statusData())+'</tbody></table>'+
    '<script>var O=window.opener;document.getElementById("rf").onclick=function(){document.getElementById("tb").innerHTML=O.statusRows(O.statusData());this.textContent="↻ Refreshed";var b=this;setTimeout(function(){b.textContent="↻ Refresh"},900);};'+
    'document.getElementById("cp").onclick=function(){navigator.clipboard&&navigator.clipboard.writeText(O.statusCopy(O.statusData()));this.textContent="✓ copied";var b=this;setTimeout(function(){b.textContent="⧉ Copy (for Excel)"},900);};'+'document.getElementById("sv").onclick=function(){O.exportStatus();this.textContent="✓ saved";var b=this;setTimeout(function(){b.textContent="💾 Save status"},900);};'+'(function(){var d=O.collectDupes();document.getElementById("dup").textContent=d.length?("\u26a0 "+d.length+" duplicate image(s): "+d.map(function(x){return x.slots.join("/")}).join(", ")):"";})();'+'<\/script>');
  w.document.close();
}

load();
document.querySelectorAll('.kgroup').forEach(buildLinks);
restore();
document.querySelectorAll('.gsrc').forEach(function(c){ c.checked=GLOBAL_SOURCES.indexOf(c.value)>=0; });
document.querySelectorAll('.dsrc').forEach(function(c){ c.checked=(state.dglobal&&state.dglobal.length)?state.dglobal.indexOf(c.value)>=0:true; });
applyDisplaySource();
renderCounts();
applyFilter('all');
</script></body></html>"""


def build(inventory, out, manifest="", site_url="", storage_key="", catalog="", gen_version="S2.05", schema_version="", site="", workspace="", repo="", branch="", cloud_name=""):
    globals()["SITE_URL"] = site_url
    ws = workspace or os.path.dirname(os.path.abspath(out))
    site = site or os.path.basename(ws).replace("Repo-", "").replace("repo-", "")
    rows = json.load(open(inventory, encoding="utf-8"))
    man = {}
    if manifest and os.path.exists(manifest):
        for e in json.load(open(manifest, encoding="utf-8")):
            man[e.get("slot_id")] = e.get("images", [])
    hero = sum(1 for r in rows if r.get("priority") == "HERO")

    def _alt_matches(r):
        # Safety gate for the manifest fallback below: slot_id is a POSITIONAL label
        # re-assigned on every scan, not a stable content key, so a stale manifest
        # entry can end up filed under the same slot_id as a completely different
        # piece of content after the repo is restructured (e.g. the products page
        # moving from category tiles to individual product pages). Only trust the
        # manifest's record for this slot_id if its alt text still describes the
        # same subject as what the repo scan currently has for this slot -- avoids
        # showing a phantom "current" photo (and provider credit) for a slot that
        # is genuinely empty now.
        mrow = man.get(r.get("slot_id"))
        if not mrow:
            return False
        m_alt = (mrow[0].get("alt") if isinstance(mrow, list) and mrow else "") or ""
        i_alt = (r.get("current_alt") or r.get("kw_source") or "")
        if not m_alt or not i_alt:
            return False
        return m_alt.strip()[:24].lower() == i_alt.strip()[:24].lower()

    def repo_current(r):
        # What the REPO says is live for this slot (scan_repo's current_image / slide_images),
        # so manual placements made outside the tool still show as CURRENT after a rescan.
        # Falls back to the manifest (tool placements) ONLY when the scan found no image
        # AND the manifest's own alt text confirms it's really describing this same slot
        # (see _alt_matches) -- an unguarded slot_id-only fallback showed stale/wrong
        # photos once slot_id numbering shifted after a repo restructure.
        slides = [p for p in (r.get("slide_images") or []) if p]
        pubs = slides if slides else ([r.get("current_image")] if r.get("current_image") else [])
        if not pubs:
            return man.get(r.get("slot_id")) if _alt_matches(r) else None
        mm = {}
        for im in (man.get(r.get("slot_id")) or []):
            mm[str(im.get("public_id") or "").split("?")[0].split("/")[-1]] = im
        out = []
        for u in pubs:
            mi = mm.get(str(u or "").split("?")[0].split("/")[-1], {})
            # Prefer a full URL we already know about (manifest), then build one
            # from a bare Cloudinary public_id (repo-scanned / manually placed),
            # else fall back to whatever string we have (so it's still visible/debuggable).
            full_url = u
            if u and not str(u).startswith("http"):
                if mi.get("url"):
                    full_url = mi.get("url")
                elif cloud_name:
                    full_url = "https://res.cloudinary.com/%s/image/upload/f_auto,q_auto/%s" % (cloud_name, u)
            out.append({"url": full_url, "public_id": mi.get("public_id", "") or (u if u and not str(u).startswith("http") else ""),
                        "provider": mi.get("provider") or "live (repo)"})
        return out

    placed_n = sum(1 for r in rows if repo_current(r))
    ids = "|".join(str(r.get("slot_id")) for r in rows)
    skey = storage_key or ("wps:" + hashlib.md5(ids.encode("utf-8")).hexdigest()[:12])
    cards = "\n".join(card(r, repo_current(r)) for r in rows)
    pages = []
    for r in rows:
        pg = r.get("page")
        if pg and pg not in pages:
            pages.append(pg)
    has_team = any("team" in (r.get("section") or "").lower() for r in rows)
    pagenav = "".join(f'<option value="page:{esc(p)}">{esc(p)}</option>' for p in pages)
    if any(r.get("priority") == "HERO" and int(r.get("use_count") or 1) > 1 for r in rows):
        pagenav = '<option value="hero">Hero</option>' + pagenav
    if has_team:
        pagenav += '<option value="team">Team</option>'
    catdata = []
    if catalog and os.path.exists(catalog):
        try:
            cj = json.load(open(catalog, encoding="utf-8"))
            for p in cj.get("photos", []):
                if not p.get("enriched"):
                    continue
                strong = sorted({CAT_SYN.get(t, t) for t in (
                    str(x).lower() for x in (p.get("tags", []) + p.get("type", []) +
                    p.get("materials", []) + p.get("category", [])))})
                mid = sorted(set(_cat_terms(p.get("primary", "")) +
                                 ([p.get("setting", "").lower()] if p.get("setting") else [])))
                desc = sorted(set(_cat_terms(p.get("description", ""))))
                catdata.append({"id": p.get("id"), "file": p.get("file"), "primary": p.get("primary"),
                                "strong": strong, "mid": mid, "desc": desc, "thumb": p.get("thumb", ""),
                                "flag": bool(p.get("quality", {}).get("rule_flag") or p.get("people"))})
        except Exception:
            catdata = []
    page = (PAGE.replace("%%N%%", str(len(rows))).replace("%%PLACED%%", str(placed_n)).replace("%%HERO%%", str(hero)).replace("%%PAGENAV%%", pagenav)
                .replace("%%CATALOG%%", json.dumps(catdata)).replace("%%CATSYN%%", json.dumps(CAT_SYN))
                .replace("%%STORAGE_KEY%%", esc(skey)).replace("%%GALLERY%%", json.dumps(gallery_items(rows, man)))
                .replace("%%VERSION%%", SHEET_VERSION)
                .replace("%%STAMP%%", esc("%s \u00b7 from settings %s \u00b7 config schema %s \u00b7 %s" % (SHEET_VERSION, gen_version, schema_version or "\u2014", time.strftime("%Y-%m-%d"))))
                .replace("%%GEN%%", str(int(time.time())))
                .replace("%%WORKSPACE%%", json.dumps(ws)).replace("%%SITE%%", json.dumps(site)).replace("%%SITENAME%%", esc(site or "")).replace("%%REPO%%", json.dumps(repo)).replace("%%BRANCH%%", json.dumps(branch))
                .replace("%%CARDS%%", cards))
    open(out, "w", encoding="utf-8").write(page)
    print(f"wrote {out} ({len(rows)} slots, {hero} hero, {len(gallery_items(rows, man))} gallery items)")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inventory", required=True)
    ap.add_argument("--out", default="contact-sheet.html")
    ap.add_argument("--manifest", default="")
    ap.add_argument("--storage-key", default="")
    ap.add_argument("--site-url", default="", help="live site base URL for the per-slot ↗ link (default: from --config)")
    ap.add_argument("--catalog", default="", help="catalog.json to embed for the Manual ↗ browser")
    ap.add_argument("--gen-version", default="S2.05", help="generator (settings) version stamped on the sheet")
    ap.add_argument("--schema", default="", help="config schema_version to stamp; or read from --config")
    ap.add_argument("--config", default="", help="config.json to read schema_version + site_url from")
    a = ap.parse_args()
    schema = a.schema
    site_url = a.site_url
    site = ""
    workspace = ""
    repo = ""
    branch = ""
    cloud_name = ""
    if a.config:
        try:
            _c = json.load(open(a.config, encoding="utf-8"))
            schema = schema or _c.get("schema_version", "")
            site = _c.get("site", "")
            workspace = _c.get("workspace_dir", "")
            repo = _c.get("repo_path", "")
            branch = _c.get("repo_branch", "")
            cloud_name = _c.get("cloudinary_cloud_name", "")
            if not a.site_url:
                site_url = config_live_url(_c)
            if not a.storage_key and _c.get("storage_key"):
                a.storage_key = _c["storage_key"]
            if not a.catalog:
                a.catalog = config_catalog(_c, os.path.dirname(os.path.abspath(a.out)))
        except Exception:
            pass
    build(a.inventory, a.out, a.manifest, site_url, a.storage_key, a.catalog, a.gen_version, schema, site, workspace, repo, branch, cloud_name)


if __name__ == "__main__":
    main()
