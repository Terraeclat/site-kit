#!/usr/bin/env python3
"""
nimble_providers.py — drop-in replacement for providers.py that uses the
Nimble CLI (`nimble search`) instead of direct provider API calls.

Use this when IS_SANDBOX=yes or the bash proxy blocks provider HTTPS
(403 on CONNECT).  The Nimble search runs server-side and can reach
Pexels, Pixabay, and Unsplash search-results pages.

Same CLI interface as providers.py so run_selection.py needs no changes:
    python nimble_providers.py --provider pexels --query "teak outdoor villa" --min-width 1920 --n 6

Output: JSON list of candidates (same shape as providers.py)
    provider, direct_url, source_page, photographer, photographer_url,
    width, height, license, host_method, notes

Limitations vs providers.py:
  - No photographer name (Nimble returns page metadata, not API JSON)
  - Width/height are estimated from slot min-width, not real image metadata
  - CDN URLs are constructed from the Pexels photo ID pattern — verify before
    committing; the pattern has been stable since 2020.
  - Pixabay: Nimble finds pixabay.com/photos/{slug}-{id}/ URLs; ID extracted.
  - Unsplash: host_method=hotlink (rehosting forbidden by Unsplash API TOS).

Requires: nimble CLI installed and authenticated (`nimble --version` to check).
          On IS_SANDBOX systems the Nimble CLI daemon makes outbound calls
          itself — the sandbox proxy only blocks direct subprocess HTTPS.
"""

import argparse, json, re, subprocess, sys


# ---------------------------------------------------------------------------
# Provider helpers
# ---------------------------------------------------------------------------

# --- MCP-fed search cache (search STANDARD for the Cowork sandbox) -------------
# The `nimble` CLI is NOT available in the Cowork sandbox, so the AGENT pre-fetches
# results via the Nimble MCP search tool and writes them here, keyed by the EXACT
# string this module passes to _nimble_search ("pexels photo <kw>"). When _CACHE is
# set we serve from it and record any un-fetched Pexels query as a MISS (so the agent
# can fetch just those and re-run). Pixabay/Unsplash are NOT fetched on the MCP path
# (Nimble web search returns no usable direct URL for them) -> they return empty,
# Pexels carries the recycle. Local runs (CLI, HTTPS open) leave _CACHE=None.
_CACHE = None
_MISSES = []


def load_nimble_cache(path):
    """Switch to MCP-cache mode and load agent-fetched results (dict {query: [results]})."""
    global _CACHE, _MISSES
    import os
    _CACHE = {}
    _MISSES = []
    if path and os.path.exists(path):
        _CACHE = json.load(open(path, encoding="utf-8"))


def dump_misses(path):
    """Write the Pexels queries that weren't in the cache, for the agent to fetch."""
    if path:
        json.dump(sorted(set(_MISSES)), open(path, "w", encoding="utf-8"),
                  indent=2, ensure_ascii=False)


def _nimble_search(query: str, max_results: int = 12) -> list[dict]:
    """Run `nimble search` (CLI) OR serve agent-fetched results from the MCP cache."""
    if _CACHE is not None:                       # MCP-cache mode (sandbox standard)
        if query in _CACHE:
            return _CACHE[query]
        if query.startswith("pexels.com photo "):  # only Pexels is fetched on the MCP path
            _MISSES.append(query)
        return []
    try:
        result = subprocess.run(
            ["nimble", "search", query, "--format", "json",
             f"--max-results={max_results}"],
            capture_output=True, text=True, timeout=60
        )
        if result.returncode != 0:
            raise RuntimeError(result.stderr.strip())
        return json.loads(result.stdout)
    except FileNotFoundError:
        raise SystemExit(
            "nimble CLI not found. Install from https://nimbleway.com/nimble-cli "
            "and run `nimble login`."
        )
    except json.JSONDecodeError:
        # Nimble sometimes returns NDJSON or plain text; try line-by-line
        lines = result.stdout.strip().splitlines()
        out = []
        for line in lines:
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                pass
        return out


