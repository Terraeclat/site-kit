#!/usr/bin/env python3
"""seo_pulse - free, multi-site weekly/monthly SEO data puller.

Usage:
    python seo_pulse.py --site noobdistrict.com --mode weekly
    python seo_pulse.py --site noobdistrict.com --mode monthly
    python seo_pulse.py --site noobdistrict.com --mode weekly --dry-run
    python seo_pulse.py --site noobdistrict.com --mode monthly --only robots,crawl

Every data source is independent: a missing credential or API error prints a
clear SKIP message and the run carries on. Outputs go to
<output_dir>/<site>/<date>_<mode>/ (CSVs + summary.md + weekly_log_row.json).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import sys
import time
import urllib.robotparser
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urljoin, urlparse

import requests
import yaml

UA = "seo-pulse/1.0 (+own-site health check)"
GSC_LAG_DAYS = 3
ALL_SOURCES = ["gsc", "inspect", "bing", "ga4", "psi", "crawl", "robots", "tech"]
AI_BOTS = ["OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Claude-SearchBot",
           "Claude-User", "Googlebot", "Bingbot"]

# Approximate organic CTR by position (blend of public industry studies; rough
# guide only - real CTR varies by query type, SERP features and brand).
CTR_BENCHMARK = {1: 0.28, 2: 0.15, 3: 0.10, 4: 0.07, 5: 0.05, 6: 0.04, 7: 0.03,
                 8: 0.025, 9: 0.02, 10: 0.018}
CTR_BENCHMARK_TAIL = 0.008  # positions 11+ (and below)

WEEKLY_LOG_COLUMNS = ["Date", "Site", "Rotation theme", "Clicks", "Impressions", "CTR",
                      "Avg pos", "Conversions (RFQ)", "Opportunity picked",
                      "Money page improved", "Tech issue fixed", "Internal links added",
                      "Insight shared", "Next week priority", "Time spent"]

DEFAULTS: dict[str, Any] = {
    "min_impressions": 20, "opp_position_min": 4, "opp_position_max": 15,
    "ctr_underperform_ratio": 0.6, "crawl_max_urls": 500, "crawl_delay_seconds": 0.5,
    "top_n": 25, "inspect_max": 20,
    "rotation_themes": ["Query opportunities", "Money-page improvements",
                        "Technical health", "Internal linking"],
}


class SkipSource(Exception):
    """Raised by a source when it cannot run (missing credential etc.)."""


# --------------------------------------------------------------------------- config
def expand(p: str | None) -> str:
    return os.path.expandvars(os.path.expanduser(p)) if p else ""


def load_config(path: str | None) -> dict[str, Any]:
    candidates = [path] if path else ["config.yaml", str(Path.home() / ".seo_pulse" / "config.yaml")]
    for c in candidates:
        if c and Path(c).is_file():
            cfg = yaml.safe_load(Path(c).read_text(encoding="utf-8")) or {}
            cfg["_path"] = c
            return cfg
    sys.exit(f"No config found (tried {candidates}). Copy config.example.yaml to config.yaml.")


def get_site(cfg: dict[str, Any], name: str) -> dict[str, Any]:
    for s in cfg.get("sites", []):
        if s["name"] == name:
            return s
    sys.exit(f"Site '{name}' not in config. Known: {[s['name'] for s in cfg.get('sites', [])]}")


def setting(cfg: dict[str, Any], site: dict[str, Any], key: str) -> Any:
    return site.get(key, cfg.get("defaults", {}).get(key, DEFAULTS[key]))


# --------------------------------------------------------------------------- dates
@dataclass
class Periods:
    cur_start: date
    cur_end: date
    prev_start: date
    prev_end: date
    days: int


def compute_periods(today: date, mode: str) -> Periods:
    days = 7 if mode == "weekly" else 28
    end = today - timedelta(days=GSC_LAG_DAYS)
    cur_start = end - timedelta(days=days - 1)
    prev_end = cur_start - timedelta(days=1)
    return Periods(cur_start, end, prev_end - timedelta(days=days - 1), prev_end, days)


# --------------------------------------------------------------------------- pure logic
def expected_ctr(position: float) -> float:
    return CTR_BENCHMARK.get(max(1, round(position)), CTR_BENCHMARK_TAIL)


def pct_change(cur: float, prev: float) -> float | None:
    return None if not prev else (cur - prev) / prev


def is_branded(query: str, brand_terms: list[str]) -> bool:
    q = query.lower()
    return any(t.lower() in q for t in brand_terms if t)


def totals_from_rows(rows: list[dict[str, Any]]) -> dict[str, float]:
    clicks = sum(r["clicks"] for r in rows)
    imps = sum(r["impressions"] for r in rows)
    pos = (sum(r["position"] * r["impressions"] for r in rows) / imps) if imps else 0.0
    return {"clicks": clicks, "impressions": imps, "ctr": clicks / imps if imps else 0.0,
            "position": pos}


def split_branded(rows: list[dict[str, Any]], brand_terms: list[str]) -> dict[str, dict[str, float]]:
    b = [r for r in rows if is_branded(r["key"], brand_terms)]
    n = [r for r in rows if not is_branded(r["key"], brand_terms)]
    return {"branded": totals_from_rows(b), "non_branded": totals_from_rows(n)}


def find_query_opportunities(rows: list[dict[str, Any]], page_map: dict[str, str],
                             brand_terms: list[str], min_imps: int,
                             pos_min: float, pos_max: float) -> list[dict[str, Any]]:
    """Queries ranking pos_min..pos_max with enough impressions. Non-branded only."""
    out = []
    for r in rows:
        if not (pos_min <= r["position"] <= pos_max) or r["impressions"] < min_imps:
            continue
        if is_branded(r["key"], brand_terms):
            continue
        exp = expected_ctr(r["position"])
        # Extra clicks if the query reached ~position 3 (benchmark CTR 10%).
        potential = max(0.0, r["impressions"] * CTR_BENCHMARK[3] - r["clicks"])
        if r["position"] <= 10 and r["ctr"] < 0.7 * exp:
            action = "title/meta test"
        elif r["position"] <= 10:
            action = "content expand"
        else:
            action = "internal link"
        out.append({"type": "query", "item": r["key"], "page": page_map.get(r["key"], ""),
                    "impressions": r["impressions"], "clicks": r["clicks"],
                    "ctr": r["ctr"], "position": r["position"], "expected_ctr": exp,
                    "potential_clicks": round(potential, 1), "action": action})
    return sorted(out, key=lambda o: o["potential_clicks"], reverse=True)


def find_page_opportunities(rows: list[dict[str, Any]], min_imps: int,
                            ratio: float) -> list[dict[str, Any]]:
    out = []
    for r in rows:
        if r["impressions"] < min_imps or r["position"] > 20:
            continue
        exp = expected_ctr(r["position"])
        if r["ctr"] < ratio * exp:
            potential = max(0.0, r["impressions"] * exp - r["clicks"])
            out.append({"type": "page", "item": r["key"], "page": r["key"],
                        "impressions": r["impressions"], "clicks": r["clicks"],
                        "ctr": r["ctr"], "position": r["position"], "expected_ctr": exp,
                        "potential_clicks": round(potential, 1), "action": "title/meta test"})
    return sorted(out, key=lambda o: o["potential_clicks"], reverse=True)


def crawl_opportunities(pages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Turn crawl findings into technical-fix items."""
    out: list[dict[str, Any]] = []
    for p in pages:
        issues = p.get("issues", [])
        severe = [i for i in issues if i.startswith(("status_", "noindex", "no_canonical",
                                                      "jsonld_error", "h1_missing", "fetch_error"))]
        for i in severe:
            out.append({"type": "tech", "item": i, "page": p["url"], "impressions": 0,
                        "clicks": 0, "ctr": 0, "position": 0, "expected_ctr": 0,
                        "potential_clicks": 0, "action": "technical fix"})
    return out


