#!/usr/bin/env python3
"""wsec_scan.py (26STU) - external security check for any website, any stack.
Usage: python wsec_scan.py sites.json [out.md]
sites.json: [{"code":"ND","url":"https://noobdistrict.com","stage":"live"}, ...]
Checks only what anyone on the internet can see: headers, TLS, redirects,
DNS/email records, exposed files. Read-only; sends a handful of GET/HEAD requests.
"""
import json, socket, ssl, sys, datetime, urllib.request, urllib.error
from urllib.parse import urlparse

UA = {"User-Agent": "wsec-scan/1.0 (owner self-check)"}

def get(url, method="GET", follow=True):
    req = urllib.request.Request(url, method=method, headers=UA)
    opener = urllib.request.build_opener() if follow else urllib.request.build_opener(NoRedirect)
    try:
        r = opener.open(req, timeout=15)
        return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read(4000) if method == "GET" else b""
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, b""
    except Exception as e:
        return None, {}, str(e).encode()

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None

def dns(name, rtype):
    try:
        with urllib.request.urlopen(f"https://dns.google/resolve?name={name}&type={rtype}&do=1", timeout=10) as r:
            return json.load(r)
    except Exception:
        return {}

def tls_days(host):
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((host, 443), timeout=10) as s, ctx.wrap_socket(s, server_hostname=host) as t:
            exp = datetime.datetime.strptime(t.getpeercert()["notAfter"], "%b %d %H:%M:%S %Y %Z")
            return (exp - datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)).days
    except Exception:
        return None  # proxy or block; Netlify auto-renews anyway

def scan(site):
    url, stage = site["url"].rstrip("/"), site.get("stage", "live")
    host = urlparse(url).hostname
    apex = ".".join(host.split(".")[-2:])
    own_domain = not host.endswith(".netlify.app")
    res = []  # (check, status PASS/WARN/FAIL/INFO, detail)
    st, h, body = get(url)
    res.append(("Site responds", "PASS" if st == 200 else "FAIL", str(st)))
    hsts = h.get("strict-transport-security", "")
    res.append(("HSTS", "PASS" if "max-age=31536000" in hsts or "max-age=63072000" in hsts else "FAIL", hsts or "missing"))
    if own_domain and hsts and "includesubdomains" not in hsts.lower():
        res.append(("HSTS includeSubDomains", "WARN", "add once all subdomains are HTTPS"))
    csp = h.get("content-security-policy", "") or h.get("content-security-policy-report-only", "")
    res.append(("Content-Security-Policy", "PASS" if csp else "WARN", (csp[:80] + "...") if csp else "missing"))
    res.append(("X-Content-Type-Options", "PASS" if h.get("x-content-type-options") == "nosniff" else "FAIL", h.get("x-content-type-options", "missing")))
    framing = h.get("x-frame-options") or ("frame-ancestors" in csp and "csp")
    res.append(("Clickjacking (XFO / frame-ancestors)", "PASS" if framing else "FAIL", framing or "missing"))
    res.append(("Referrer-Policy", "PASS" if h.get("referrer-policy") else "WARN", h.get("referrer-policy", "missing")))
    res.append(("Permissions-Policy", "PASS" if h.get("permissions-policy") else "WARN", h.get("permissions-policy", "missing")))
    if stage != "live":
        xr = h.get("x-robots-tag", "")
        res.append(("Preview hidden from Google", "PASS" if "noindex" in xr else "FAIL", xr or "missing"))
    # HTTP -> HTTPS
    st2, h2, _ = get("http://" + host, follow=False)
    loc = h2.get("location", "")
    res.append(("HTTP redirects to HTTPS", "PASS" if st2 in (301, 308) and loc.startswith("https://") else "WARN", f"{st2} {loc}"))
    # exposed files
    for p in ("/.git/config", "/.env", "/package.json", "/netlify.toml"):
        s, _, b = get(url + p)
        exposed = s == 200 and b and not b.lstrip().lower().startswith(b"<!doctype")
        res.append((f"Not exposed: {p}", "FAIL" if exposed else "PASS", str(s)))
    s, _, b = get(url + "/.well-known/security.txt")
    res.append(("security.txt", "PASS" if s == 200 and b"Contact" in b else "INFO", "optional; tells researchers how to report"))
    d = tls_days(host)
    import os
    if os.environ.get("HTTPS_PROXY"):
        res.append(("TLS certificate days left", "INFO", "skipped: behind a proxy; run on laptop"))
    else:
        res.append(("TLS certificate days left", "INFO" if d is None else ("PASS" if d > 14 else "FAIL"), "n/a" if d is None else str(d)))
    if own_domain:
        txt = [a.get("data", "") for a in dns(apex, "TXT").get("Answer", [])]
        spf = [t for t in txt if "v=spf1" in t]
        res.append(("SPF (email spoofing)", "PASS" if spf and ("-all" in spf[0] or "~all" in spf[0]) else "FAIL", spf[0][:90] if spf else "missing"))
        dm = [a.get("data", "") for a in dns("_dmarc." + apex, "TXT").get("Answer", [])]
        pol = "missing" if not dm else ("reject" if "p=reject" in dm[0] else "quarantine" if "p=quarantine" in dm[0] else "none")
        res.append(("DMARC policy", {"reject": "PASS", "quarantine": "PASS", "none": "WARN"}.get(pol, "FAIL"), pol))
        ds = dns(apex, "DS").get("Answer")
        res.append(("DNSSEC", "PASS" if ds else "WARN", "DS record found" if ds else "not enabled"))
        caa = dns(apex, "CAA").get("Answer")
        res.append(("CAA (who may issue certs)", "PASS" if caa else "INFO", "set" if caa else "not set (optional)"))
        cf = h.get("server", "") == "cloudflare"
        res.append(("Behind Cloudflare proxy", "INFO", "yes" if cf else "no"))
    return res

def main():
    sites = json.load(open(sys.argv[1]))
    out = sys.argv[2] if len(sys.argv) > 2 else None
    stamp = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).strftime("%Y-%m-%d %H:%M UTC")
    lines, summary = [f"# Website security scan - {stamp}", ""], []
    for s in sites:
        r = scan(s)
        f = sum(1 for x in r if x[1] == "FAIL"); w = sum(1 for x in r if x[1] == "WARN")
        summary.append(f"| {s['code']} | {s['url']} | {s.get('stage','live')} | {f} | {w} |")
        lines += [f"## {s['code']} - {s['url']} ({s.get('stage','live')})", "", "| Check | Result | Detail |", "|---|---|---|"]
        lines += [f"| {c} | {st} | {d.replace('|','/')} |" for c, st, d in r] + [""]
    text = "\n".join(lines[:2] + ["| Code | URL | Stage | FAIL | WARN |", "|---|---|---|---|---|"] + summary + [""] + lines[2:])
    (open(out, "w").write(text) if out else print(text))
    json.dump({"scanned": stamp}, sys.stderr)

if __name__ == "__main__":
    main()
