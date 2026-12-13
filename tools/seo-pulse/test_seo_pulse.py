from datetime import date
import seo_pulse as sp


def r(k, c, i, p, keys=None):
    return sp._row(k, c, i, p, keys)


def test_periods_weekly_lag():
    per = sp.compute_periods(date(2026, 11, 2), "weekly")
    assert per.cur_end == date(2026, 10, 30) and per.cur_start == date(2026, 10, 24)
    assert per.prev_end == date(2026, 10, 23) and per.prev_start == date(2026, 10, 17)
    assert sp.compute_periods(date(2026, 11, 2), "monthly").days == 28


def test_expected_ctr_and_branded():
    assert sp.expected_ctr(1.2) == 0.28 and sp.expected_ctr(30) == sp.CTR_BENCHMARK_TAIL
    assert sp.is_branded("Noob District sofa", ["noob district"])
    assert not sp.is_branded("rattan sofa", ["noob district"])


def test_query_opportunities():
    rows = [r("a sofa", 1, 300, 8.0), r("brand noob", 50, 500, 5.0), r("deep", 0, 100, 25.0),
            r("tiny", 0, 5, 6.0), r("mid", 2, 100, 12.0)]
    o = sp.find_query_opportunities(rows, {"a sofa": "/p"}, ["noob"], 20, 4, 15)
    assert [x["item"] for x in o] == ["a sofa", "mid"]
    assert o[0]["action"] == "title/meta test" and o[0]["page"] == "/p"
    assert o[1]["action"] == "internal link"


def test_page_opportunities():
    rows = [r("/a", 1, 500, 3.0), r("/b", 40, 500, 3.0), r("/c", 0, 5, 3.0)]
    o = sp.find_page_opportunities(rows, 20, 0.6)
    assert [x["item"] for x in o] == ["/a"]


def test_analyse_html_issues():
    html = """<html><head><title>x</title>
    <meta name="robots" content="noindex">
    <script type="application/ld+json">{bad json</script></head>
    <body><h1>a</h1><h1>b</h1><img src="1.png"><img src="2.png" alt=""></body></html>"""
    rec = sp.analyse_html("https://e.com/", 200, html)
    for i in ("title_short", "meta_missing", "h1_multiple", "no_canonical", "img_alt_missing",
              "jsonld_error", "noindex"):
        assert i in rec["issues"], i
    assert rec["img_missing_alt"] == 1  # alt="" is decorative (changed 2026-11-09), only 1.png is missing


def test_duplicates():
    p = [{"url": "1", "title": "T", "meta_desc": "M"}, {"url": "2", "title": "T", "meta_desc": "N"}]
    sp.mark_duplicates(p)
    assert "title_duplicate" in p[0]["issues"] and "meta_duplicate" not in p[0]["issues"]


def test_sitemap_parse():
    idx = '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://e.com/s.xml</loc></sitemap></sitemapindex>'
    assert sp.parse_sitemap_xml(idx)[0] == ["https://e.com/s.xml"]
    us = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://e.com/</loc><lastmod>2026-10-01</lastmod></url></urlset>'
    assert sp.parse_sitemap_xml(us)[1] == [("https://e.com/", "2026-10-01")]


def test_bots():
    out = {b["bot"]: b["allowed_root"] for b in sp.check_bots("User-agent: PerplexityBot\nDisallow: /\n", "https://e.com")}
    assert out["PerplexityBot"] is False and out["Googlebot"] is True


class FakeReq:
    def __init__(self, rows): self.rows = rows
    def execute(self): return {"rows": self.rows}


class FakeSA:
    def query(self, siteUrl, body):
        dims = body.get("dimensions")
        if not dims: return FakeReq([{"clicks": 10, "impressions": 200, "ctr": .05, "position": 6.0}])
        return FakeReq([{"keys": ["q"] * len(dims), "clicks": 1, "impressions": 100, "ctr": .01, "position": 7.0}])


class FakeSvc:
    def searchanalytics(self): return FakeSA()


