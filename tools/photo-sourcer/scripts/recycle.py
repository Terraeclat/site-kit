#!/usr/bin/env python3
"""Recycle pass (web-photo-sourcer v1.14).

Recycle outcome model + nested keyword groups + hero slide defaulting + automatic
synonym retry (v1.13) + (v1.14) PER-SLIDE recycle via `recycle_groups`.

`recycle_groups` (from the hero's per-slide "↻ recycle slide" toggles): a list of
group/slide indices to re-search. Only those slides are searched; their OLD options
move to `archived_options` and the fresh ones replace them; the other slides keep
their photos untouched. If `recycle_groups` is null/absent, every group is searched
(normal slots, or a hero with no per-slide selection).

Synonym retry: a keyword set that finds nothing is rewritten via the brand SYNONYMS
map and retried before defaulting/failing (`keyword_substitutions`). A hero slide that
still finds nothing falls back to slide-1 keywords (`groups_defaulted`).

Outcome: SUCCESS (any new) -> archive replaced groups, `recycle_status="updated"`.
FAILED (nothing new in the searched groups) -> "failed". Provider default empty/
Pexels-only -> Pexels+Pixabay. Backend: providers.py or nimble_providers.py.

Usage:
  python recycle.py --inventory inv.json --recycle recycle.json --config cfg.json \
      [--mode archive|append] [--per-provider 6] [--min-new 2] [--no-synonyms] \
      [--use-nimble] [--report r.json] [--regen-sheet sheet.html] [--manifest m.json]
"""
import argparse, importlib, json, os, re, sys

PROV_FUNCS = {"pexels": "search_pexels", "pixabay": "search_pixabay", "unsplash": "search_unsplash"}

SYNONYMS = {
    "hospital": ["clinic reception interior", "medical centre interior", "healthcare interior wood"],
    "healthcare": ["clinic reception", "medical centre"],
    "clinic": ["medical reception interior"],
    "factory": ["workshop", "manufacturing floor"],
    "factory floor": ["workshop interior", "manufacturing workshop"],
    "manufacturing oversight": ["carpenter workshop", "woodworking workshop"],
    "sourcing specialist": ["carpenter in workshop", "furniture maker workshop"],
    "inspector": ["inspection", "craftsman measuring"],
    "quality control inspector": ["craftsman measuring wood", "carpenter measuring furniture"],
    "installation": ["furnished interior", "completed interior room"],
    "completed": ["finished", "furnished"],
    "project installation": ["furnished room interior", "completed interior"],
    "pergola": ["patio", "terrace pergola"],
    "parquet": ["wood flooring", "timber floor corridor"],
    "corridor": ["hallway", "interior hallway"],
    "institutional": ["public hall", "community hall wooden"],
    "church": ["chapel interior wooden", "wooden pews"],
    "specialist": ["worker", "craftsman"],
    "package": ["interior", "set"],
    "swatches": ["material samples", "wood samples"],
    "artisan carving": ["carpenter sanding wood", "woodworker carving"],
    "wood grain": ["wood plank texture", "timber texture"],
}


