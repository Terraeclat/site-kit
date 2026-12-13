<!-- photo-sourcer reference. Text below is moved VERBATIM from web-photo-sourcer v1.34 (sections: Phase 1 Scan, Phase 2 Selection pass, Resumable & scheduled runs). Load at Steps 1 and 2. v2.0: checkpoints are written by `ps_tools.py state`, and the counting rules (options per slot, widths, duplicates, licence, host method, alt and filename form) are checked by `ps_tools.py check`. -->

### Phase 1 — Scan the repo into an inventory

Run the scanner to enumerate every image slot:

```bash
python scripts/scan_repo.py --repo <repo_path> --out inventory.json --xlsx NOOB_Image_Inventory.xlsx
```

It finds: hardcoded `<img src>`, config-array image fields (`.ts`/`.js`), and CMS frontmatter `image:`/`photo:` fields (`.md`). Each slot row carries: id, page, file, reference type, current image, inferred aspect/width, current alt, and any nearby AI-prompt code comment. **Review the inventory** — merge obvious duplicates, mark slot priority (`HERO` for hero/CTA/team-style slots that get two options), and confirm the intended subject for each. If the user already has a hand-built inventory sheet, use that instead of scanning. **Tip:** a site that *reuses* a handful of images across many pages has few distinct refs — to give each page its own photo, treat each page's slot as distinct in the inventory even if it currently points at a shared file.

### Phase 2 — Selection pass (judgment)

Gather **multiple options per slot** — **2** for normal slots, **4–6** for `HERO`. Don't pre-pick one; the human chooses on the contact sheet. Search each provider in priority order (Pexels → Pixabay → Unsplash → AI; see `references/compliance.md`):

```bash
python scripts/providers.py --provider pexels --query "teak outdoor lounge villa terrace" --min-width 1920 --n 8
```

> If the Phase 0 sandbox guard set `USE_NIMBLE=true`, call `scripts/nimble_providers.py` instead (same arguments and output shape) — gather the same 2 (or 4–6 hero) options per slot. **For variety, pull from more than one provider** (Pexels + Pixabay + Unsplash) so the human has a real choice — especially on thin/weak slots.

Each candidate returns `direct_url`, `thumb_url`, `source_page`, `photographer`, `photographer_url`, `width`/`height`, `provider`, `license`, and (Unsplash) `download_location`. For every slot write into `inventory.json`:

- `priority` (`HERO`/`Med`/`Low`) and `use_count` — how many images the slot actually uses: **1** normally, **3–4** for a multi-photo hero slideshow.
- `options` — the array of gathered candidates (provider, direct_url, thumb_url, source_page, photographer, photographer_url, license, `host_method` = `cloudinary` for Pexels/Pixabay/AI or `hotlink` for Unsplash, source_wxh).
- `selected` — default to the first `use_count` indices; the human adjusts on the contact sheet.
- slot-level `page`, `proposed_filename`, `new_alt`, `notes` (conventions in `references/naming-seo.md`). The `page` value drives the Cloudinary sub-folder at placement.

Rules that protect the run: gather genuinely *different* options (not near-duplicates); commercial-safe licences only; never reuse the same photo across slots; each option must be ≥ the slot's rendered width (Pixabay free tier caps 1280px → Pexels `original` or AI for hero-width); keep the set coherent per the config's brand look.

## Resumable & scheduled runs (state + idempotency)

The selection pass is long, so make every slot atomic and saveable:

- **State** lives in `state.json` in the working dir: `{filled:[slot_ids], total, updated}`. **Checkpoint after EVERY slot** (rewrite `inventory.json` + `state.json`). Never batch saves — a context-limit hit can't be recovered.
- **Idempotency.** A re-run reads `state.json` and resumes from the first unfilled slot; a finished run writes a `DONE` marker so any later run exits in seconds. Cloudinary uploads use a fixed public ID with `overwrite=True`, so re-placement never duplicates.
- **Scheduling.** For a multi-time retry chain, one task with a recurring cron + the `DONE` check is enough — completed fires no-op. (A single `fireAt` only fires once; prefer one cron over many one-off tasks so the user approves once.) Delete the task once the contact sheet is approved.
- A free-text "recovery note" file is **not** a reliable resume mechanism — rely on the structured `state.json`.
