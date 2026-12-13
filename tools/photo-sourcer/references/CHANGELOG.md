# photo-sourcer — changelog

- **v2.2-dev (2026-12-14, PT V2s, branch pt-studio, not installed):** config schema 2.07: optional `studio` block (enabled, slots_file, state_file, gallery_dirs, catalog_file, taxonomy_file, tagger, version_prefix); settings page Studio panel (copy/download `studio.json`, Save also writes `studio-<name>.json` into the run folder when enabled); `scripts/studio_json.py` emitter; unit tests. Old 2.06 configs stay valid (block defaults to disabled).
- **v2.1 (2026-12-14, PT T16, written, not installed):** SKILL.md points `S` and the references to `site-kit/tools/photo-sourcer/` (branch pt-restructure, commit b68fa17, md5-identical to the v2.1-staging scripts); rule 18 (run folder and storage-key convention). Scripts unchanged from v2.1-staging.
- **v2.1-staging (2026-12-13, PT sprint, not yet a saved skill version):** found that v2.0 had been built from the v1.34 scripts, so `contact_sheet.py` (v1.33), `scan_repo.py` (no JSON content, no --config) and `catalog.py` were older than the v2.19 line that built the live Noob/MyTrip sheets (C2.17). Staging now carries the v2.19 versions of those three (the v1.34 copies are unchanged in `26STU/archive/old-skills/web-photo-sourcer-v1.34/`), with PT fixes: sheet C2.18 (no Noob default URL; live URL, storage key and catalog read from the run config; settings link points to 26STU/Web/photo-sourcer), scan regen keeps `storage_key` from config and finds catalog.json in the project library first. `settings.html` v2.27 and `ensure_env.py` restored (no personal paths; base folders kept in the browser). `ps_tools.py preflight`: --workdir optional (default config workspace_dir, else photos/runs/<site>-<version>), warns on .bak files in a live run, missing library or extra libraries, and runs outside photos/runs. `config.example.json` rewritten for the PT layout. Plan: `26PTU/PT-Photo-Tool/outputs/spec/2026-12-06_F_plan_photo-tool-restructure-and-skill-tool-classification.md`.

- **v2.0 (2026-11-17):** converted to the 26STU method and renamed `photo-sourcer` (was `web-photo-sourcer`). SKILL.md now holds only the procedure; the phase text, the search standard, error table and all version notes moved verbatim to `references/`. All eleven bundled scripts, `requirements.txt`, `GUIDE.md`, `config.example.json`, `compliance.md` and `naming-seo.md` were copied unchanged. New helper `scripts/ps_tools.py` does the preflight checks, the per-slot checkpoint, the inventory checks, the status fold-back, the Pexels link filter for the search cache, the connector upload plan plus manifest and credits build, and the credits-page check that the model used to do by hand. No change to what a run does.
- **Note carried from the v1.34 file (2026-11-16):** "Description shortened to the 26STU 400-character budget on 2026-11-16. The procedure below is unchanged. Not yet converted to 26STU (old method: reads files directly)." Superseded by v2.0.
- v1.0 to v1.7: no notes were kept in the v1.34 file.

Everything below is the v1.8 to v1.34 history, moved verbatim.

## v1.8 changes (full human guide: `web-photo-sourcer_GUIDE.md`)
- **Contact sheet**: recycle reasons "try again" (auto on Recycle) + "new keywords" (auto on keyword edit); recycle providers default **Pexels+Pixabay** (Unsplash manual opt-in); **recycle count ↻N** (resets to 0 when keywords change — a fresh start); **warning** at count ≥3 or Unsplash (change keywords / shoot manual); **Updated** + **Recent** filters with counts + **Mark reviewed**; **Copy status** header button; **unified `recycle.json`** export (every Updated slot — recycles AND plain option/URL/manual changes); bigger slide-order box.
- **recycle.py**: Pixabay auto-added to empty/Pexels-only entries; researches only recycle-intent entries; plain changes → `selections_from_changes.json`; carries `recycle_count` + `recommend_new_keywords`.
- **Sharing**: the sheet HTML is self-contained — a reviewer needs only `contact-sheet.html` (+ a `manual-photos/` drop folder + `README-FIRST.md`); they export `selections.json`/`recycle.json` and send back. See the `contact-sheet-share/` package.
- **Deferred to v1.8 Pass 2**: hero redesign (8 options / 4 keyword fields), nested keyword groups, Gallery window, repo rescan, auto-keyword-from-repo.