def simplify_query(q, n=6):
    """STANDARD query shaping: Nimble web search returns category/SERP pages for long
    descriptive phrases but individual /photo/ results for short core-keyword queries.
    So reduce a slot's keyword phrase to its first ~n content words (stopwords dropped)."""
    import re
    try:
        from keywords import STOP
    except Exception:
        STOP = set("a an the of and or to in on for with at by from into over under this that with".split())
    words = re.sub(r"[^a-z0-9 ]", " ", str(q or "").lower()).split()
    out = []
    for w in words:
        if len(w) > 2 and w not in STOP and w not in out:
            out.append(w)
        if len(out) >= n:
            break
    return " ".join(out) or str(q or "").strip()


def _pexels_id_from_url(url: str) -> str | None:
    """Extract numeric Pexels photo ID from a pexels.com/photo/... URL."""
    m = re.search(r"/photos?/(?:[^/]+-)?(\d+)/?$", url)
    if m:
        return m.group(1)
    m = re.search(r"/photo/(?:[^/]+-)?(\d+)", url)
    return m.group(1) if m else None


def _pixabay_id_from_url(url: str) -> str | None:
    """Extract numeric Pixabay image ID from a pixabay.com/photos/... URL."""
    m = re.search(r"/photos/[^/]+-(\d+)/?$", url)
    return m.group(1) if m else None


def _unsplash_id_from_url(url: str) -> str | None:
    """Extract Unsplash photo ID from unsplash.com/photos/{id} URLs."""
    m = re.search(r"/photos/([A-Za-z0-9_-]+)", url)
    return m.group(1) if m else None


# ---------------------------------------------------------------------------
# Per-provider search functions
# ---------------------------------------------------------------------------

def search_pexels(query: str, n: int, min_width: int) -> list[dict]:
    raw = _nimble_search(f'pexels.com photo {simplify_query(query)}', max_results=n * 3)
    results = []
    seen_ids = set()
    for item in raw:
        url = item.get("url", "")
        if "pexels.com" not in url:
            continue
        photo_id = _pexels_id_from_url(url)
        if not photo_id or photo_id in seen_ids:
            continue
        seen_ids.add(photo_id)
        # Pexels CDN pattern (stable since 2019):
        # ?w=1260 gives ~1260px wide; ?w=2000&h=1333 for near-hero
        w = max(min_width, 1260)
        direct_url = (
            f"https://images.pexels.com/photos/{photo_id}/"
            f"pexels-photo-{photo_id}.jpeg"
            f"?auto=compress&cs=tinysrgb&w={w}"
        )
        results.append({
            "provider": "pexels",
            "direct_url": direct_url,
            "source_page": url,
            "photographer": item.get("author", ""),
            "photographer_url": "",
            "width": w,
            "height": round(w * 0.667),   # landscape 3:2 estimate
            "license": "Pexels License",
            "host_method": "cloudinary",
            "thumb_url": f"https://images.pexels.com/photos/{photo_id}/pexels-photo-{photo_id}.jpeg?auto=compress&cs=tinysrgb&w=420",
            "alt_suggestion": item.get("title", ""),
            "notes": (
                "Found via Nimble web search — verify photographer credit "
                "via Pexels API or photo page before placement. "
                f"Pexels ID: {photo_id}"
            ),
        })
        if len(results) >= n:
            break
    return results


