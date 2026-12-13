<!-- photo-sourcer reference. Text below is moved VERBATIM from web-photo-sourcer v1.34 (sections: Phase 3 Contact sheet, Intervention model). Load at Step 3. The reviewer's own guide is GUIDE.md in the skill folder. -->

### Phase 3 — Contact sheet → one human approval

```bash
python scripts/contact_sheet.py --inventory inventory.json --manifest manifest.json --out contact-sheet.html
# --manifest (optional) adds a CURRENT live image per slot once placement has run
# --storage-key "<id>" (optional) pins the localStorage key; default derives from the slot set
```

The contact sheet shows **every option** per slot as a selectable thumbnail (provider/licence/photographer badges). **v1.7 client-side features (no server, all in the browser):**

- **Choices persist in `localStorage`** — picks, slide order, manual URLs, notes, status, keywords, and recycle settings auto-save, so closing/reopening the HTML keeps your work (no more one-session marathons). Browsed local files (data URIs) persist best-effort and are skipped only if they exceed the storage quota; "Reset all" clears the saved state for this worklist.
- **Per-slot status toggle** — *Undecided / Done / Recycle / Manual* (saved; does **not** affect export). The header **filters** by status with **live counts**.
- **Recycle controls** (shown when status = Recycle): a **reason** (off-topic / poor quality / wrong style / low-res / duplicate), a **new-keywords** field, and **provider** checkboxes (Pexels / Pixabay / Unsplash).
- **Per-platform search links** — open a Pexels/Pixabay/Unsplash search for the slot's keywords in a new tab, for a fast manual scan when stock is thin.
- **Copy-URL per option** — grab a good photo's direct URL to paste into another slot's URL field.
- **Duplicate check** — warns (on demand and at export) if one image is used in 2+ slots, listing where.

**Every option is a checkbox** (deselectable, capped at the slot's `use_count` — single slots switch on a new tick, the hero takes 3–4 of its 6) with its own **Browse** button (embeds a local file as a data URI with live preview) or URL field. Manual-only slots like team **headshots** render as 2 empty cards — just Browse your image in. The reviewer's picks **Export** to `selections.json`; slots marked **Recycle** **Export** to `recycle.json` (Phase 5). Hand the user this one batched review and **stop for approval**. It is fully re-runnable: re-open the sheet, change picks, re-export, re-place any time — Cloudinary overwrites, so swaps reapply without duplicates. Own/manual images upload like any self-hosted image and need **no attribution**. `selections.json` carries `selected:[option_index]` + `manual:[{option_index, src}]`. For bulk custom photography, drop files in the `manual_base` folder and reference by filename; pass `--manual-base` to `place_images.py` as that folder mapped into the run environment.

## Intervention model (summary)

Auto-source **2 options per slot (4–6 for the hero)** → one batched contact-sheet review where the user picks, sets each slot's **status** (Undecided/Done/Recycle/Manual), and flags weak slots for **Recycle** → auto-place the chosen set → **recycle pass** re-searches the flagged slots → re-review/re-place. The sheet is re-runnable and **remembers state in the browser**, so a review can span sessions. Genuinely personal slots (real team headshots) are flagged for the user to supply, not stock-filled.
