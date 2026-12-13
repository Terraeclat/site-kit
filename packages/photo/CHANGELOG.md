# Changelog
## Unreleased (branch pt-studio, PT V3; not released, version stays 0.3.0)
Library index and sync core (MW V1 s.4-5, PT T19): `photos/studio.json` reader, read-only gallery source (`dev --galleries`, `GET /api/photos/gallery`, `POST /api/photos/gallery/pick` copies one photo into the library), asset hash (sha1, cached in `photos/index/assets.json`), `catalog.json` import, taxonomy file + validator, `untagged.jsonl` queue (60 per batch), `tags-merge` (person edit wins, rejects listed), consent rule for social. Slot ids may carry a version prefix: `<site>/v2/slots/<name>`. New commands: `taxonomy init|check`, `index`, `tags-merge`.
## 0.3.0 (4 Dec 2026)
Photo Studio: stories built from library photos (templates A–D, live canvas render, PNG on approve), team review with personal links (director / viewer / Claude), comments, history, Approve / Needs photo / Reject / Schedule / Mark posted, the shot list (photo requests that return stories to review), Drive folders added and hidden online, Pexels stock (mood only), brand settings, a Claude job queue plus CLI commands, Netlify Blobs storage, and an export.
## 0.2.0 (4 Dec 2026)
Live admin on every site, offline twin with two-way sync, Drive/Instagram/Meta importers, duplicate grouping.
## 0.1.0 (4 Dec 2026)
CloudImage, slots.json checks, never-crop URLs.
