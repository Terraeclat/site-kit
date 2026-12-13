#!/usr/bin/env python3
"""Search Pexels / Pixabay / Unsplash and return normalized candidates.

Keys are read from the environment only:
  PEXELS_API_KEY, PIXABAY_API_KEY, UNSPLASH_ACCESS_KEY

Usage:
  python providers.py --provider pexels  --query "teak outdoor lounge villa" --min-width 1920 --n 6
  python providers.py --provider pixabay --query "rattan pendant light" --n 6
  python providers.py --provider unsplash --query "javanese teak workshop" --n 4

Output: JSON list of candidates with a common shape:
  provider, direct_url, source_page, photographer, photographer_url,
  width, height, license, download_location (unsplash only)

Hosting note (enforced downstream, summarized here):
  pexels/pixabay -> self-host on Cloudinary.  unsplash -> hotlink only.
"""
import argparse, json, os, sys, urllib.parse, urllib.request


def load_env(path=""):
    """Load KEY=VALUE lines from an env file into os.environ (no dependency).
    Order: --env-file arg, then $WPS_ENV_FILE, then ./.env. Existing env wins."""
    p = path or os.environ.get("WPS_ENV_FILE") or os.path.join(os.getcwd(), ".env")
    try:
        with open(p, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    except FileNotFoundError:
        pass


TIMEOUT = 25


UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) photo-sourcer/2.0"  # 2026-11-17: Cloudflare 1010 blocks urllib's default UA


def _get(url, headers=None):
    h = {"User-Agent": UA}
    h.update(headers or {})
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        return json.loads(r.read().decode("utf-8"))


def search_pexels(query, n, min_width):
    key = os.environ.get("PEXELS_API_KEY")
    if not key:
        raise SystemExit("PEXELS_API_KEY not set")
    q = urllib.parse.urlencode({"query": query, "per_page": max(n, 10), "orientation": "landscape"})
    data = _get(f"https://api.pexels.com/v1/search?{q}", {"Authorization": key})
    out = []
    for p in data.get("photos", []):
        if min_width and p.get("width", 0) < min_width:
            continue
        out.append({
            "provider": "pexels",
            "direct_url": p["src"].get("original"),  # full res; size on Cloudinary later
            "source_page": p.get("url"),
            "photographer": p.get("photographer"),
            "photographer_url": p.get("photographer_url"),
            "width": p.get("width"), "height": p.get("height"),
            "license": "Pexels License",
            "alt_suggestion": p.get("alt") or "",
            "thumb_url": p["src"].get("medium") or p["src"].get("large"),
        })
    return out[:n]


def search_pixabay(query, n, min_width):
    key = os.environ.get("PIXABAY_API_KEY")
    if not key:
        raise SystemExit("PIXABAY_API_KEY not set")
    q = urllib.parse.urlencode({
        "key": key, "q": query, "image_type": "photo", "orientation": "horizontal",
        "per_page": max(n, 10), "safesearch": "true", "min_width": min_width or 0,
    })
    data = _get(f"https://pixabay.com/api/?{q}")
    out = []
    for h in data.get("hits", []):
        # largeImageURL caps at 1280px on the free tier; fullHDURL/imageURL need full access.
        direct = h.get("fullHDURL") or h.get("imageURL") or h.get("largeImageURL")
        out.append({
            "provider": "pixabay",
            "direct_url": direct,
            "source_page": h.get("pageURL"),
            "photographer": h.get("user"),
            "photographer_url": f"https://pixabay.com/users/{h.get('user')}-{h.get('user_id')}/",
            "width": h.get("imageWidth"), "height": h.get("imageHeight"),
            "license": "Pixabay Content License",
            "alt_suggestion": h.get("tags", ""),
            "max_free_width": 1280,
            "thumb_url": h.get("webformatURL"),
        })
    return out[:n]


def search_unsplash(query, n, min_width):
    key = os.environ.get("UNSPLASH_ACCESS_KEY")
    if not key:
        raise SystemExit("UNSPLASH_ACCESS_KEY not set")
    q = urllib.parse.urlencode({"query": query, "per_page": max(n, 10), "orientation": "landscape"})
    data = _get(f"https://api.unsplash.com/search/photos?{q}",
                {"Authorization": f"Client-ID {key}", "Accept-Version": "v1"})
    out = []
    app = os.environ.get("UNSPLASH_APP_NAME", "web-photo-sourcer")
    utm = f"?utm_source={app}&utm_medium=referral"
    for p in data.get("results", []):
        if min_width and p.get("width", 0) < min_width:
            continue
        out.append({
            "provider": "unsplash",
            # HOTLINK ONLY. raw URL + Imgix params; never rehost.
            "direct_url": p["urls"].get("raw"),
            "source_page": (p.get("links", {}).get("html") or "") + utm,
            "photographer": p.get("user", {}).get("name"),
            "photographer_url": (p.get("user", {}).get("links", {}).get("html") or "") + utm,
            "width": p.get("width"), "height": p.get("height"),
            "license": "Unsplash License (API: hotlink + attribution required)",
            "download_location": p.get("links", {}).get("download_location"),
            "host_method": "hotlink",
            "alt_suggestion": p.get("alt_description") or "",
            "thumb_url": (p["urls"].get("small") or p["urls"].get("thumb")),
        })
    return out[:n]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--provider", required=True, choices=["pexels", "pixabay", "unsplash"])
    ap.add_argument("--query", required=True)
    ap.add_argument("--n", type=int, default=6)
    ap.add_argument("--min-width", type=int, default=0)
    ap.add_argument("--env-file", default="")
    a = ap.parse_args()
    load_env(a.env_file)
    fn = {"pexels": search_pexels, "pixabay": search_pixabay, "unsplash": search_unsplash}[a.provider]
    try:
        res = fn(a.query, a.n, a.min_width)
    except urllib.error.HTTPError as e:
        print(json.dumps({"error": f"HTTP {e.code}", "detail": e.read().decode("utf-8", "ignore")[:300]}))
        sys.exit(1)
    print(json.dumps(res, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
