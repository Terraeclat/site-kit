# wsec (site-kit tool)

`wsec_scan.py`: external, read-only security check for any website (headers, TLS, redirects, DNS/email records, exposed files). A handful of GET/HEAD requests per site.

    python wsec_scan.py sites.json [out.md]
    sites.json: [{"code":"XX","url":"https://example.com","stage":"live"}]

The site list and the findings stay in the security project, not in this repo (PT T17, D4).
