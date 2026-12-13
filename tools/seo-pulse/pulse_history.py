#!/usr/bin/env python3
"""One history file per website, built from every seo_pulse run folder (no network, no keys).

  python pulse_history.py            rebuild history.csv in every site folder
  python pulse_history.py MyTrip     only that site folder

Reads <SiteFolder>/<date>_weekly|_monthly/ (weekly_log_row.json, pagespeed.csv, crawl.csv,
summary.md) and writes <SiteFolder>/history.csv, one row per run, oldest first, so the same
columns can be compared over time. Folders ending _dryrun are ignored. Safe to re-run: the
file is rebuilt from the run folders each time, never edited by hand.
"""
import csv, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SKIP = {"Old", "patches", "__pycache__"}
COLS = ["run_date", "mode", "site", "clicks", "impressions", "ctr", "avg_position", "leads",
        "bing_clicks", "bing_impressions", "psi_mobile", "psi_desktop", "lcp_mobile_ms",
        "cls_mobile", "cls_desktop", "crawl_pages", "crawl_issues", "sources_skipped", "folder"]


def rows(path):
    if not os.path.isfile(path):
        return []
    with open(path, encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def num(v):
    try:
        return float(v) if v not in (None, "") else None
    except ValueError:
        return None


def one(site_dir, name):
    d = os.path.join(site_dir, name)
    m = re.match(r"(\d{4}-\d{2}-\d{2})_(weekly|monthly)$", name)
    r = dict.fromkeys(COLS, "")
    r.update(run_date=m.group(1), mode=m.group(2), folder=name)
    try:
        j = json.load(open(os.path.join(d, "weekly_log_row.json"), encoding="utf-8"))
        r.update(site=j.get("Site") or "", clicks=j.get("Clicks"), impressions=j.get("Impressions"),
                 ctr=j.get("CTR"), avg_position=j.get("Avg pos"), leads=j.get("Conversions (RFQ)"))
    except (OSError, ValueError):
        pass
    ps = rows(os.path.join(d, "pagespeed.csv"))
    for strat, key in (("mobile", "psi_mobile"), ("desktop", "psi_desktop")):
        v = [num(x.get("performance")) for x in ps if x.get("strategy") == strat]
        v = [x for x in v if x is not None]
        if v:
            r[key] = int(min(v))                     # worst page, so a regression shows
    mob = [x for x in ps if x.get("strategy") == "mobile" and num(x.get("lab_lcp_ms")) is not None]
    if mob:
        r["lcp_mobile_ms"] = int(max(num(x["lab_lcp_ms"]) for x in mob))
    for strat, key in (("mobile", "cls_mobile"), ("desktop", "cls_desktop")):
        v = [num(x.get("lab_cls")) for x in ps if x.get("strategy") == strat]
        v = [x for x in v if x is not None]
        if v:
            r[key] = round(max(v), 3)
    cr = rows(os.path.join(d, "crawl.csv"))
    if cr:
        r["crawl_pages"] = len(cr)
        r["crawl_issues"] = sum(len([i for i in re.split(r"[;,]", x.get("issues") or "") if i.strip()]) for x in cr)
    try:
        s = open(os.path.join(d, "summary.md"), encoding="utf-8").read()
        mm = re.search(r"\*\*Bing:\*\*\s*([\d,]+) clicks?, ([\d,]+) impressions?", s)
        if mm:
            r["bing_clicks"], r["bing_impressions"] = mm.group(1).replace(",", ""), mm.group(2).replace(",", "")
        mm = re.search(r"\*\*Skipped sources:\*\*\s*(.+)", s)
        if mm:
            r["sources_skipped"] = re.sub(r"\s+", " ", mm.group(1))[:160]
        if not r["crawl_pages"]:
            mm = re.search(r"\*\*On-page crawl:\*\*\s*(\d+) pages checked; issues: (.+?)\.?\s*$", s, re.M)
            if mm:
                r["crawl_pages"] = mm.group(1)
                r["crawl_issues"] = 0 if mm.group(2).startswith("none") else sum(int(x) for x in re.findall(r"x(\d+)", mm.group(2)))
    except OSError:
        pass
    return {k: ("" if v is None else v) for k, v in r.items()}


def main(argv):
    want = set(argv[1:])
    done = 0
    for site in sorted(os.listdir(HERE)):
        sd = os.path.join(HERE, site)
        if not os.path.isdir(sd) or site in SKIP or site.startswith((".", "_")) or (want and site not in want):
            continue
        runs = sorted(n for n in os.listdir(sd) if re.match(r"\d{4}-\d{2}-\d{2}_(weekly|monthly)$", n))
        if not runs:
            continue
        out = os.path.join(sd, "history.csv")
        with open(out + ".part", "w", encoding="utf-8-sig", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=COLS)
            w.writeheader()
            for n in runs:
                w.writerow(one(sd, n))
        os.replace(out + ".part", out)
        print("%s: %d runs -> %s" % (site, len(runs), out))
        done += 1
    if not done:
        print("no site folders with run folders found beside this script")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