def test_pull_gsc_mocked_and_summary(tmp_path):
    site = {"name": "e.com", "gsc_property": "sc-domain:e.com", "key_pages": ["https://e.com/"], "brand_terms": ["zzz"]}
    per = sp.compute_periods(date(2026, 11, 2), "weekly")
    g = sp.pull_gsc(FakeSvc(), site, {}, per)
    assert g["totals_cur"]["clicks"] == 10
    g["branded"] = sp.split_branded(g["queries_cur"], ["zzz"])
    opps = sp.find_query_opportunities(g["queries_cur"], {}, [], 20, 4, 15)
    md = sp.build_summary(site, "weekly", per, {"gsc": g}, {"bing": "no key"}, opps, {"all": opps})
    assert "10 clicks" in md and "Skipped sources" in md


def test_bing_summary():
    per = sp.compute_periods(date(2026, 11, 2), "weekly")
    def fetch(method, key, url):
        if method == "GetQueryStats":
            return [{"Query": "x", "Clicks": 2, "Impressions": 50, "Date": "/Date(1793000000000)/"}]
        raise RuntimeError("nope")
    b = sp.pull_bing({"bing_site_url": "https://e.com/"}, "k", per, fetch)
    assert b["queries"][0]["key"] == "x" and b["errors"]
    try:
        sp.pull_bing({"bing_site_url": "x"}, "", per)
    except sp.SkipSource:
        pass
    else:
        raise AssertionError


def test_psi_parse():
    js = {"lighthouseResult": {"categories": {"performance": {"score": .91}},
                               "audits": {"largest-contentful-paint": {"numericValue": 2100.4}}},
          "loadingExperience": {"metrics": {"INTERACTION_TO_NEXT_PAINT": {"percentile": 150},
                                            "CUMULATIVE_LAYOUT_SHIFT_SCORE": {"percentile": 5}}}}
    p = sp.parse_psi(js, "u", "mobile")
    assert p["performance"] == 91 and p["field_inp_ms"] == 150 and p["field_cls"] == 0.05


def test_ga4_counts():
    class R:
        def __init__(s, v): s.v = v
        def execute(s): return {"rows": [{"metricValues": [{"value": s.v}]}]}
    class P:
        def runReport(self, property, body): return R("3")
    class S:
        def properties(self): return P()
    per = sp.compute_periods(date(2026, 11, 2), "weekly")
    assert sp.ga4_lead_counts(S(), "1", "generate_lead", per) == {"event": "generate_lead", "cur": 3, "prev": 3}


def test_weekly_crawl_without_lastmod_crawls_all(monkeypatch):
    entries = [("https://x.com/", ""), ("https://x.com/a", ""), ("https://x.com/b", "")]
    monkeypatch.setattr(sp, "fetch_sitemap_urls", lambda sm, limit, s: entries)
    fetched = []

    class R:
        status_code, headers, text, history, url = 200, {"Content-Type": "text/html"}, "<html><title>t</title></html>", [], ""

    monkeypatch.setattr(sp.requests.Session, "get", lambda self, u, **k: fetched.append(u) or R())
    monkeypatch.setattr(sp.time, "sleep", lambda s: None)
    site = {"name": "x.com", "sitemap": "https://x.com/sitemap.xml", "key_pages": ["https://x.com/"]}
    sp.pull_crawl(site, {"defaults": {}}, "weekly", date(2026, 11, 3))
    assert fetched == [u for u, _ in entries]


# ---- T45 tech checks -------------------------------------------------------------------
class _R:
    def __init__(self, code=200, text="", headers=None):
        self.status_code, self.text, self.headers = code, text, headers or {}


SM = ('<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
      '<url><loc>https://x.test/</loc><lastmod>2026-11-01</lastmod></url>'
      '<url><loc>https://x.test/a</loc><lastmod>2026-11-01</lastmod></url></urlset>')
SITE = {"name": "x.test", "sitemap": "https://x.test/sitemap.xml"}


def _good(method, url, ua=sp.UA, allow_redirects=False, timeout=20):
    if url.endswith("/robots.txt"):
        return _R(200, "User-agent: *\nAllow: /\nSitemap: https://x.test/sitemap.xml\n")
    if url.endswith("sitemap.xml"):
        return _R(200, SM)
    if url.startswith("http://"):
        return _R(301, headers={"Location": "https://x.test/"})
    if url.startswith("https://www."):
        return _R(301, headers={"Location": "https://x.test/"})
    if "404-probe" in url:
        return _R(404)
    return _R(200, "ok")


