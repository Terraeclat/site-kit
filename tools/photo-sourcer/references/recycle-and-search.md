<!-- photo-sourcer reference. Text below is moved VERBATIM from web-photo-sourcer v1.34 (sections: Phase 5 Recycle pass, Search standard). Load at Step 5. v2.0: filtering fetched results down to pexels.com/photo/<id> links and writing the cache file is done by `ps_tools.py nimble-cache`. -->

### Phase 5 — Recycle pass (re-search weak slots)

After review, slots the human marked **Recycle** export to `recycle.json` (`[{slot_id, reason, keywords, providers}]`). Feed it back to re-search just those slots:

```bash
python scripts/recycle.py --inventory inventory.json --recycle recycle.json --config config.json \
    --mode append --per-provider 6 --min-new 2 [--use-nimble] \
    --report recycle_report.json --regen-sheet contact-sheet.html --manifest manifest.json
```

For each recycle slot it re-searches the chosen providers with the **new keywords**, de-dupes against that slot's existing options (by source-page id / url), and **appends** (default) or **replaces** the slot's `options[]` — other slots untouched. **Exhaustion detection:** if a provider returns fewer than `--min-new` *unseen* results it's flagged `exhausted` for those keywords (advance to the next provider or change the keywords); `recycle_report.json` lists per-slot/per-provider counts and any `all_exhausted` slots. `--regen-sheet` rebuilds the contact sheet so the recycled slots show fresh choices (the reviewer's other picks persist in their browser's localStorage). Backend auto-selects: direct API, or Nimble when `--use-nimble`/`USE_NIMBLE=true` (sandbox). Then loop back through Phase 3 → 4 for the recycled slots.

---

## Search standard (recycle / re-search) — follow this before improvising

The bundled `nimble_providers.py` **CLI** path (`nimble search`) is unavailable in the Cowork sandbox — every CLI attempt fails there. In the sandbox the search transport is the **Nimble MCP**, driven by the agent. To keep it deterministic (not improvised), the skill standardises it:

1. **Enumerate** the exact queries — `recycle.py --enumerate-queries q.json` (no search, no mutation) lists one `pexels.com photo <simplified>` query per slot/group. `simplify_query()` trims a slot's keyword phrase to ~6 core content words: long descriptive phrases return Pexels SERP/category pages, short core queries return individual `/photo/` results.
2. **Fetch** each query via the Nimble MCP search tool; keep only `pexels.com/photo/<id>` links; write `{query: [{url}]}` to a cache file. **Pexels only on the MCP path** — Nimble web search returns no usable direct URL for Pixabay/Unsplash.
3. **Run** `recycle.py --use-nimble --nimble-cache cache.json --misses misses.json`. The skill parses the cache, dedups against the slot's existing + archived options, and on a thin/empty result automatically tries the **synonym alternatives** (the v1.13 SYNONYMS map: inspector→craftsman measuring, sourcing specialist→carpenter workshop, parquet→wood flooring, factory floor→workshop, …). Un-cached synonym queries are written to `misses.json`.
4. **Alternatives round** — fetch the `misses.json` synonym queries via the MCP, add to the cache, and re-run **on the original inventory** (see gotcha). Slots whose base **and** synonym queries return only category pages are legitimately `failed` (change keywords or shoot the photo).

**Rule:** apply this standard (enumerate → cache → run → synonym round) first; only adapt the actual MCP query wording *after* the standard has run, and cache any adapted result under the standard key so the skill's lookup still matches.

**Gotcha — never re-run recycle on an already-applied inventory.** Archive mode dedups new candidates against the slot's existing options, so a second run over an inventory that already holds the recycled photos finds 0 new and flips those `updated` slots back to `failed`. Run once on the pre-recycle inventory with the full (base + synonym) cache, or use `--out-inventory` to a copy and apply once.

**Local runs** (HTTPS open + repo `.env`) use the same `recycle.py` *without* `--nimble-cache` — the direct `providers.py` / CLI path searches live and the synonym ladder runs the same way.