def rank_opportunities(q: list[dict[str, Any]], p: list[dict[str, Any]],
                       tech: list[dict[str, Any]], limit: int = 10) -> list[dict[str, Any]]:
    items = q[:6] + p[:4]
    items.sort(key=lambda o: o["potential_clicks"], reverse=True)
    return (items + tech[:3])[:limit]


# --------------------------------------------------------------------------- GSC
def gsc_service(creds_path: str) -> Any:
    if not creds_path or not Path(creds_path).is_file():
        raise SkipSource(f"GSC: service-account JSON not found at '{creds_path}' (see SETUP.md step 3)")
    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build
    except ImportError as e:
        raise SkipSource(f"GSC: Google libs missing ({e}); run pip install -r requirements.txt")
    creds = service_account.Credentials.from_service_account_file(
        creds_path, scopes=["https://www.googleapis.com/auth/webmasters.readonly",
                            "https://www.googleapis.com/auth/analytics.readonly"])
    return build("searchconsole", "v1", credentials=creds, cache_discovery=False)


def gsc_query(svc: Any, prop: str, start: date, end: date, dimensions: list[str] | None,
              max_rows: int = 5000) -> list[dict[str, Any]]:
    """Paginated searchanalytics.query. Rows normalised: key, clicks, impressions, ctr, position."""
    rows: list[dict[str, Any]] = []
    start_row = 0
    while len(rows) < max_rows:
        body: dict[str, Any] = {"startDate": start.isoformat(), "endDate": end.isoformat(),
                                "rowLimit": min(25000, max_rows - len(rows)),
                                "startRow": start_row, "dataState": "final"}
        if dimensions:
            body["dimensions"] = dimensions
        resp = svc.searchanalytics().query(siteUrl=prop, body=body).execute()
        batch = resp.get("rows", [])
        for r in batch:
            keys = r.get("keys", [])
            rows.append({"key": keys[0] if keys else "", "keys": keys, "clicks": r["clicks"],
                         "impressions": r["impressions"], "ctr": r["ctr"], "position": r["position"]})
        if len(batch) < body["rowLimit"]:
            break
        start_row += len(batch)
    return rows


def pull_gsc(svc: Any, site: dict[str, Any], cfg: dict[str, Any], per: Periods) -> dict[str, Any]:
    prop = site["gsc_property"]
    cur = gsc_query(svc, prop, per.cur_start, per.cur_end, None)
    prev = gsc_query(svc, prop, per.prev_start, per.prev_end, None)
    tot_cur = totals_from_rows([{**r} for r in cur]) if cur else totals_from_rows([])
    tot_prev = totals_from_rows(prev) if prev else totals_from_rows([])
    q_cur = gsc_query(svc, prop, per.cur_start, per.cur_end, ["query"])
    q_prev = gsc_query(svc, prop, per.prev_start, per.prev_end, ["query"])
    p_cur = gsc_query(svc, prop, per.cur_start, per.cur_end, ["page"])
    p_prev = gsc_query(svc, prop, per.prev_start, per.prev_end, ["page"])
    qp = gsc_query(svc, prop, per.cur_start, per.cur_end, ["query", "page"], max_rows=10000)
    return {"totals_cur": tot_cur, "totals_prev": tot_prev, "queries_cur": q_cur,
            "queries_prev": q_prev, "pages_cur": p_cur, "pages_prev": p_prev, "query_pages": qp}


def best_page_per_query(qp: list[dict[str, Any]]) -> dict[str, str]:
    best: dict[str, tuple[float, str]] = {}
    for r in qp:
        q, pg = r["keys"][0], r["keys"][1]
        if q not in best or r["impressions"] > best[q][0]:
            best[q] = (r["impressions"], pg)
    return {q: v[1] for q, v in best.items()}


