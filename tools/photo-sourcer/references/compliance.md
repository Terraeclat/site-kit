# Provider compliance — read before the selection pass

The providers differ on the one thing that matters most for a hosted site: **may you download and re-host the image, or must you hotlink it?** That single difference sets the provider priority. Below is what each provider's terms actually require (current as of 2026-06; re-verify if terms change).

## Priority order and why

1. **Pexels** — self-hosting allowed → fits Cloudinary. Best hero resolution. **Primary.**
2. **Pixabay** — self-hosting *required* (hotlinking forbidden) → also fits Cloudinary. Free tier capped at 1280px. **Primary for cards/thumbs, not hero.**
3. **Unsplash** — rehosting *forbidden*; hotlink-only + attribution + download ping. **Fallback only.**
4. **AI generation** (Firefly / Midjourney-paid / Flux) — self-host, no attribution. **Last resort** for slots with no honest stock (hero, specific staged scenes).

## Pexels

- **Hosting:** allowed. Download the chosen `src.original` (or sized variant) and upload to Cloudinary.
- **Attribution (required):** show a prominent link to Pexels somewhere the images are used (e.g. "Photos provided by Pexels"), and credit each photographer where possible ("Photo by {photographer} on Pexels", linked to `photographer_url`). The credits page satisfies both.
- **Rate limit:** 200 requests/hour, 20,000/month by default. Cache results; don't re-query the same thing.
- **Don't:** replicate Pexels' core product (e.g. a wallpaper app), sell unaltered photos, or work around the rate limit.
- API response gives `photographer`, `photographer_url`, `alt`, and `src.{original,large2x,large,...}`.

## Pixabay

- **Hosting:** permanent hotlinking is **not allowed** — you must download to your own server (Cloudinary). This is mandatory, not optional.
- **Attribution:** credit Pixabay where results are shown ("Images from Pixabay"). Photographer credit is courteous; capture `user` + profile URL anyway.
- **Caching:** responses must be cached ~24h; no systematic mass downloads; the API is for real human-curated requests.
- **Rate limit:** 100 requests/60s.
- **Resolution:** default API returns up to `largeImageURL` (max 1280px). `fullHDURL`/`imageURL` (1920px+/original) require approved full API access. So **do not use Pixabay for full-bleed hero slots** unless full access is granted — use Pexels or AI.

## Unsplash (fallback, hotlink-only)

Unsplash's API Terms are legally binding and stricter than the website licence:

- **Hotlink only (§6):** you must embed the image URL the API returns (their CDN/Imgix). **Re-hosting an API image on Cloudinary is a material breach.** So Unsplash picks stay `host_method=hotlink`.
- **Download ping (§6):** each time an Unsplash image is actually used, send a GET to the photo's `links.download_location` (with the access key). The placement script does this; capture `download_location` during selection.
- **Attribution (§9):** every display must credit Unsplash **and** the photographer, linking to the photographer's Unsplash profile. Use UTM params on the links: `?utm_source=<app_name>&utm_medium=referral`.
- **No AI/ML training** use of the content; keys confidential; don't exceed/circumvent quota.
- **Sizing:** append Imgix params to the `urls.raw` value (e.g. `&w=1920&q=80&fm=webp&fit=crop`) to get a sized, modern-format image without re-hosting.
- **Practical guidance:** because hotlinking creates an external dependency (the photo can be removed) and forces per-display attribution, prefer to use Unsplash mainly for *discovery* and keep final placements on Pexels/Pixabay/AI. Only place an Unsplash image when nothing else fits.

## Cross-cutting rules (all providers)

- **Human-in-the-loop, modest volume.** This is a curated one-pass-per-site run with human approval — not an autonomous scraper. Don't do systematic mass downloads; it violates Pixabay's and Unsplash's terms and Pexels' spirit.
- **Cache** API responses within a run; don't repeat identical queries.
- **Keys in env only.** Never persist keys to the repo, inventory, contact sheet, manifest, or any presented file.
- **Commercial-safe only.** No Google Images, no Getty/Shutterstock comps, nothing watermarked or unknown-licence.