def search_pixabay(query: str, n: int, min_width: int) -> list[dict]:
    raw = _nimble_search(f'pixabay photo {query}', max_results=n * 3)
    results = []
    seen_ids = set()
    for item in raw:
        url = item.get("url", "")
        if "pixabay.com" not in url:
            continue
        img_id = _pixabay_id_from_url(url)
        if not img_id or img_id in seen_ids:
            continue
        seen_ids.add(img_id)
        # Pixabay free-tier cap: largeImageURL ≤ 1280px.
        # Flag if slot needs hero-width (≥1920); caller should use Pexels instead.
        cap_note = ""
        if min_width and min_width > 1280:
            cap_note = " WARNING: Pixabay free-tier caps at 1280px — use Pexels for this hero slot."
        results.append({
            "provider": "pixabay",
            "direct_url": f"https://pixabay.com/get/{img_id}",  # placeholder; real URL needs API
            "source_page": url,
            "photographer": item.get("author", ""),
            "photographer_url": "",
            "width": min(min_width or 1280, 1280),
            "height": round(min(min_width or 1280, 1280) * 0.667),
            "license": "Pixabay Content License",
            "host_method": "cloudinary",
            "max_free_width": 1280,
            "alt_suggestion": item.get("title", ""),
            "notes": (
                "Found via Nimble web search — direct_url is a placeholder; "
                "call Pixabay API with PIXABAY_API_KEY to get real largeImageURL. "
                f"Pixabay ID: {img_id}.{cap_note}"
            ),
        })
        if len(results) >= n:
            break
    return results


def search_unsplash(query: str, n: int, min_width: int) -> list[dict]:
    raw = _nimble_search(f'unsplash photo {query}', max_results=n * 3)
    results = []
    seen_ids = set()
    app = "web-photo-sourcer"
    utm = f"?utm_source={app}&utm_medium=referral"
    for item in raw:
        url = item.get("url", "")
        if "unsplash.com" not in url:
            continue
        photo_id = _unsplash_id_from_url(url)
        if not photo_id or photo_id in seen_ids:
            continue
        seen_ids.add(photo_id)
        w = max(min_width or 1260, 1260)
        # Unsplash hotlink CDN (Imgix) — NEVER rehost per §6 of API Terms
        direct_url = f"https://images.unsplash.com/photo-{photo_id}?auto=format&w={w}&q=80&fit=crop"
        results.append({
            "provider": "unsplash",
            "direct_url": direct_url,
            "source_page": f"https://unsplash.com/photos/{photo_id}{utm}",
            "photographer": item.get("author", ""),
            "photographer_url": f"https://unsplash.com{utm}",
            "width": w,
            "height": round(w * 0.667),
            "license": "Unsplash License (API: hotlink + attribution required)",
            "host_method": "hotlink",
            "download_location": f"https://api.unsplash.com/photos/{photo_id}/download",
            "thumb_url": f"https://images.unsplash.com/photo-{photo_id}?auto=format&w=420&q=70&fit=crop",
            "alt_suggestion": item.get("title", ""),
            "notes": (
                "HOTLINK ONLY — do not upload to Cloudinary. "
                "Ping download_location before placement. "
                "Found via Nimble web search — verify attribution via Unsplash photo page."
            ),
        })
        if len(results) >= n:
            break
    return results


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

PROVIDERS = {
    "pexels": search_pexels,
    "pixabay": search_pixabay,
    "unsplash": search_unsplash,
}


def main() -> None:
    ap = argparse.ArgumentParser(
        description="Photo search via Nimble CLI (fallback for sandbox environments)"
    )
    ap.add_argument("--provider", required=True, choices=list(PROVIDERS),
                    help="pexels | pixabay | unsplash")
    ap.add_argument("--query", required=True, help="Natural-language search query")
    ap.add_argument("--min-width", type=int, default=0,
                    help="Minimum image width in pixels (0 = no filter)")
    ap.add_argument("--n", type=int, default=6, help="Max results to return")
    ap.add_argument("--env-file", default="",
                    help="(unused; kept for API compat with providers.py)")
    args = ap.parse_args()

    fn = PROVIDERS[args.provider]
    results = fn(args.query, args.n, args.min_width)
    json.dump(results, sys.stdout, indent=2)
    print()


if __name__ == "__main__":
    main()