## v1.9 changes
- **One sheet**: after a recycle run, regenerate the SAME `contact-sheet.html`. Each slot reflects its outcome — **updated** (fresh options shown, old ones moved to the Gallery, flagged Updated/Recent) or **failed** (badge + **Failed** filter → change the keywords).
- **recycle.py archive model** (default `--mode archive`): a successful re-search moves old `options` → `archived_options` (tagged with the keywords that found them) and shows the new set; a search that finds nothing sets `recycle_status:"failed"`. `--mode append` keeps both. Report + stdout list `updated`/`failed` slots.
- **Gallery** (▦ header button, new window): every option ever displayed across all slots — current AND archived — with source link, copy-URL, the keywords that found it, and its slot tag. Nothing is lost on recycle.
- **Failed filter** + per-slot badges; `recycle_status` carried in the inventory so the sheet renders the outcome.
- **Still open (Pass 2 remainder)**: hero redesign (8 options / 4 keyword fields), nested keyword groups, repo rescan (merge without losing work), auto-keyword-from-repo.

## v1.10 changes
- **Nested keyword groups**: a slot's options sit under keyword *sets*, each a labelled sub-block with its own keyword field + scan links. Options stay a flat list (each tagged `group`); the slot carries `keyword_groups[]`. Normal slots: 1 set + a **＋ keyword set** button for a 2nd (can stay blank). Export fills `keyword_groups`.
- **Hero redesign**: hero slots render **4 keyword sets (one per slide)**, up to 8 options, pick 4, bigger slide-order box.
- **recycle.py**: searches EACH keyword set and tags new photos with their group; exhaustion reported per (group, provider).
- **Still open (next cycles)**: repo rescan (merge no-loss), then auto-keyword-from-repo.