def load_env(path=""):
    p = path or os.environ.get("WPS_ENV_FILE") or os.path.join(os.getcwd(), ".env")
    try:
        with open(p, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    except FileNotFoundError:
        pass


def ident(opt):
    if opt.get("provider") == "catalog" and opt.get("id"):
        return "catalog:" + str(opt["id"])
    sp = opt.get("source_page") or opt.get("direct_url") or ""
    m = re.search(r"(\d{4,})", str(sp))
    return m.group(1) if m else str(sp or opt.get("direct_url") or "").strip()


def synonym_variants(kw, syn):
    low = kw.lower(); out = []
    for term in sorted(syn, key=len, reverse=True):
        if term in low:
            for alt in syn[term]:
                v = re.sub(re.escape(term), alt, low)
                if v != low and v not in out:
                    out.append(v)
    return out[:3]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--inventory", required=True)
    ap.add_argument("--recycle", required=True)
    ap.add_argument("--config", default="")
    ap.add_argument("--mode", choices=["append", "archive"], default="archive")
    ap.add_argument("--per-provider", type=int, default=6)
    ap.add_argument("--min-new", type=int, default=2)
    ap.add_argument("--min-width", type=int, default=0)
    ap.add_argument("--no-synonyms", action="store_true")
    ap.add_argument("--use-nimble", action="store_true")
    ap.add_argument("--out-inventory", default="")
    ap.add_argument("--report", default="recycle_report.json")
    ap.add_argument("--regen-sheet", default="")
    ap.add_argument("--manifest", default="")
    ap.add_argument("--env-file", default="")
    ap.add_argument("--nimble-cache", default="", help="MCP-fed search results (sandbox standard); switches nimble_providers to cache mode")
    ap.add_argument("--misses", default="", help="write un-cached Pexels queries here for the agent to fetch")
    ap.add_argument("--enumerate-queries", default="", help="write the exact Pexels queries this recycle needs (no search, no mutation) and exit")
    a = ap.parse_args()
    load_env(a.env_file)

    use_nimble = a.use_nimble or os.environ.get("USE_NIMBLE", "").lower() in ("1", "true", "yes")
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    mod = importlib.import_module("nimble_providers" if use_nimble else "providers")
    if a.nimble_cache and hasattr(mod, "load_nimble_cache"):
        mod.load_nimble_cache(a.nimble_cache)
    cfg = json.load(open(a.config, encoding="utf-8")) if a.config and os.path.exists(a.config) else {}
    min_width = a.min_width or int(cfg.get("min_width", 0) or 0)
    syn = dict(SYNONYMS); syn.update(cfg.get("synonyms") or {})
    CATALOG = None; CATALOG_MOD = None
    _cpath = cfg.get("catalog")
    if _cpath and os.path.exists(_cpath):
        try:
            import catalog as CATALOG_MOD
            CATALOG = json.load(open(_cpath, encoding="utf-8"))
        except Exception as _e:
            CATALOG = None

    rows = json.load(open(a.inventory, encoding="utf-8"))
    by_id = {r.get("slot_id"): r for r in rows}
    recycle = json.load(open(a.recycle, encoding="utf-8"))

    if a.enumerate_queries:
        from nimble_providers import simplify_query
        qs = []
        for item in recycle:
            types = item.get("change_types")
            is_research = (types is None) or ("recycle" in (types or [])) or ("keywords" in (types or [])) or bool(item.get("reason"))
            if not is_research:
                continue
            slot = by_id.get(item.get("slot_id")) or {}
            kw = (item.get("keywords") or "").strip() or slot.get("new_alt") or item.get("slot_id")
            raw = item.get("keyword_groups")
            if raw:
                base = next((str(x).strip() for x in raw if str(x).strip()), kw)
                groups = [(str(g).strip() or base) for g in raw]
            else:
                groups = [kw]
            rgroups = item.get("recycle_groups")
            idxs = [g for g in rgroups if 0 <= g < len(groups)] if rgroups else range(len(groups))
            for gi in idxs:
                qs.append("pexels.com photo " + simplify_query(groups[gi]))
        qs = sorted(set(qs))
        json.dump(qs, open(a.enumerate_queries, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
        print(json.dumps({"enumerated_queries": len(qs), "out": a.enumerate_queries}, indent=2))
        return

    report = []
    changes_selections = []
    for item in recycle:
        sid = item.get("slot_id")
        slot = by_id.get(sid)
        if not slot:
            report.append({"slot_id": sid, "error": "not found in inventory"})
            continue
        kw = (item.get("keywords") or "").strip() or slot.get("new_alt") or sid
        rc = int(item.get("recycle_count") or 0)
        types = item.get("change_types")
        provs = list(item.get("providers") or [])
        if not provs or provs == ["pexels"]:
            provs = ["pexels", "pixabay"]
        if item.get("selected") is not None:
            slot["selected"] = item.get("selected")
        if item.get("selected") is not None or item.get("manual"):
            changes_selections.append({"slot_id": sid,
                                       "selected": item.get("selected") if item.get("selected") is not None else (slot.get("selected") or []),
                                       "manual": item.get("manual") or [],
                                       "note": item.get("note", ""), "verdict": "OK"})
        research = (types is None) or ("recycle" in (types or [])) or ("keywords" in (types or [])) or bool(item.get("reason"))
        recommend_kw = (rc >= 3) or ("unsplash" in provs)
        slot["recycle_count"] = rc
        if not research:
            report.append({"slot_id": sid, "researched": False, "change_types": types or [],
                           "applied_selection": item.get("selected"), "recycle_count": rc,
                           "recommend_new_keywords": recommend_kw})
            continue

        raw = item.get("keyword_groups")
        gdef = []
        if raw:
            base = next((str(x).strip() for x in raw if str(x).strip()), kw)
            groups = []
            for gi, g in enumerate(raw):
                g = str(g).strip()
                if not g:
                    g = base; gdef.append(gi)
                groups.append(g)
        else:
            groups = [kw]
        slot["keyword_groups"] = groups

        # per-slide selection: only re-search these group indices (else all)
        rgroups = item.get("recycle_groups")
        if rgroups:
            search_idxs = [g for g in rgroups if 0 <= g < len(groups)]
        else:
            search_idxs = list(range(len(groups)))
        selective = bool(rgroups)

        existing = slot.get("options") or []
        seen = {ident(o) for o in existing}
        for o in (slot.get("archived_options") or []):
            seen.add(ident(o))
        prov_report = []; subs = {}

        def search_group(gidx, gkw):
            got = []
            for prov in provs:
                if prov in ("manual", "catalog"):
                    cands = CATALOG_MOD.as_options(CATALOG, gkw, a.per_provider) if (CATALOG and CATALOG_MOD) else []
                else:
                    fn = getattr(mod, PROV_FUNCS.get(prov, ""), None)
                    if not fn:
                        prov_report.append({"group": gidx, "provider": prov, "error": "unsupported"}); continue
                    try:
                        cands = fn(gkw, a.per_provider, min_width) or []
                    except Exception as e:
                        prov_report.append({"group": gidx, "provider": prov, "error": str(e)[:160]}); continue
                new = []
                for c in cands:
                    cid = ident(c)
                    if cid and cid not in seen:
                        seen.add(cid); c["group"] = gidx; new.append(c)
                got.extend(new)
                prov_report.append({"group": gidx, "keyword": gkw, "provider": prov,
                                    "returned": len(cands), "new": len(new), "exhausted": len(new) < a.min_new})
            return got

        added = []
        for gidx in search_idxs:
            gkw = groups[gidx]
            new = search_group(gidx, gkw)
            if not new and not a.no_synonyms:
                for var in synonym_variants(gkw, syn):
                    new = search_group(gidx, var)
                    if new:
                        subs[gidx] = {"from": gkw, "to": var}; break
            if not new and gidx > 0 and gkw != groups[0]:
                if gidx not in gdef:
                    gdef.append(gidx)
                new = search_group(gidx, groups[0])
            added.extend(new)
        slot["groups_defaulted"] = sorted(set(gdef))
        if subs:
            slot["keyword_substitutions"] = subs

        if added:
            if a.mode == "append":
                slot["options"] = existing + added
            else:
                # archive only the (searched) groups being replaced; keep the rest
                replaced = set(search_idxs) if selective else None
                keep = [o for o in existing if replaced is not None and int(o.get("group", 0) or 0) not in replaced]
                to_arch = [o for o in existing if replaced is None or int(o.get("group", 0) or 0) in replaced]
                arch = slot.get("archived_options") or []
                for o in to_arch:
                    o2 = dict(o); o2["archived_keywords"] = slot.get("recycled_keywords") or kw
                    arch.append(o2)
                slot["archived_options"] = arch
                slot["options"] = keep + added
            slot["recycle_status"] = "updated"
        else:
            slot["recycle_status"] = "failed"
        slot.setdefault("notes", "")
        slot["recycled_keywords"] = kw
        report.append({"slot_id": sid, "researched": True, "keywords": kw, "mode": a.mode,
                       "recycle_status": slot["recycle_status"], "keyword_groups": groups,
                       "searched_groups": search_idxs, "groups_defaulted": slot["groups_defaulted"],
                       "keyword_substitutions": subs or None, "providers_used": provs, "recycle_count": rc,
                       "recommend_new_keywords": recommend_kw, "options_now": len(slot.get("options", [])),
                       "added": len(added), "archived": len(slot.get("archived_options", [])),
                       "providers": prov_report,
                       "all_exhausted": all(p.get("exhausted") for p in prov_report if "exhausted" in p) and bool(prov_report)})

    out_inv = a.out_inventory or a.inventory
    json.dump(rows, open(out_inv, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    json.dump(report, open(a.report, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    if a.nimble_cache and hasattr(mod, "dump_misses"):
        mod.dump_misses(a.misses)
    changes_path = ""
    if changes_selections:
        changes_path = os.path.join(os.path.dirname(os.path.abspath(a.report)) or ".", "selections_from_changes.json")
        json.dump(changes_selections, open(changes_path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)

    if a.regen_sheet:
        here = os.path.dirname(os.path.abspath(__file__))
        import subprocess
        cmd = [sys.executable, os.path.join(here, "contact_sheet.py"), "--inventory", out_inv, "--out", a.regen_sheet]
        if a.manifest:
            cmd += ["--manifest", a.manifest]
        if cfg.get("catalog") and os.path.exists(cfg.get("catalog")):
            cmd += ["--catalog", cfg["catalog"]]   # keep the Manual ↗ catalogue popup populated after a recycle
        if cfg.get("site_url"):
            cmd += ["--site-url", cfg["site_url"]]
        if a.storage_key:
            cmd += ["--storage-key", a.storage_key]
        subprocess.run(cmd, check=False)

    print(json.dumps({"slots_in_file": len(report),
                      "researched": sum(1 for r in report if r.get("researched")),
                      "backend": "nimble" if use_nimble else "direct-api",
                      "out_inventory": out_inv, "report": a.report, "selections_from_changes": changes_path or None,
                      "updated": [r["slot_id"] for r in report if r.get("recycle_status") == "updated"],
                      "failed": [r["slot_id"] for r in report if r.get("recycle_status") == "failed"],
                      "synonym_rescued": {r["slot_id"]: r.get("keyword_substitutions") for r in report if r.get("keyword_substitutions")},
                      "recommend_new_keywords": [r["slot_id"] for r in report if r.get("recommend_new_keywords")]}, indent=2))


if __name__ == "__main__":
    main()