def test_tech_all_pass():
    t = sp.run_tech_checks(SITE, None, fetch=_good)
    assert t["fail"] == 0 and t["warn"] == 0 and t["pass"] == t["total"] == 8
    assert "8/8 pass" in sp.tech_summary_line(t)


def test_tech_detects_failures():
    def bad(method, url, ua=sp.UA, allow_redirects=False, timeout=20):
        if "404-probe" in url:
            return _R(200)                      # soft 404
        if ua.startswith("Mozilla/5.0 (compatible; PerplexityBot"):
            return _R(403)                      # blocked AI bot
        if ua.startswith("Mozilla/5.0 (compatible; Googlebot"):
            return _R(403)                      # CDN challenge => warn only
        if url.startswith("http://"):
            return _R(200)                      # no redirect
        return _good(method, url, ua, allow_redirects, timeout)
    t = sp.run_tech_checks(SITE, None, fetch=bad)
    by = {c["check"]: c["status"] for c in t["checks"]}
    assert by["404 handling"] == "fail" and by["http->https"] == "fail" and by["AI-bot UA"] == "fail"
    line = sp.tech_summary_line(t)
    assert "PerplexityBot 403" in line and "fail" in line


def test_tech_soft_bots_only_warn():
    def f(method, url, ua=sp.UA, allow_redirects=False, timeout=20):
        if "bingbot" in ua:
            return _R(403)
        return _good(method, url, ua, allow_redirects, timeout)
    t = sp.run_tech_checks(SITE, None, fetch=f)
    assert {c["check"]: c["status"] for c in t["checks"]}["AI-bot UA"] == "warn"


def test_tech_sitemap_without_lastmod_warns_and_exception_is_fail():
    nolm = SM.replace("<lastmod>2026-11-01</lastmod>", "")
    def f(method, url, ua=sp.UA, allow_redirects=False, timeout=20):
        if url.endswith("sitemap.xml"):
            return _R(200, nolm)
        if url.endswith("/robots.txt"):
            raise RuntimeError("boom")
        return _good(method, url, ua, allow_redirects, timeout)
    t = sp.run_tech_checks(SITE, None, fetch=f)
    by = {c["check"]: c["status"] for c in t["checks"]}
    assert by["sitemap"] == "warn" and by["robots.txt"] == "fail"


def test_tech_in_sources_and_weekly_default():
    assert "tech" in sp.ALL_SOURCES


def test_empty_alt_is_decorative_not_missing():
    html = "<html><head><title>A decent page title here ok</title></head><body><h1>x</h1><img src='a.jpg' alt=''><img src='b.jpg'></body></html>"
    rec = sp.analyse_html("https://x.test/", 200, html)
    assert rec["img_missing_alt"] == 1 and "img_alt_missing" in rec["issues"]
    rec2 = sp.analyse_html("https://x.test/", 200, html.replace("<img src='b.jpg'>", ""))
    assert rec2["img_missing_alt"] == 0 and "img_alt_missing" not in rec2["issues"]


def test_psi_parse_empty():
    assert sp.parse_psi({}, "u", "mobile")["lcp_element"] == ""


def test_parse_psi_insight_audits():
    js = {"lighthouseResult": {"categories": {"performance": {"score": 0.9}}, "audits": {
        "lcp-discovery-insight": {"details": {"items": [{"type": "node", "selector": "main > img.hero"}]}},
        "cls-culprits-insight": {"details": {"items": [{"items": [{"subItems": {"items": [{"cause": "Web font"}]}}]}]}},
        "render-blocking-insight": {"details": {"items": [{"url": "https://x/css2?f=1", "wastedMs": 700}]}}}}}
    r = sp.parse_psi(js, "u", "mobile")
    assert r["lcp_element"] == "main > img.hero"
    assert r["cls_elements"] == "Web font"
    assert "700ms" in r["top_savings"]
