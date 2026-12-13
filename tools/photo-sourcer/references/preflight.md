<!-- photo-sourcer reference. Text below is moved VERBATIM from web-photo-sourcer v1.34 (sections: intro, When to use, Prerequisites, Phase 0 Preflight, Secrets, Reusing across sites, File paths & write permissions). Load at Step 0 if a preflight check fails or its full wording is needed. v2.0: the checks in Phase 0 items 1, 2, 4, 5, 7 and 8 are run by `scripts/ps_tools.py preflight`. -->

# Web Photo Sourcer

> Description shortened to the 26STU 400-character budget on 2026-11-16. The procedure below is unchanged. Not yet converted to 26STU (old method: reads files directly).

You are running an end-to-end photo pipeline for a website. The job splits cleanly into two kinds of work, and keeping them separate is the whole point:

- **Judgment (you, the model):** decide which photo fits each slot, write its alt text and filename, respect licensing. This is where a capable model earns its keep.
- **Mechanics (the bundled scripts):** call the provider APIs, download, upload to Cloudinary, build the contact sheet, generate the credits page. Deterministic, cheap, repeatable — never hand-do what a script does.

This separation keeps cost and error rate low: the model never bulk-downloads or babysits uploads, and the scripts never make aesthetic or legal calls.

> **Why compliance drives everything here:** the providers have genuinely different rules about whether you may host their images. Pexels and Pixabay let you download and self-host (so they fit a Cloudinary pipeline); Unsplash's API Terms *forbid* rehosting and require hotlinking + attribution + a download ping. Getting this wrong is a real terms breach, so the provider order below is dictated by hosting rights, not by which library is prettiest. Read `references/compliance.md` before the selection pass.

---

## When to use

Any request to add, replace, or populate the imagery on a website: "beautify the site", "fill the image placeholders", "find photos for each page", "set up Cloudinary images", "the site needs real photography". Works for any static-site repo (Astro, Next, Hugo, plain HTML) — the scanner is generic.

## Prerequisites (check in preflight)

- A site **repo** is mounted/accessible.
- **Cloudinary** account; `CLOUDINARY_URL=cloudinary://<key>:<secret>@<cloud>` set in the environment (and the public cloud name available for the site config). **OR** the **Cloudinary MCP connector** is connected (preferred in the Cowork sandbox, where outbound HTTPS is blocked — see Phase 4).
- Provider API keys as needed: `PEXELS_API_KEY`, `PIXABAY_API_KEY`, `UNSPLASH_ACCESS_KEY`. These can be exported in the shell OR placed in a **gitignored `.env`** that the scripts auto-load (precedence: `--env-file` ▸ `$WPS_ENV_FILE` ▸ `./.env`); point the config's `env_file` at it. Keep keys out of cloud-synced folders, the inventory, the contact sheet, and chat logs. The only key that goes in code is the public Cloudinary cloud name.
- Python deps: `pip install -r scripts/requirements.txt` (cloudinary, openpyxl, requests, Pillow).
- A per-site **config** file (copy `config.example.json`, fill in). It carries the repo path, Cloudinary cloud name, the Cloudinary folder prefix for this site, and the brand look. This is what makes the skill reusable — nothing site-specific is hard-coded.

---

## Workflow

### Phase 0 — Preflight (front-load everything that can block)

Do these first so a missing key or unmounted repo surfaces in the first 30 seconds, not mid-run:

1. Load the site config. Confirm the repo path exists.
2. Confirm `CLOUDINARY_URL` and the provider keys you intend to use are available — either already in the env or in the `env_file` the scripts auto-load (check presence, never print values). Run scripts with `--env-file <path>` if not using `./.env`.
3. If this run is **scheduled/off-peak**, check the time guard in the config and stop if outside the allowed window.
4. `pip install -r scripts/requirements.txt`.
5. **Write-path test.** Write a tiny temp file to the working/output folder and delete it, confirming it is writable BEFORE any real work. Outputs must go to a **user-visible, writable** folder — never the hidden appdata `outputs/` (the user can't see it), and a selected workspace *root* often blocks overwrites, so use the project's run folder (`26PTU/<project>/photos/runs/<site>-<version>/`, PT layout 13 Dec 2026). bash and Windows paths for the same file differ — map them.
6. **Usage guard.** The selection pass loops over many slots and is usage-sensitive, and a context-limit hit is unrecoverable. Checkpoint after every slot (see "Resumable runs"); before each slot check remaining headroom — at **≤20% remaining, finish the current slot then SOFT STOP**; at **≤10%, HARD STOP** right after the checkpoint. On any stop, post progress (done / remaining) so a later run resumes cleanly.
7. **Peak-hours check (optional, config `offpeak_guard_utc`).** If enabled: `date -u +"%A %H:%M UTC"`; if weekday and 13:00–19:00 UTC, STOP and log "Skipped — Peak Hours". Off by default; weekends are always off-peak.

8. **Sandbox / network guard.** Provider APIs may be unreachable — the bash sandbox can block outbound HTTPS (403 on CONNECT), so the direct-API `providers.py` fails there. Test once:
   ```bash
   python -c "import urllib.request; urllib.request.urlopen('https://api.pexels.com', timeout=5)" && echo DIRECT_OK || echo USE_NIMBLE
   ```
   If it fails, set `USE_NIMBLE=true` and use `scripts/nimble_providers.py` (identical CLI + output to `providers.py`) for every Phase 2 search — it routes through the **Nimble CLI**, which reaches the web from outside the sandbox. Confirm Nimble is ready (`nimble --version`) and run one `nimble search` in preflight to **front-load its approval**. On the Nimble path the metadata is weaker: photographer/size are approximate (verify each credit from the `source_page` before building the credits page), **Pixabay's direct URL is a placeholder** (so prefer Pexels / Unsplash / AI for final picks on this path), and Unsplash stays hotlink-only. **The same HTTPS block stops `place_images.py` from uploading to Cloudinary in-sandbox** — placement then goes via the Cloudinary MCP connector (Phase 4).

## Secrets

API keys and the Cloudinary secret are read from environment variables only. Never write them into the repo, the inventory, the contact sheet, the manifest, the credits page, or any file you present. The only Cloudinary value that belongs in the codebase is the **public cloud name**.

## Reusing across sites

Everything site-specific lives in the config file: repo path, Cloudinary cloud name + folder prefix, the brand look description, the allowed off-peak window, and the credits-page path/convention. To run a new site, copy `config.example.json`, fill it in, and start at Phase 0. The skill body never needs editing.

## File paths & write permissions

- Final outputs must land in a **user-visible, writable** folder. The hidden appdata `outputs/` isn't visible without re-upload; a selected workspace *root* often blocks overwrites — use a dedicated working subfolder.
- bash and Windows paths point at the same file differently; map them explicitly, and author/verify a file in the **same environment** you'll package or run it from (host↔sandbox sync can lag — overwriting an existing synced file may truncate the sandbox copy; write to a new filename and `mv` over, then verify line count before zipping).
