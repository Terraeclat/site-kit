<!-- photo-sourcer reference. Text below is moved VERBATIM from web-photo-sourcer v1.34 (section: Phase 6 Pass 2, repo rescan and copy-drift advisory). Load at Step 6. -->

### Phase 6 — Pass 2: repo rescan & copy-drift advisory (manual, advisory)

When the site changes after a placement (page/section added, a heading or alt edited, a slot removed), **rescan** to reconcile the inventory without losing any reviewer data. Five rules are fixed:

1. **Baseline = a committed `image-slots.lock.json`** in the site repo (per-slot `text_hash` + placed `image` + minimal fields) — not a full-site text file.
2. A slot's keyword-source text = **section heading + alt + nearby copy / AI-prompt** (`scripts/keywords.py` → `derive_keywords`, reusing the v1.13 synonym engine). For drift detection the `text_hash` is over heading+alt (stable; nearby copy still feeds the suggestion text).
3. Drift is surfaced in **three places**: the rescan merge report, a **non-failing Netlify advisory** (`npm run images:check` → `scripts/check_image_slots.mjs`, always exit 0), and an optional local pre-push hook.
4. Copy changes **flag + suggest** keywords for human review — never auto-search or auto-place.
5. Everything is **manual / advisory** — nothing blocks a deploy, nothing runs on a schedule.

```bash
# rescan: merge a fresh scan into the curated inventory (keeps all reviewer data)
python scripts/scan_repo.py --repo /path/to/site --merge inventory.json \
    --out inventory.merged.json --report merge_report.json \
    --lock image-slots.lock.json --regen-sheet contact-sheet.html --manifest manifest.json
```

Matching is by a stable key (file + ref_type + per-file occurrence; falls back to file+image, then loose). Each surviving slot keeps its options/selected/status/recycle state (only structural fields refresh). A slot whose surrounding copy changed gets `text_changed` + `suggested_keywords` — **its image is untouched until the human acts**. A brand-new slot gets `is_new`, a stable `ADD-xxxxxx` id, and suggested keywords. A slot gone from the repo gets `removed:true` — **kept, not deleted; its Cloudinary asset is retained** so the human decides. The contact sheet gains **New / Changed / Removed** filters + badges and a **“＋ use «suggested»”** chip that fills the keyword box. `place_images.py --lock image-slots.lock.json` refreshes the baseline after every placement, and `check_image_slots.mjs` mirrors the Python scan exactly (identical match keys + hashes) so CI needs no Python.

---
