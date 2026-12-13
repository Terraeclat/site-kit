# photo-sourcer (site-kit tool)

The photo-sourcing tool used across the sites: scan a repo for image slots, source licensed photos (Pexels, Pixabay, Unsplash), one contact-sheet approval, Cloudinary placement, credits page.

This is a command-line and browser tool, not an npm package (it is outside the `packages/*` workspaces and has no release tag). Python 3, `pip install -r scripts/requirements.txt`.

| File | What |
|---|---|
| `settings.html` | Open in a browser: pick a profile (site + version), fill the folders once (kept in the browser), save a run config |
| `config.example.json` | Shape of a run config; copy to `<run folder>/config-<site>-<version>.json` |
| `scripts/scan_repo.py` | Read-only slot scan of a site repo (frontmatter, hard-coded, Tina `content/**/*.json`); writes inventory + lock |
| `scripts/contact_sheet.py` | Builds the one-page approval sheet from the inventory |
| `scripts/ps_tools.py` | Preflight, counting, list-building |
| `scripts/studio_json.py` | Emits `photos/studio.json` (non-secret Studio settings) from a run config with an enabled `studio` block (schema 2.07); `tests/` has the unit tests (`python -m unittest discover -s tests`) |
| `scripts/place_images.py`, `catalog.py`, `providers.py`, `recycle.py` | Placement, library catalogue, sources, recycle bin |
| `GUIDE.md`, `references/` | How the procedure works |

Keys come from environment variables or a git-ignored `.env` (`CLOUDINARY_URL`, provider keys). Never put keys in a config file.

Run folders live in the project, not in this repo: `<projects-root>/26PTU/<project>/photos/runs/<site>-<version>`. The slot convention (lock, `photos/slots.json`, `photos/state.json`) is in the Photo Tool project spec `2026-12-13_PT_spec_t7-slot-convention.md`.

The Studio (admin UI that runs on each live site) is the separate package `packages/photo`.

Source of truth until the skill points here (PT T16): `26STU/Web/photo-sourcer/` (v2.1-staging); this folder is the copy committed to the repo (PT T15, 2026-12-14).
