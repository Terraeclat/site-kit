<!-- photo-sourcer reference. Text below is moved VERBATIM from web-photo-sourcer v1.34 (sections: Error handling, Reference files, Scripts). SKILL.md carries the same table and script list in short form. -->

## Error handling

| Failure | Action |
|---|---|
| Write fails (permission) | Fall back to a versioned filename; report which path was used; never overwrite a good file with empty content. |
| Cloudinary SDK blocked (sandbox HTTPS) | Place via the Cloudinary MCP connector (`upload-asset`, same public_id + overwrite + invalidate); build manifest/credits from the returned URLs. |
| Provider API error / rate limit | Log it, fall back to the next provider, continue — don't crash the run. |
| No results for a slot | Log "0 results"; broaden the query or use the AI fallback; else leave unfilled with a note. Mark Recycle for a re-search pass. |
| Provider exhausted on keywords | recycle.py flags it; advance to the next provider or change keywords. |
| Slot already filled (re-run) | Skip silently — idempotent. |
| Usage ≤10% remaining | Hard stop right after saving the checkpoint; post progress. |
| Tool approval pending mid-run | Wait, don't retry; message the user. Step 0 should have pre-empted this. |

## Reference files

- `references/compliance.md` — the binding per-provider rules (Pexels / Pixabay / Unsplash). Read before Phase 2.
- `references/naming-seo.md` — filename + alt-text conventions, brand-look checklist.

## Scripts

- `scan_repo.py` — repo → inventory.json (+ xlsx); `--merge` runs the **Pass 2 rescan** (is_new / text_changed / removed, keeps reviewer data, writes merge report + refreshes the lock).
- `providers.py` / `nimble_providers.py` — provider search (direct API / Nimble CLI); same CLI + output shape.
- `contact_sheet.py` — inventory (+ manifest) → interactive contact-sheet HTML (localStorage, status/filter, recycle controls, search links, copy-URL, dup check; exports selections.json + recycle.json).
- `place_images.py` — selections → Cloudinary upload (public_id `<prefix>/<page>/<stem>`) + manifest.json + credits.json; `--emit-credits-md`.
- `recycle.py` — recycle.json (unified) → re-search recycle/keyword slots, apply plain selection/URL/manual changes (→ `selections_from_changes.json`), append/replace options, exhaustion detection, regen sheet.
- `keywords.py` — shared `derive_keywords()` (heading+alt+copy → phrase + synonym variants, reusing the v1.13 engine); used by rescan suggestions.
- `slotlock.py` — read/write the committed `image-slots.lock.json` baseline (match_key + text_hash); shared by `scan_repo.py` and `place_images.py`.
- `check_image_slots.mjs` — pure-Node advisory diff for Netlify / pre-push (`npm run images:check`); prints new/changed/removed, **always exits 0**.