def pull_inspection(svc: Any, site: dict[str, Any], cfg: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    pages = site.get("key_pages", [])[: int(setting(cfg, site, "inspect_max"))]
    for url in pages:
        try:
            resp = svc.urlInspection().index().inspect(
                body={"inspectionUrl": url, "siteUrl": site["gsc_property"]}).execute()
            idx = resp.get("inspectionResult", {}).get("indexStatusResult", {})
            out.append({"url": url, "verdict": idx.get("verdict"), "coverage_state": idx.get("coverageState"),
                        "last_crawl": idx.get("lastCrawlTime"), "google_canonical": idx.get("googleCanonical"),
                        "user_canonical": idx.get("userCanonical"), "robots_txt_state": idx.get("robotsTxtState")})
        except Exception as e:  # noqa: BLE001 - per-URL tolerance
            out.append({"url": url, "verdict": "ERROR", "coverage_state": str(e)[:150]})
        time.sleep(0.5)
    return out


# --------------------------------------------------------------------------- GA4
def pull_ga4(site: dict[str, Any], creds_path: str, per: Periods) -> dict[str, Any]:
    pid = str(site.get("ga4_property_id") or "").strip()
    if not pid:
        raise SkipSource("GA4: no ga4_property_id in config (optional; conversions stay null)")
    if not creds_path or not Path(creds_path).is_file():
        raise SkipSource("GA4: service-account JSON not found")
    try:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build
    except ImportError as e:
        raise SkipSource(f"GA4: Google libs missing ({e})")
    creds = service_account.Credentials.from_service_account_file(
        creds_path, scopes=["https://www.googleapis.com/auth/analytics.readonly"])
    svc = build("analyticsdata", "v1beta", credentials=creds, cache_discovery=False)
    ev = site.get("ga4_lead_event", "generate_lead")
    return ga4_lead_counts(svc, pid, ev, per)


def ga4_lead_counts(svc: Any, pid: str, event: str, per: Periods) -> dict[str, Any]:
    def run(s: date, e: date) -> int:
        body = {"dateRanges": [{"startDate": s.isoformat(), "endDate": e.isoformat()}],
                "metrics": [{"name": "eventCount"}],
                "dimensionFilter": {"filter": {"fieldName": "eventName",
                                               "stringFilter": {"matchType": "EXACT", "value": event}}}}
        resp = svc.properties().runReport(property=f"properties/{pid}", body=body).execute()
        rows = resp.get("rows", [])
        return int(rows[0]["metricValues"][0]["value"]) if rows else 0
    return {"event": event, "cur": run(per.cur_start, per.cur_end),
            "prev": run(per.prev_start, per.prev_end)}


# --------------------------------------------------------------------------- Bing
BING_BASE = "https://ssl.bing.com/webmaster/api.svc/json/"


def _bing_date(s: str) -> date | None:
    m = re.search(r"/Date\((-?\d+)", s or "")
    return datetime.fromtimestamp(int(m.group(1)) / 1000, timezone.utc).date() if m else None


def bing_call(method: str, key: str, site_url: str) -> list[dict[str, Any]]:
    r = requests.get(BING_BASE + method, params={"apikey": key, "siteUrl": site_url}, timeout=30,
                     headers={"User-Agent": UA})
    r.raise_for_status()
    return r.json().get("d", []) or []


def pull_bing(site: dict[str, Any], key: str, per: Periods, fetch: Callable[..., Any] = bing_call) -> dict[str, Any]:
    if not key:
        raise SkipSource("Bing: API key env var is empty/not set (see SETUP.md step 5)")
    url = site.get("bing_site_url")
    if not url:
        raise SkipSource("Bing: no bing_site_url in config")
    out: dict[str, Any] = {"queries": [], "pages": [], "traffic": [], "crawl": []}
    errors = []
    for name, method in [("queries", "GetQueryStats"), ("pages", "GetPageStats"),
                         ("traffic", "GetRankAndTrafficStats"), ("crawl", "GetCrawlStats")]:
        try:
            out[name] = fetch(method, key, url)
        except Exception as e:  # noqa: BLE001
            errors.append(f"{method}: {str(e)[:100]}")
    if errors and not any(out.values()):
        raise SkipSource("Bing: all calls failed - " + "; ".join(errors))
    out["errors"] = errors
    return summarise_bing(out, per)


def summarise_bing(raw: dict[str, Any], per: Periods) -> dict[str, Any]:
    """Bing Query/Page stats are weekly buckets; keep rows dated inside the current window
    (+ up to 6 days before it so the weekly bucket that overlaps is included)."""
    lo = per.cur_start - timedelta(days=6)

    def agg(rows: list[dict[str, Any]], keyname: str) -> list[dict[str, Any]]:
        d: dict[str, dict[str, float]] = defaultdict(lambda: {"clicks": 0, "impressions": 0})
        for r in rows:
            dt = _bing_date(r.get("Date", ""))
            if dt and not (lo <= dt <= per.cur_end):
                continue
            d[r.get(keyname, "")]["clicks"] += r.get("Clicks", 0)
            d[r.get(keyname, "")]["impressions"] += r.get("Impressions", 0)
        return sorted(({"key": k, **v} for k, v in d.items()),
                      key=lambda x: (x["clicks"], x["impressions"]), reverse=True)

    q = agg(raw.get("queries", []), "Query")
    p = agg(raw.get("pages", []), "Query")  # GetPageStats also keys on "Query" = page URL
    traffic = [r for r in raw.get("traffic", [])
               if (dt := _bing_date(r.get("Date", ""))) and per.cur_start <= dt <= per.cur_end]
    clicks = sum(r.get("Clicks", 0) for r in traffic) or sum(r["clicks"] for r in q)
    imps = sum(r.get("Impressions", 0) for r in traffic) or sum(r["impressions"] for r in q)
    return {"clicks": clicks, "impressions": imps, "queries": q, "pages": p,
            "crawl": raw.get("crawl", []), "errors": raw.get("errors", [])}


# --------------------------------------------------------------------------- PageSpeed
PSI_URL = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed"


def parse_psi(js: dict[str, Any], url: str, strategy: str) -> dict[str, Any]:
    lh = js.get("lighthouseResult", {})
    score = lh.get("categories", {}).get("performance", {}).get("score")
    aud = lh.get("audits", {})
    field_m = js.get("loadingExperience", {}).get("metrics", {})

    def fld(k: str) -> Any:
        return field_m.get(k, {}).get("percentile")
    cls_f = fld("CUMULATIVE_LAYOUT_SHIFT_SCORE")

    def lcp_element() -> str:
        """Selector of the LCP element, from the lcp-discovery / lcp-breakdown insight audits."""
        for aid in ("lcp-discovery-insight", "lcp-breakdown-insight", "largest-contentful-paint-element"):
            try:
                for it in aud.get(aid, {}).get("details", {}).get("items", []) or []:
                    for sub in (it.get("items") if isinstance(it.get("items"), list) else [it]):
                        node = sub.get("node") if isinstance(sub.get("node"), dict) else sub
                        sel = node.get("selector") or node.get("nodeLabel") or node.get("snippet")
                        if sel and isinstance(sel, str) and "table" != node.get("type"):
                            return re.sub(r"\s+", " ", sel)[:120]
            except Exception:  # noqa: BLE001
                continue
        return ""

    def cls_elements() -> str:
        """Causes of layout shift (e.g. 'Web font'), from cls-culprits-insight."""
        try:
            causes: list[str] = []
            for it in aud.get("cls-culprits-insight", {}).get("details", {}).get("items", []) or []:
                for row in it.get("items", []) or []:
                    for c in (row.get("subItems") or {}).get("items", []) or []:
                        if c.get("cause"):
                            causes.append(str(c["cause"]))
            return " | ".join(sorted(set(causes)))[:120]
        except Exception:  # noqa: BLE001
            return ""

    def top_savings(n: int = 3) -> str:
        """Render-blocking requests and biggest savings, as 'url-or-audit:ms'."""
        out: list[tuple[float, str]] = []
        try:
            for r in aud.get("render-blocking-insight", {}).get("details", {}).get("items", []) or []:
                if r.get("wastedMs", 0) >= 100:
                    out.append((r["wastedMs"], str(r.get("url", "")).split("?")[0][-50:]))
        except Exception:  # noqa: BLE001
            pass
        for aid, x in aud.items():
            d = x.get("details") or {}
            ms = d.get("overallSavingsMs") or 0
            if isinstance(d, dict) and d.get("type") in ("opportunity", "insight") and ms >= 100:
                out.append((ms, aid))
        return "; ".join(f"{k}:{round(ms)}ms" for ms, k in sorted(out, reverse=True)[:n])
    return {"url": url, "strategy": strategy,
            "performance": round(score * 100) if score is not None else None,
            "lab_lcp_ms": round(aud.get("largest-contentful-paint", {}).get("numericValue", 0)) or None,
            "lab_cls": round(aud.get("cumulative-layout-shift", {}).get("numericValue", 0), 3),
            "lab_tbt_ms": round(aud.get("total-blocking-time", {}).get("numericValue", 0)) or None,
            "field_lcp_ms": fld("LARGEST_CONTENTFUL_PAINT_MS"),
            "field_inp_ms": fld("INTERACTION_TO_NEXT_PAINT"),
            "field_cls": (cls_f / 100 if cls_f is not None else None),
            "field_data": bool(field_m),
            "lcp_element": lcp_element(),
            "cls_elements": cls_elements(),
            "top_savings": top_savings()}


def pull_psi(pages: list[str], key: str | None) -> list[dict[str, Any]]:
    if not pages:
        raise SkipSource("PageSpeed: no key_pages configured")
    out = []
    for url in pages:
        for strategy in ("mobile", "desktop"):
            params = {"url": url, "strategy": strategy, "category": "performance"}
            if key:
                params["key"] = key
            try:
                r = requests.get(PSI_URL, params=params, timeout=90, headers={"User-Agent": UA})
                if r.status_code == 429:
                    raise SkipSource("PageSpeed: rate limited (429) - add a free API key (SETUP.md step 6)")
                r.raise_for_status()
                js = r.json()
                rec = parse_psi(js, url, strategy)
                rec["_raw"] = js  # kept for psi_raw.json so audit ids can be checked against a real response
                out.append(rec)
            except SkipSource:
                if not out:
                    raise
                break
            except Exception as e:  # noqa: BLE001
                out.append({"url": url, "strategy": strategy, "error": str(e)[:150]})
            time.sleep(1)
    return out


# --------------------------------------------------------------------------- sitemap + crawl
def _strip_ns(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_sitemap_xml(text: str) -> tuple[list[str], list[tuple[str, str]]]:
    """Return (child_sitemaps, [(url, lastmod)])."""
    root = ET.fromstring(text.encode("utf-8") if isinstance(text, str) else text)
    kind = _strip_ns(root.tag)
    children, urls = [], []
    for el in root:
        loc = lastmod = ""
        for c in el:
            t = _strip_ns(c.tag)
            if t == "loc":
                loc = (c.text or "").strip()
            elif t == "lastmod":
                lastmod = (c.text or "").strip()
        if loc:
            (children if kind == "sitemapindex" else urls).append(loc if kind == "sitemapindex" else (loc, lastmod))
    return children, urls  # type: ignore[return-value]


def fetch_sitemap_urls(sitemap: str, limit: int, session: requests.Session) -> list[tuple[str, str]]:
    seen, queue, urls = set(), [sitemap], []
    while queue and len(urls) < limit:
        sm = queue.pop(0)
        if sm in seen:
            continue
        seen.add(sm)
        r = session.get(sm, timeout=30)
        r.raise_for_status()
        children, found = parse_sitemap_xml(r.text)
        queue.extend(children)
        urls.extend(found)
    return urls[:limit]


def analyse_html(url: str, status: int, html: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    from bs4 import BeautifulSoup
    soup = BeautifulSoup(html, "lxml")
    title = (soup.title.string or "").strip() if soup.title and soup.title.string else ""
    md = soup.find("meta", attrs={"name": re.compile("^description$", re.I)})
    meta = (md.get("content") or "").strip() if md else ""
    robots_meta = " ".join((m.get("content") or "") for m in soup.find_all("meta", attrs={"name": re.compile("^(robots|googlebot)$", re.I)})).lower()
    x_robots = ((headers or {}).get("X-Robots-Tag") or "").lower()
    canon = soup.find("link", rel=lambda v: v and "canonical" in (v if isinstance(v, list) else [v]))
    imgs = soup.find_all("img")
    # alt="" is the correct markup for a decorative image, so only a missing alt attribute is an issue.
    missing_alt = [i.get("src", "")[:80] for i in imgs if i.get("alt") is None]
    jsonld_err = 0
    jsonld_n = 0
    for s in soup.find_all("script", type="application/ld+json"):
        jsonld_n += 1
        try:
            json.loads(s.string or s.get_text() or "")
        except Exception:  # noqa: BLE001
            jsonld_err += 1
    h1s = len(soup.find_all("h1"))
    noindex = "noindex" in robots_meta or "noindex" in x_robots
    rec = {"url": url, "status": status, "title": title, "title_len": len(title),
           "meta_desc": meta, "meta_len": len(meta), "h1_count": h1s,
           "canonical": (canon.get("href") if canon else "") or "",
           "img_count": len(imgs), "img_missing_alt": len(missing_alt),
           "jsonld_blocks": jsonld_n, "jsonld_errors": jsonld_err, "noindex": noindex}
    issues: list[str] = []
    if status >= 400 or status == 0:
        issues.append(f"status_{status}")
    if not title:
        issues.append("title_missing")
    elif len(title) > 60:
        issues.append("title_long")
    elif len(title) < 25:
        issues.append("title_short")
    if not meta:
        issues.append("meta_missing")
    elif len(meta) > 160:
        issues.append("meta_long")
    elif len(meta) < 70:
        issues.append("meta_short")
    if h1s == 0:
        issues.append("h1_missing")
    elif h1s > 1:
        issues.append("h1_multiple")
    if not rec["canonical"]:
        issues.append("no_canonical")
    if missing_alt:
        issues.append("img_alt_missing")
    if jsonld_err:
        issues.append("jsonld_error")
    if noindex:
        issues.append("noindex")
    rec["issues"] = issues
    return rec


def mark_duplicates(pages: list[dict[str, Any]]) -> None:
    for field_name, label in (("title", "title_duplicate"), ("meta_desc", "meta_duplicate")):
        c = Counter(p[field_name] for p in pages if p.get(field_name))
        for p in pages:
            if p.get(field_name) and c[p[field_name]] > 1:
                p.setdefault("issues", []).append(label)


def pull_crawl(site: dict[str, Any], cfg: dict[str, Any], mode: str, today: date) -> list[dict[str, Any]]:
    sm = site.get("sitemap")
    if not sm:
        raise SkipSource("Crawl: no sitemap in config")
    s = requests.Session()
    s.headers["User-Agent"] = UA
    limit = int(setting(cfg, site, "crawl_max_urls"))
    delay = float(setting(cfg, site, "crawl_delay_seconds"))
    entries = fetch_sitemap_urls(sm, limit, s)
    if not entries:
        raise SkipSource(f"Crawl: sitemap {sm} contained no URLs")
    if mode == "weekly":
        keep = set(site.get("key_pages", []))
        cutoff = (today - timedelta(days=8)).isoformat()
        if not any(lm for _, lm in entries):
            # Sitemap has no <lastmod> (e.g. Astro's default) - "changed this week" can't be
            # detected, so crawl everything rather than silently checking only key_pages.
            urls = [u for u, _ in entries]
        else:
            urls = [u for u, lm in entries if u in keep or (lm and lm[:10] >= cutoff)]
            urls = urls or list(keep)
    else:
        urls = [u for u, _ in entries]
    pages = []
    for u in urls:
        try:
            r = s.get(u, timeout=30, allow_redirects=True)
            ctype = r.headers.get("Content-Type", "")
            rec = analyse_html(u, r.status_code, r.text if "html" in ctype else "", r.headers)
            if r.history:
                rec["redirected_to"] = r.url
        except Exception as e:  # noqa: BLE001
            rec = {"url": u, "status": 0, "issues": ["fetch_error"], "error": str(e)[:120]}
        pages.append(rec)
        time.sleep(delay)
    mark_duplicates(pages)
    return pages


# --------------------------------------------------------------------------- robots / AI bots
def check_bots(robots_text: str, base: str, bots: list[str] = AI_BOTS) -> list[dict[str, Any]]:
    rp = urllib.robotparser.RobotFileParser()
    rp.parse(robots_text.splitlines())
    root = base.rstrip("/") + "/"
    return [{"bot": b, "allowed_root": rp.can_fetch(b, root),
             "allowed_sample_page": rp.can_fetch(b, root + "blog/")} for b in bots]


def pull_robots(site: dict[str, Any]) -> dict[str, Any]:
    sm = site.get("sitemap") or site.get("bing_site_url") or f"https://{site['name']}/"
    p = urlparse(sm)
    base = f"{p.scheme}://{p.netloc}"
    r = requests.get(base + "/robots.txt", timeout=30, headers={"User-Agent": UA})
    if r.status_code >= 400:
        # No robots.txt => everything allowed per the standard.
        return {"url": base + "/robots.txt", "status": r.status_code, "bots": check_bots("", base), "text": ""}
    return {"url": base + "/robots.txt", "status": r.status_code, "bots": check_bots(r.text, base), "text": r.text}


# --------------------------------------------------------------------------- tech checks (T45)
# Cheap, token-free recurring checks: robots.txt, sitemap, http->https and www->apex redirects,
# a soft-404 probe, a sample of sitemap URLs, and what AI/search bot user-agents actually receive.
# Each check is pass / warn / fail; the summary prints one pass/fail line so Claude never has to
# re-run these by hand.
BOT_UAS = {
    "OAI-SearchBot": "Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)",
    "ChatGPT-User": "Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)",
    "PerplexityBot": "Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
    "Claude-SearchBot": "Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)",
    "Googlebot": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Bingbot": "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
}
# Googlebot/Bingbot are verified by IP at the CDN, so a spoofed UA may be challenged; that is only a warning.
SOFT_BOTS = {"Googlebot", "Bingbot"}


def _http(method: str, url: str, ua: str = UA, allow_redirects: bool = False, timeout: int = 20) -> Any:
    return requests.request(method, url, headers={"User-Agent": ua}, allow_redirects=allow_redirects, timeout=timeout)


def _chk(name: str, status: str, detail: str) -> dict[str, str]:
    return {"check": name, "status": status, "detail": detail}


def run_tech_checks(site: dict[str, Any], cfg: dict[str, Any] | None = None,
                    fetch: Callable[..., Any] = _http) -> dict[str, Any]:
    """Run the recurring technical checks. `fetch(method, url, ua=..., allow_redirects=...)` is injectable for tests."""
    sm = site.get("sitemap") or site.get("bing_site_url") or f"https://{site['name']}/"
    p = urlparse(sm)
    base = f"https://{p.netloc}"
    host = p.netloc
    apex = host[4:] if host.startswith("www.") else host
    checks: list[dict[str, str]] = []

    def safe(name: str, fn: Callable[[], None]) -> None:
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            checks.append(_chk(name, "fail", f"error: {str(e)[:100]}"))

    # robots.txt
    robots_text = ""

    def c_robots() -> None:
        nonlocal robots_text
        r = fetch("GET", base + "/robots.txt")
        if r.status_code != 200:
            checks.append(_chk("robots.txt", "fail", f"HTTP {r.status_code}"))
            return
        robots_text = r.text
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(robots_text.splitlines())
        if not rp.can_fetch("*", base + "/"):
            checks.append(_chk("robots.txt", "fail", "root is disallowed for all bots"))
        elif "sitemap:" not in robots_text.lower():
            checks.append(_chk("robots.txt", "warn", "no Sitemap: line"))
        else:
            checks.append(_chk("robots.txt", "pass", "200, root allowed, Sitemap: line present"))
    safe("robots.txt", c_robots)

    # sitemap
    urls: list[tuple[str, str]] = []

    def c_sitemap() -> None:
        queue, seen = [sm], set()
        while queue and len(urls) < 500:
            u = queue.pop(0)
            if u in seen:
                continue
            seen.add(u)
            r = fetch("GET", u, allow_redirects=True)
            if r.status_code != 200:
                checks.append(_chk("sitemap", "fail", f"{u} HTTP {r.status_code}"))
                return
            kids, found = parse_sitemap_xml(r.text)
            queue.extend(kids)
            urls.extend(found)
        if not urls:
            checks.append(_chk("sitemap", "fail", "no URLs listed"))
            return
        offhost = [u for u, _ in urls if urlparse(u).netloc != host or not u.startswith("https://")]
        if offhost:
            checks.append(_chk("sitemap", "fail", f"{len(offhost)} URL(s) not https on {host}, e.g. {offhost[0]}"))
        elif not any(lm for _, lm in urls):
            checks.append(_chk("sitemap", "warn", f"{len(urls)} URLs, no <lastmod> (T38)"))
        else:
            checks.append(_chk("sitemap", "pass", f"{len(urls)} URLs, all https on {host}, lastmod present"))
    safe("sitemap", c_sitemap)

    # sample of sitemap URLs return 200 (first, middle, last, up to 6)
    def c_urls() -> None:
        if not urls:
            checks.append(_chk("sitemap URLs 200", "warn", "skipped: no sitemap URLs"))
            return
        n = len(urls)
        idx = sorted({0, n // 4, n // 2, (3 * n) // 4, n - 1})
        bad = []
        for i in idx:
            r = fetch("GET", urls[i][0], allow_redirects=False)
            if r.status_code != 200:
                bad.append(f"{urls[i][0]} -> {r.status_code}")
        checks.append(_chk("sitemap URLs 200", "fail" if bad else "pass",
                           "; ".join(bad) if bad else f"{len(idx)} sampled URLs all 200 (no redirect)"))
    safe("sitemap URLs 200", c_urls)

    # http -> https
    def c_https() -> None:
        r = fetch("GET", f"http://{host}/")
        loc = r.headers.get("Location", "")
        ok = r.status_code in (301, 308) and loc.startswith(f"https://{host}")
        checks.append(_chk("http->https", "pass" if ok else "fail", f"HTTP {r.status_code} -> {loc or 'no Location'}"))
    safe("http->https", c_https)

    # www -> apex (canonical host is the apex)
    def c_www() -> None:
        r = fetch("GET", f"https://www.{apex}/")
        loc = r.headers.get("Location", "")
        ok = r.status_code in (301, 308) and urlparse(loc).netloc == apex
        checks.append(_chk("www->apex", "pass" if ok else "warn", f"HTTP {r.status_code} -> {loc or 'no Location'}"))
    safe("www->apex", c_www)

    # soft-404 probe
    def c_404() -> None:
        r = fetch("GET", f"{base}/seo-pulse-404-probe-{int(time.time())}", allow_redirects=False)
        checks.append(_chk("404 handling", "pass" if r.status_code == 404 else "fail",
                           f"unknown URL returns HTTP {r.status_code} (want 404)"))
    safe("404 handling", c_404)

    # what bots really receive (home page)
    def c_bots() -> None:
        bad_hard, bad_soft = [], []
        for name, ua in BOT_UAS.items():
            r = fetch("GET", base + "/", ua=ua, allow_redirects=True)
            if r.status_code != 200:
                (bad_soft if name in SOFT_BOTS else bad_hard).append(f"{name} {r.status_code}")
        if bad_hard:
            checks.append(_chk("AI-bot UA", "fail", "blocked: " + ", ".join(bad_hard + bad_soft)))
        elif bad_soft:
            checks.append(_chk("AI-bot UA", "warn", "CDN challenge on spoofed UA: " + ", ".join(bad_soft)))
        else:
            checks.append(_chk("AI-bot UA", "pass", f"all {len(BOT_UAS)} bot user-agents get HTTP 200"))
    safe("AI-bot UA", c_bots)

    # robots.txt rules for the same bots (static)
    if robots_text:
        blocked = [b["bot"] for b in check_bots(robots_text, base) if not b["allowed_root"]]
        # training bots are blocked by design (Cloudflare managed rules); only search/user bots matter here
        important = [b for b in blocked if b in ("OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Claude-SearchBot", "Googlebot", "Bingbot")]
        checks.append(_chk("robots AI rules", "fail" if important else "pass",
                           ("disallowed: " + ", ".join(important)) if important else "search/user bots allowed in robots.txt"))

    counts = Counter(c["status"] for c in checks)
    return {"site": site["name"], "checks": checks, "pass": counts["pass"], "warn": counts["warn"],
            "fail": counts["fail"], "total": len(checks)}


def tech_summary_line(t: dict[str, Any]) -> str:
    bad = [f"{c['check']}: {c['detail']}" for c in t["checks"] if c["status"] != "pass"]
    head = f"- **Tech checks:** {t['pass']}/{t['total']} pass, {t['warn']} warn, {t['fail']} fail"
    return head + ("; " + " | ".join(bad) + "." if bad else ".")


# --------------------------------------------------------------------------- fixtures (dry-run)
def _row(key: str, c: float, i: float, pos: float, keys: list[str] | None = None) -> dict[str, Any]:
    return {"key": key, "keys": keys or [key], "clicks": c, "impressions": i,
            "ctr": c / i if i else 0, "position": pos}


def sample_fixtures(site: dict[str, Any]) -> dict[str, Any]:
    base = (site.get("key_pages") or [f"https://{site['name']}/"])[0].rstrip("/")
    q_cur = [_row("noob district", 40, 120, 1.2), _row("modern sofa wholesale", 3, 400, 7.8),
             _row("rattan furniture supplier indonesia", 1, 250, 11.4), _row("teak dining table bulk", 6, 90, 5.1),
             _row("furniture sourcing bali", 0, 35, 14.0), _row("random low query", 0, 4, 9.0)]
    q_prev = [_row("noob district", 35, 110, 1.3), _row("modern sofa wholesale", 4, 350, 7.5),
              _row("rattan furniture supplier indonesia", 0, 200, 12.9), _row("teak dining table bulk", 5, 80, 5.5)]
    p_cur = [_row(base + "/", 45, 500, 3.4), _row(base + "/products/sofas", 3, 520, 6.2),
             _row(base + "/blog/sourcing-guide", 2, 90, 12.0)]
    p_prev = [_row(base + "/", 40, 450, 3.6), _row(base + "/products/sofas", 4, 480, 6.0)]
    qp = [_row("modern sofa wholesale", 3, 400, 7.8, ["modern sofa wholesale", base + "/products/sofas"]),
          _row("rattan furniture supplier indonesia", 1, 250, 11.4, ["rattan furniture supplier indonesia", base + "/blog/sourcing-guide"])]
    pages = [analyse_html(base + "/", 200, "<html><head><title>Noob District | Furniture</title></head><body><h1>Hi</h1><img src='a.jpg'></body></html>")]
    mark_duplicates(pages)
    return {
        "gsc": {"totals_cur": totals_from_rows(p_cur), "totals_prev": totals_from_rows(p_prev),
                "queries_cur": q_cur, "queries_prev": q_prev, "pages_cur": p_cur, "pages_prev": p_prev,
                "query_pages": qp},
        "inspect": [{"url": base + "/", "verdict": "PASS", "coverage_state": "Submitted and indexed",
                     "last_crawl": "2026-10-30T02:11:00Z"}],
        "bing": {"clicks": 6, "impressions": 140, "queries": [{"key": "noob district", "clicks": 4, "impressions": 30}],
                 "pages": [], "crawl": [], "errors": []},
        "ga4": {"event": "generate_lead", "cur": 2, "prev": 1},
        "psi": [{"url": base + "/", "strategy": "mobile", "performance": 78, "lab_lcp_ms": 2900,
                 "lab_cls": 0.01, "field_lcp_ms": 2600, "field_inp_ms": 180, "field_cls": 0.02, "field_data": True}],
        "crawl": pages,
        "tech": {"site": site["name"], "pass": 7, "warn": 1, "fail": 0, "total": 8, "checks": [
            _chk("sitemap", "warn", "3 URLs, no <lastmod> (T38)"), _chk("robots.txt", "pass", "200, root allowed, Sitemap: line present")]},
        "robots": {"url": base + "/robots.txt", "status": 200, "text": "User-agent: *\nAllow: /\n",
                   "bots": check_bots("User-agent: *\nAllow: /\nUser-agent: PerplexityBot\nDisallow: /\n", base)},
    }


# --------------------------------------------------------------------------- reporting
def fmt_delta(cur: float, prev: float, pct: bool = True) -> str:
    if prev == 0:
        return "new" if cur else "flat"
    ch = pct_change(cur, prev) or 0
    return f"{ch:+.0%}"


def build_summary(site: dict[str, Any], mode: str, per: Periods, res: dict[str, Any],
                  skipped: dict[str, str], opps: list[dict[str, Any]],
                  opp_all: dict[str, list[dict[str, Any]]]) -> str:
    L: list[str] = []
    label = "week" if mode == "weekly" else "month (28d)"
    L.append(f"# {site['name']} - {mode} SEO pulse ({per.cur_start} to {per.cur_end})")
    L.append("")
    g = res.get("gsc")
    if g:
        c, p = g["totals_cur"], g["totals_prev"]
        L.append(f"- **Google:** {c['clicks']:.0f} clicks ({fmt_delta(c['clicks'], p['clicks'])} vs previous {label}), "
                 f"{c['impressions']:.0f} impressions ({fmt_delta(c['impressions'], p['impressions'])}), "
                 f"CTR {c['ctr']:.1%} (was {p['ctr']:.1%}), avg position {c['position']:.1f} (was {p['position']:.1f}).")
        bt = g.get("branded")
        if bt:
            L.append(f"- **Brand split:** branded {bt['branded']['clicks']:.0f} clicks / non-branded {bt['non_branded']['clicks']:.0f} clicks "
                     f"({bt['non_branded']['impressions']:.0f} non-branded impressions).")
        prev_q = {r["key"]: r for r in g["queries_prev"]}
        movers = []
        for r in g["queries_cur"]:
            pr = prev_q.get(r["key"])
            if pr and r["impressions"] >= 20 and abs(r["position"] - pr["position"]) >= 1.5:
                movers.append((pr["position"] - r["position"], r))
        if movers:
            movers.sort(key=lambda m: -abs(m[0]))
            d, r = movers[0]
            L.append(f"- **Biggest mover:** \"{r['key']}\" {'up' if d > 0 else 'down'} {abs(d):.1f} positions (now {r['position']:.1f}).")
        newq = [r for r in g["queries_cur"] if r["key"] not in prev_q and r["impressions"] >= 5]
        if newq:
            L.append(f"- **New queries:** {len(newq)} appeared with 5+ impressions (top: \"{max(newq, key=lambda r: r['impressions'])['key']}\").")
    else:
        L.append(f"- **Google:** no data ({skipped.get('gsc', 'source not selected')}).")
    b = res.get("bing")
    if b:
        L.append(f"- **Bing:** {b['clicks']:.0f} clicks, {b['impressions']:.0f} impressions in the window.")
    ga = res.get("ga4")
    if ga:
        L.append(f"- **Leads (GA4 {ga['event']}):** {ga['cur']} (previous {ga['prev']}).")
    cr = res.get("crawl")
    if cr:
        counts = Counter(i for p in cr for i in p.get("issues", []))
        top = ", ".join(f"{k} x{v}" for k, v in counts.most_common(5)) or "none"
        L.append(f"- **On-page crawl:** {len(cr)} pages checked; issues: {top}.")
    rb = res.get("robots")
    if rb:
        blocked = [x["bot"] for x in rb["bots"] if not x["allowed_root"]]
        L.append("- **AI/search bots:** " + (f"BLOCKED: {', '.join(blocked)}." if blocked else "all 7 tested bots allowed in robots.txt."))
    tc = res.get("tech")
    if tc:
        L.append(tech_summary_line(tc))
    ps = res.get("psi")
    if ps:
        ok = [x for x in ps if x.get("performance") is not None]
        if ok:
            worst = min(ok, key=lambda x: x["performance"])
            L.append(f"- **PageSpeed:** worst score {worst['performance']} ({worst['strategy']}, {worst['url']}); LCP {worst.get('lab_lcp_ms')} ms lab"
                     + (f" (LCP element: {worst['lcp_element']})" if worst.get("lcp_element") else "")
                     + (f"; biggest savings: {worst['top_savings']}" if worst.get("top_savings") else "") + ".")
    ins = res.get("inspect")
    if ins:
        bad = [i for i in ins if i.get("verdict") not in ("PASS", None)]
        L.append(f"- **Index coverage:** {len(ins) - len(bad)}/{len(ins)} key pages indexed" + (f"; check: {bad[0]['url']} ({bad[0].get('coverage_state')})." if bad else "."))
    if skipped:
        L.append("- **Skipped sources:** " + "; ".join(f"{k} ({v})" for k, v in skipped.items()))
    L += ["", "## Ranked opportunities", ""]
    if opps:
        L.append("| # | Type | Item | Page | Impr | Pos | CTR | Est. extra clicks | Suggested action |")
        L.append("|---|------|------|------|------|-----|-----|-------------------|------------------|")
        for n, o in enumerate(opps, 1):
            L.append(f"| {n} | {o['type']} | {o['item'][:60]} | {o['page'][-45:]} | {o['impressions']:.0f} | "
                     f"{o['position']:.1f} | {o['ctr']:.1%} | {o['potential_clicks']} | {o['action']} |")
    else:
        L.append("No opportunities met the thresholds this run (lower `min_impressions` in config if the site is small).")
    L += ["", "_CTR benchmarks are approximate industry averages; treat estimates as ranking aids, not forecasts._"]
    return "\n".join(L) + "\n"


def write_csv(path: Path, rows: list[dict[str, Any]], cols: list[str] | None = None) -> None:
    if not rows:
        return
    cols = cols or list(dict.fromkeys(k for r in rows for k in r))
    with path.open("w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def rotation_theme(cfg: dict[str, Any], site: dict[str, Any], today: date) -> str:
    themes = setting(cfg, site, "rotation_themes")
    return themes[today.isocalendar()[1] % len(themes)]


def build_log_row(site: dict[str, Any], cfg: dict[str, Any], today: date, res: dict[str, Any]) -> dict[str, Any]:
    row: dict[str, Any] = {c: None for c in WEEKLY_LOG_COLUMNS}
    row["Date"] = today.isoformat()
    row["Site"] = site["name"]
    row["Rotation theme"] = rotation_theme(cfg, site, today)
    g = res.get("gsc")
    if g:
        c = g["totals_cur"]
        row["Clicks"] = round(c["clicks"])
        row["Impressions"] = round(c["impressions"])
        row["CTR"] = round(c["ctr"], 4)
        row["Avg pos"] = round(c["position"], 1)
    if res.get("ga4"):
        row["Conversions (RFQ)"] = res["ga4"]["cur"]
    return row


def write_outputs(outdir: Path, site: dict[str, Any], mode: str, per: Periods, res: dict[str, Any],
                  skipped: dict[str, str], opp_all: dict[str, list[dict[str, Any]]],
                  opps: list[dict[str, Any]], cfg: dict[str, Any], today: date) -> None:
    outdir.mkdir(parents=True, exist_ok=True)
    g = res.get("gsc")
    if g:
        for name in ("queries_cur", "queries_prev", "pages_cur", "pages_prev"):
            write_csv(outdir / f"gsc_{name}.csv", g[name],
                      ["key", "clicks", "impressions", "ctr", "position"])
        write_csv(outdir / "gsc_totals.csv", [{"period": "current", **g["totals_cur"]},
                                              {"period": "previous", **g["totals_prev"]}])
    write_csv(outdir / "opportunities.csv", opp_all["all"])
    if res.get("inspect"):
        write_csv(outdir / "gsc_url_inspection.csv", res["inspect"])
    b = res.get("bing")
    if b:
        write_csv(outdir / "bing_queries.csv", b["queries"])
        write_csv(outdir / "bing_pages.csv", b["pages"])
    if res.get("psi"):
        write_csv(outdir / "pagespeed.csv", [{k: v for k, v in x.items() if k != "_raw"} for x in res["psi"]])
        raws = []
        for x in res["psi"]:
            js = x.get("_raw")
            if js:
                lh = dict(js.get("lighthouseResult", {}))
                lh["audits"] = {k: v for k, v in lh.get("audits", {}).items()
                                if k not in ("screenshot-thumbnails", "final-screenshot", "full-page-screenshot")}
                raws.append({"url": x["url"], "strategy": x["strategy"], "lighthouseResult": lh,
                             "loadingExperience": js.get("loadingExperience")})
        if raws:
            (outdir / "psi_raw.json").write_text(json.dumps(raws), encoding="utf-8")
    if res.get("crawl"):
        write_csv(outdir / "crawl.csv", [{**p, "issues": ";".join(p.get("issues", []))} for p in res["crawl"]])
    if res.get("robots"):
        write_csv(outdir / "ai_bot_access.csv", res["robots"]["bots"])
    if res.get("tech"):
        write_csv(outdir / "tech_checks.csv", res["tech"]["checks"])
    (outdir / "summary.md").write_text(build_summary(site, mode, per, res, skipped, opps, opp_all), encoding="utf-8")
    (outdir / "weekly_log_row.json").write_text(
        json.dumps(build_log_row(site, cfg, today, res), indent=2), encoding="utf-8")


# --------------------------------------------------------------------------- orchestration
def run(args: argparse.Namespace) -> Path:
    cfg = load_config(args.config)
    site = get_site(cfg, args.site)
    today = date.fromisoformat(args.today) if args.today else date.today()
    mode = args.mode
    per = compute_periods(today, mode)
    wanted = set(args.only.split(",")) if args.only else set(ALL_SOURCES)
    if mode == "weekly":
        wanted -= {"inspect"}  # monthly only (quota)
    if mode == "weekly" and not args.only:
        wanted -= {"robots"}   # monthly only
    # Site-level "credentials" override the global block (different Google/Bing accounts per site).
    creds = {**cfg.get("credentials", {}), **(site.get("credentials") or {})}
    sa_path = expand(creds.get("gsc_service_account_json"))
    bing_key = os.environ.get(creds.get("bing_api_key_env", "BING_WEBMASTER_API_KEY"), "")
    psi_key = os.environ.get(creds.get("pagespeed_api_key_env", "PAGESPEED_API_KEY"), "") or None
    brand = site.get("brand_terms", [])
    fixtures = sample_fixtures(site) if args.dry_run else {}
    res: dict[str, Any] = {}
    skipped: dict[str, str] = {}
    gsc_svc: Any = None

    def attempt(name: str, fn: Callable[[], Any]) -> None:
        if name not in wanted:
            return
        try:
            res[name] = fixtures[name] if args.dry_run else fn()
            print(f"[ok]   {name}")
        except SkipSource as e:
            skipped[name] = str(e)
            print(f"[SKIP] {e}")
        except Exception as e:  # noqa: BLE001
            skipped[name] = f"error: {str(e)[:120]}"
            print(f"[FAIL] {name}: {e}")

    def gsc_fn() -> Any:
        nonlocal gsc_svc
        gsc_svc = gsc_service(sa_path)
        return pull_gsc(gsc_svc, site, cfg, per)

    attempt("gsc", gsc_fn)
    attempt("inspect", lambda: pull_inspection(gsc_svc, site, cfg) if gsc_svc else (_ for _ in ()).throw(SkipSource("URL inspection: needs GSC credentials")))
    attempt("bing", lambda: pull_bing(site, bing_key, per))
    attempt("ga4", lambda: pull_ga4(site, sa_path, per))
    psi_pages = site.get("key_pages", []) if mode == "monthly" else site.get("key_pages", [])[:2]
    attempt("psi", lambda: pull_psi(psi_pages, psi_key))
    attempt("crawl", lambda: pull_crawl(site, cfg, mode, today))
    attempt("robots", lambda: pull_robots(site))
    attempt("tech", lambda: run_tech_checks(site, cfg))

    # derived GSC analytics
    q_opps: list[dict[str, Any]] = []
    p_opps: list[dict[str, Any]] = []
    if "gsc" in res:
        g = res["gsc"]
        min_i = int(setting(cfg, site, "min_impressions"))
        q_opps = find_query_opportunities(g["queries_cur"], best_page_per_query(g["query_pages"]), brand, min_i,
                                          float(setting(cfg, site, "opp_position_min")),
                                          float(setting(cfg, site, "opp_position_max")))
        p_opps = find_page_opportunities(g["pages_cur"], min_i, float(setting(cfg, site, "ctr_underperform_ratio")))
        g["branded"] = split_branded(g["queries_cur"], brand)
    tech = crawl_opportunities(res.get("crawl", []))
    opps = rank_opportunities(q_opps, p_opps, tech)
    opp_all = {"all": q_opps + p_opps + tech}
    outdir = Path(expand(args.output_dir or cfg.get("output_dir", "./output"))) / site.get("output_folder", site["name"]) / f"{today.isoformat()}_{mode}"
    if args.dry_run:
        outdir = outdir.with_name(outdir.name + "_dryrun")
    write_outputs(outdir, site, mode, per, res, skipped, opp_all, opps, cfg, today)
    print(f"\nDone. Output: {outdir}\n")
    print((outdir / "summary.md").read_text(encoding="utf-8"))
    return outdir


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description="Free multi-site SEO data puller")
    ap.add_argument("--site", required=True, help="site name as in config")
    ap.add_argument("--mode", choices=["weekly", "monthly"], default="weekly")
    ap.add_argument("--config", help="path to config.yaml (default ./config.yaml or ~/.seo_pulse/config.yaml)")
    ap.add_argument("--output-dir", help="override output_dir")
    ap.add_argument("--only", help=f"comma list of sources: {','.join(ALL_SOURCES)}")
    ap.add_argument("--dry-run", action="store_true", help="use built-in sample data, no network")
    ap.add_argument("--today", help="override today's date (YYYY-MM-DD), for testing")
    run(ap.parse_args(argv))


if __name__ == "__main__":
    main()