## v1.11 changes
- **Status persists across regenerated sheets**: the localStorage key is now a stable md5 of the slot set (was Python's per-run `hash()` → new key every file → lost state). Each slot also renders `status` + `recycle_count` from the inventory (data-status / data-rc), so saved status survives a fresh browser too.
- **💾 Save status** button → `status.json` ([{slot_id,status,recycle_count,recycle_status,keyword_groups}]); fold it back into the inventory so the next regen shows it.
- **Recycle count** shows the inventory value (max with local on edit).
- **Gallery**: current/archived filter buttons + per-image delete (persists in-browser).

## v1.12 changes
- **Hero = 1 keyword phrase per slide, pick 1 of 4 options per slide** (radio per slide; slide order = slide number). Up to 4×4 options.
- **Slide defaulting**: a blank slide keyword — or a slide whose search finds nothing — falls back to **slide-1 keywords**; recycle.py records it in `groups_defaulted` and the sheet shows a **"defaulted to slide 1"** tag.
- Non-hero option grids align **4-per-row** on wide screens (per-set keyword field sits in the header, so alignment is fine).
- **Mobile/small-screen warning** banner (best viewed on Chrome, laptop/PC).

## v1.13 changes
- **Automatic synonym retry** in recycle.py: when a keyword set finds nothing, it rewrites with a brand/domain **SYNONYMS** map (hospital→clinic, factory→workshop, installation→furnished interior, …) and retries before defaulting/failing. Substitutions logged in `keyword_substitutions`; `--no-synonyms` disables it; per-site additions via `config.synonyms`.
- **Credits timing (decided)**: enrich photographer names + build `/credits` **after upload**, for the placed/live images only — not at sourcing (avoids fetching names for discarded options). `place_images.py` builds the ledger from the chosen photo at placement; the credits page is finalised once the Cloudinary sync is done.

## v1.14 changes
- **Hero = pick any 4 from any slide** (checkboxes capped at 4 + the slide-order # box; 2 from one slide is fine). The 4 per-slide keyword fields remain for search. Saved picks pre-render checked + numbered (slide order = position in `selected`).
- **Per-slide recycle**: each hero slide has a "↻ recycle slide" toggle → only ticked slides export in `recycle_groups`, and recycle.py re-searches just those (archives only those slides' old options; the rest are untouched). Null/absent = re-search all (normal slots).

## v1.15 changes
- **Live-site link** beside the CURRENT strip on every slot: a "↗ on noobdistrict.com/<path>" link (opens in a new tab) to the page where that placement appears. One link per slot (hero = one, not per slide). Page→path map in `contact_sheet.py`; base URL via `--site-url` (default https://noobdistrict.com).

## v1.16 changes
- **Gallery LIVE tag**: options currently placed live (matched to the manifest by Pexels photo-id) get a gold **LIVE** tag in addition to the current tag. Filters are now **multi-select** toggles — Current / Live / Archived (all on by default), so you can view any combination.

## v1.17 changes
- **Section-anchor live links**: the ↗ live link now resolves to the specific section/sub-page where known — services page-heroes → `/services/<sub>`, About story/team → `/about#story` / `#team` — else page-level.
- **Status pop-up window** (📋): a colour-coded table (matches the sheet's status colours) with a **Refresh** button and **Copy (for Excel)**; the header "Copy status" button stays for now.
- **Folder-picker exports**: selections/recycle/status downloads use the browser's Save-File picker (showSaveFilePicker) so you can browse to the target folder; falls back to the default download folder on unsupported browsers.

## v1.18 changes
- **Phase 4 hero wiring rewritten — merge, never clobber** (from the Cloudinary/Hero brief). Placement writes **only** each `hero.slides[]` entry's `{image: "<bare public id>", alt, order}`, matched by `order`/stem so a re-run swaps the photo in place and **leaves `hero.default`, `timing`, and all per-slide formatting (textPosition/textTheme/textColor/overlay/link/text/CTAs) untouched**. Hero *formatting* stays in the CMS, not the skill.
- **Reuse the repo's Cloudinary helpers, write bare public ids.** Component slots → `<CloudImage>`/`cld()` (always emit `f_auto,q_auto` + srcset per Cloudinary's `/w_,f_auto,q_auto/` optimisation guidance); CMS `image:` fields the component resolves → bare `noob/<page>/<stem>` id, not a full URL (swap-safe; component owns sizing). Full delivery URL only where no helper exists.
- **Per-page image assignment** called out as a placement step (pages still showing reused home images get their own public id, driver = `manifest.json`).
- **Optional legibility-hint bridge** documented: the contact sheet may pass through a per-slide `overlay` (0–100) or `textPosition` for busy photos — written as image-legibility hints, never as hero design. Per-image `gravity`/`crop` is a website-side `Hero.astro` change first.

## v1.19 changes (Pass 2 — repo rescan & drift advisory)
- **`scan_repo.py --merge`**: rescan a changed repo and merge into the curated inventory without losing reviewer data — flags `is_new` (stable `ADD-` id), `text_changed` (before/after + suggested keywords, image untouched), `removed` (kept, Cloudinary asset retained); writes a merge report and refreshes the lock. Matching by file+ref_type+occurrence (fallbacks: file+image, loose).
- **`image-slots.lock.json`** committed baseline (`slotlock.py`): per-slot text_hash + placed public id. Written post-placement by `place_images.py --lock` and by the rescan.
- **`check_image_slots.mjs`** (pure Node, no deps): `npm run images:check` advisory for Netlify (non-failing, always exit 0) + optional pre-push hook; mirrors the Python scan exactly (identical keys + hashes).
- **`keywords.py` `derive_keywords()`**: shared keyword suggestions from heading+alt+nearby copy, reusing the v1.13 synonym engine (new-slot, copy-changed, recycle).
- **Contact sheet**: New / Changed / Removed filters + badges, dimmed removed slots, and a “＋ use «suggested keywords»” chip that fills the keyword box. `contact_sheet.build()` is now importable so the rescan can regenerate the sheet.
- Locked decisions honoured: committed lock baseline (not a full-site text file); keyword source = heading+alt+copy/prompt; drift surfaced in 3 places; copy changes flag+suggest only; all manual/advisory, never blocking a deploy.

## v1.20 changes (standardised recycle search on the Nimble MCP)
- **Search standardised on the Nimble MCP** (the CLI path is dead in the sandbox). `nimble_providers.py` gains an MCP-fed **cache mode** (`load_nimble_cache`/`dump_misses`; serves agent-fetched results keyed by the exact query, records un-cached Pexels queries as misses) + **`simplify_query()`** (6-word core-keyword shaping so Nimble returns individual `/photo/` results, not SERP/category pages). Pexels-only on the MCP path.
- **`recycle.py`**: `--nimble-cache`, `--misses`, and `--enumerate-queries` (lists the exact queries with no search/mutation) so the recycle search is deterministic, with the v1.13 **synonym alternatives** preserved as the automatic fallback.
- **SKILL.md** documents the standard (enumerate → cache → run → synonym round), the "follow the standard before improvising" rule, the Pexels-only note, and the **don't-re-run-on-an-applied-inventory** gotcha.

## v1.21 changes (contact-sheet UX + team-hero fix + perception keyword rule)
- **Team-hero fix**: hero behaviour keys on `use_count>1`, not `priority=='HERO'` — team headshots (A-04/05/06) no longer render as multi-pick hero.
- **Refreshed vs Edited split**: the status filter 'Updated' is renamed **Refreshed** (recycle found new options); a user's own changes are now a separate **Edited** state (own filter + per-card purple tag), no longer conflated. recycle.json export now keys on Edited.
- **Per-placement controls**: always-visible **↺ Reset** (undo this slot to its original state — live image + exports unaffected), a **current-status tag**, and the **Edited** tag.
- **Post-recycle**: refreshed slots no longer show the Recycle button highlighted (fresh selection round).
- **Manual auto-select** when a file is browsed or a URL pasted; pasted **Google Drive share links auto-convert** to a direct image URL (`driveDirect`).
- **2nd keyword set is a toggle** — click '＋ keyword set' again to remove one added by mistake; Reset also collapses a blank 2nd set.
- **Perception keyword rule** applied: keywords with artisan/carving/workshop/etc. regenerated toward modern-factory framing (machine close-ups, no location-revealing background); affected slots added to recycle.json (keyword change ⇒ recycle, regardless of status).

## v1.22 changes (loop fix + header/placement cleanup)
- **Generation-stamp loop fix**: each regenerated sheet carries a `GEN_ID`; when localStorage is from an older generation the sheet resets to a **fresh selection round** — no stale status-button highlights, `edited`=0, previous status shown only as a coloured **label**. Reopening the *same* sheet still resumes where you left off. Fixes the "Recycle button still highlighted after a recycle" bug.
- **Status label decoupled from buttons**: the per-card label shows the previous/current status (colour-coded); the Undecided/Done/Recycle/Manual buttons stay unselected until you click one; Reset returns the label to the previous status with buttons unselected.
- **Counts reordered**: `N edited | **Selection:** undecided · done · recycle · manual | **Recycled:** refreshed · failed`. Removed `recent` (it was just refreshed+failed) and the Mark-reviewed button.
- **Header cleanup**: removed Copy-status and Check-duplicates buttons; renamed Status-window → **Status** (placed after Save status); **Save status** + a **duplicate indicator** now live inside the Status window; duplicates are surfaced as a copyable list on export.
- **Placement cleanup**: removed the recycle **reason** dropdown, the per-placement **source** checkboxes (recycle source is now global — `GLOBAL_SOURCES`, editable via the coming Keyword-rules popup), and the **notes** field — freeing space.
- Sheet version now displays dynamically (`SHEET_VERSION`).

## v1.23 changes (global keyword-rules popup)
- **⚙ Keyword rules** popup (header): an editable global rules block (avoid: / replace-with: / append:) encoding the modern-factory perception rule (strip hut/shed/family/small-workshop/artisan/carving wording → modern furniture factory + machine framing; never reveal a rural location).
- **Three actions, in order**: **No Action** (save rules + recycle source), **Recycle** (regenerate every matching slot's keywords via the rules, mark them Recycle, and export recycle.json), **Rescan Website** (export `rescan-request.json` for the admin to run `scan_repo.py --merge` applying the rules).
- **Global recycle source** checkboxes (Pexels/Pixabay/Unsplash/Manual-Drive) replace the per-placement source and are written into recycle.json; persist across sheet generations.
- **Keyword change ⇒ recycle** is enforced: any rule-driven keyword change flips the slot to Recycle so it's in the next export.
- `applyRules` also **strengthens weak factory queries** (e.g. H-02 'factory floor' → adds 'modern factory production line') so failed/hut-type results get better keywords automatically instead of guesswork.

## v1.24 changes (Gallery dedup)
- **Gallery stores one copy of each photo.** `gallery_items` now dedups by photo id/URL, keeping the highest-priority appearance (live > current > archived) and listing every slot a shared photo appears in (e.g. "P-01, H-09"). 236 raw entries → 227 unique on the Noob set.

## v1.25 changes (reusable photo-catalogue source)
- New **`scripts/catalog.py`** — turn any folder of photos (synced to Drive) into a searchable source. `scaffold` (folder→catalog.json), vision **enrich** against a controlled taxonomy, and **match** (weighted keyword-phrase scoring with light synonyms). Reusable for any catalogue; nothing brand-specific hard-coded.
- Validated on the Seken Living 2020 catalogue (107 photos scaffolded, 5 vision-enriched as the sample): `teak outdoor dining set`→dining set 0.92, `outdoor bar stools`→bar set 0.89, `rattan pendant light`→no match. Entries carry a `quality.rule_flag` when the background breaks the modern-factory/clean-location rule.
- Design + reusable process documented in `PHOTO_CATALOGUE_SYSTEM.md`. Remaining: enrich the other 102 (batchable/scheduled), resolve Drive URLs, and wire `search_manual()` + the Custom ↗ scan link into the recycle search.

## v1.26 changes (placement labels + header source + filter/keyword-set cleanup)
- **Placements show page + section**: a page badge (Home/About/Products/Projects…) plus the readable section ("Team photo — Eric van Loon · pick 1") instead of the bare slot ID — fixes the **team headshots showing "HERO · Pick 1"**.
- **Removed the New / Changed / Removed filters** (a user's change is the **Edited** state).
- **2nd keyword set** now has an explicit **✕ remove** (collapses + clears it); Reset also collapses a blank one.
- **Global recycle-source checkboxes** (Pexels / Pixabay / Unsplash / Manual) added to the **main header** (mirrors ⚙ Keyword rules), feeding recycle.json and persisting.
- Deferred to next: hero **per-position** single-slide replace (pick 1 + order N → only hero_01-N), and a header **search / dropdown placement navigator** by readable page/section.

## v1.27 changes (hero per-position + placement navigator)
- **Hero per-position replace**: pick a single image and set its slide # (1–4) and only that slide is placed. `gather` emits `hero_slots:{option_index:slide}`; `place_images` places at `hero_01-<slide>` and uploads only the chosen slide(s) (verified: pick 1 at order 3 → only `noob/home/hero_01-3`). Combined with changed-only upload, you can swap one hero image without touching the rest.
- **Header placement navigator**: a **Jump to page** dropdown (Hero, Home, Products, Services, About, Sustainability, Projects, Blog, **Team**) that scrolls to a page's first placement, plus a **search** box that filters placements by id / page / section / keywords. Built from the slots so it refreshes on every rescan; team headshots appear under both **About** and **Team** (`data-page` + `data-team`).

## v1.28 changes (montage enrichment + Seken catalogue complete)
- New **`scripts/montage.py`** — labelled thumbnail grid so an agent vision-tags ~16 photos per image read (the catalogue's 107 photos took ≈7 reads, not 107). Reusable for any catalogue.
- **Seken Living 2020 catalogue fully enriched (107/107)** in `seken_catalog.json`; coverage across all site categories; match validated. See PHOTO_CATALOGUE_SYSTEM.md.
- Remaining catalogue wiring (next): Drive URLs + `search_manual()` provider + Custom ↗ scan link.

## v1.29 changes (catalogue as a live source — "adding photos from the catalogue")
- **Manual source wired into recycle**: when **Manual** is ticked (header / ⚙ Keyword rules), the recycle search calls `catalog.as_options()` and adds matching catalogue photos as options (with embedded thumbnails), alongside or instead of stock. Dedup-safe by catalogue id; people/rural-flagged photos excluded by default.
- **Manual ↗ scan link** on every placement — opens a popup of the catalogue filtered to that slot's keywords; **＋ use** drops a photo straight into a free option slot (marks it manual). The whole catalogue (107 thumbs) is embedded so it works offline in the shared sheet.
- **`catalog.py`**: `thumbs` (embed ~130px data-URI thumbnails) + `as_options` + `options` CLI. `seken_catalog.json` now carries thumbnails.
- **Placement**: catalogue picks upload from the local catalogue folder — `place_images` resolves a catalogue filename via `catalog_base` (config), provider tagged `own` (no stock credit). `config.json` gains `catalog` + `catalog_base`.
- Validated: Manual recycle on a pendant slot → 6 rattan pendants; on a dining slot → dining sets; catalogue filename resolves for placement.

## v1.30 changes (Manual ↗ catalogue popup — keyword filtering + version fix)
- **Manual ↗ popup now ranks by the slot's keywords** instead of dumping all 107 thumbnails. `openCatalog` ports `catalog.py`'s weighted scoring to the browser: strong (tags/type/materials/category)=3, mid (primary/setting)=2, desc=1, normalised by query length, with the same SYNONYMS expansion — verified byte-for-byte parity with the server-side `match()` across pendant/dining/bar/basket/factory queries. Each result shows a match-% and is sorted best-first.
- **No-match = explicit empty state**, not the full catalogue: a "No catalogue photos match «keywords»" message with a **Show all N** button (the full set is one click away, never the silent default).
- **Embed change**: `contact_sheet.py` now embeds per-photo `strong`/`mid`/`desc` token arrays (SYN pre-applied) + the `CAT_SYN` map, replacing the old flat `terms` string.
- **SHEET_VERSION bumped 1.24 → 1.30** (it had been stale since v1.24, so every sheet since mis-displayed its version). The header `<h1>`/`<title>` now show the real build.

## v1.31 changes (catalogue recycle hardening + thumbnail quality)
- **Keyword-rules scope gate (`only-apply-to:` / `except:`)**: the modern-factory perception rules now fire ONLY on keywords containing a process/people/location trigger (factory, worker, inspection, sourcing, port, shipping, interior, hotel, building…). **Product shots, product close-ups and model/portrait shots are left untouched** (fixes "modern factory production line" being appended to every product keyword). The scope is editable in the ⚙ Keyword-rules popup, with a **↺ Reset to defaults** button; if a saved ruleset omits `only-apply-to:`, a built-in default scope still applies so products stay protected. SHEET_VERSION → 1.31.
- **Recycle regen passthrough**: `recycle.py --regen-sheet` now forwards `--catalog`, `--site-url`, and a new `--storage-key`, so a regenerated sheet keeps the Manual ↗ catalogue popup populated and preserves the reviewer's localStorage picks (previously the popup went empty + state reset after a catalogue recycle).
- **Catalogue thumbnails** bumped from 130px/q58 to **240px/q78** (`catalog.py make_thumb`/`add_thumbs` defaults) for easier selection. NOTE: recycled sheets embed each catalogue thumb per option/gallery occurrence, so very option-heavy sheets get large — dedup-by-id is the logged next step to allow 300px without bloat.
- **Catalogue-match note (validated on the Seken 2020 set)**: the normalised %-match is suppressed when web-only perception framing ("modern factory production line") is appended to catalogue queries, and the product-only catalogue cannot serve process/people/logistics slots. For `source=manual/catalogue`, match on core subject keywords only and route process slots to web stock.

## v1.32 changes (keyword-rules engine: strip vs reframe, facility append, exclusion monitor)
- **strip vs reframe split.** `strip:` removes location-revealing words (hut, shed, village, family, small workshop, artisan…) and adds the modern-factory context. **`reframe:`** KEEPS factory-compatible actions/styles (carving, hand-carving, carpenter, woodworker, sanding, handmade, rustic, traditional, weaving, joinery) and wraps them via a **`reframe-with: {term} in a modern furniture factory`** wildcard — e.g. "Sanding" → "Sanding in a modern furniture factory". Reframe applies once (longest match) so multi-term phrases don't repeat the context. (`avoid:`/`replace-with:` still accepted as aliases for `strip:`/`strip-with:`.)
- **Facility append.** Ports/shipping/containers/cargo/dock/warehouse/logistics/interiors/showrooms are real triggers but aren't factories, so they get a neutral **`facility-append: modern facility`** instead of "modern factory production line". Production/worker/QC queries still get the factory line.
- **Scope tweaks.** `only-apply-to` adds **showroom**; **hotel & resort removed** (hotel/resort rooms can legitimately be modern OR traditional-styled — don't force modern). reframe/strip terms are themselves in-scope triggers (so "Sanding" alone is eligible). Product shots, close-ups and model/portrait shots remain untouched.
- **Exclusion monitor — `🔍 Preview effect`** button in the ⚙ Keyword-rules popup: lists every keyword with its **action** (transformed / excluded / in-scope-no-change) and the **reason** (which strip/reframe/append fired, or why it was excluded), before→after, with transformed/excluded counts and Copy-TSV. Answers "how do the global keywords affect recycle results / why was this excluded".
- SHEET_VERSION → 1.32.

## v1.33 changes (fix: keyword-rules popup buttons)
- **Fixed the ⚙ Keyword-rules popup** — the Preview handler had embedded a nested `<script>` with deeply escaped quotes inside the popup's own inline script, corrupting it so the page showed raw HTML and **none of the buttons worked** (Reset / Preview / No Action / Recycle / Rescan). The popup now writes **no inline script at all**: handlers are attached from the parent window (same-origin), and `🔍 Preview effect` renders its report window without any nested script. Verified all five buttons fire (DOM-mocked).

## v1.34 changes (catalogue → Cloudinary via Google Drive URL — confirmed method)
- **Manual/catalogue images upload to Cloudinary through their Google Drive URL, NOT base64 or `file://`.** Confirmed end-to-end in the Cowork sandbox (HTTPS blocked): the bundled `place_images.py` SDK upload can't reach Cloudinary, and the Cloudinary MCP connector rejects `file://` local paths. Working route: Drive connector `search_files` (by filename) → `upload-asset` with `file = https://drive.usercontent.google.com/download?id=<FILE_ID>&export=download&confirm=t`, `public_id = <prefix>/<page>/<stem>`, `overwrite: true`, `invalidate: true`.
- **Only that URL form works.** `https://drive.google.com/uc?export=download&id=<ID>` and `https://lh3.googleusercontent.com/d/<ID>` both return Drive's HTML sign-in/scan page → Cloudinary errors `Resource not found … HTML response`. Use the `drive.usercontent.google.com/download…&confirm=t` form.
- **Prerequisite: the catalogue folder must be shared *Anyone-with-link → Viewer*.** Inherited folder sharing is enough; note the per-file `get_file_permissions` may still show owner-only (not conclusive). Without the share, every Drive URL fails as above.
- **`invalidate: true` is mandatory.** The live hero URL is versionless (`…/f_auto,q_auto,…/noob/home/hero_01-<slide>`); overwrite alone leaves the CDN serving the stale derivative — the root cause of "I swapped the image but the live site didn't change" (clearing the browser cache only appeared to fix it). With `invalidate` the live image refreshes on its own, no manual cache-clear.
- **Never use base64 data-URIs for this** — an inline multi-MB string can stall the turn for many minutes and forces a pixelated low-res image to keep the request small. The Drive URL delivers full resolution with no payload in-context.
- Local runs (`place_images.py`, HTTPS open) still use the SDK + `catalog_base` local-file path; the Drive-URL route is specifically the Cowork-sandbox path. This resolves the "resolve Drive URLs" item left open since v1.28–v1.30.

## v2.0.1 (2026-11-17)
- providers.py `_get` now sends a browser User-Agent: Pexels/Pixabay behind Cloudflare returned HTTP 403 (error 1010) to urllib's default UA (found on the first HEKP run).
