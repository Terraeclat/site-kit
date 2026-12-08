# @site-kit/photo v0.3.0: Photo Studio

One package for every site (MOBA, Noob, MyTrip v3, Terra Eclat, anything built on `site-base`). Like the hero module, it is pinned by tag in each site and updated everywhere at once.

| Tab | Who | What |
|---|---|---|
| **Stories** | owner, creative director, viewers, Claude | Stories built from library photos and live templates (A–D). Tap the photo on a story to swap it, or undo the swap. Edit text, change layout, comment. **Approve / Needs photo / Reject**, then **Schedule**, **Save image** (phone share sheet) and **Mark posted**. |
| **Requests** | owner, director | The shot list. "Needs photo" parks a story here. Add or pick the photo, and the story goes back to review on its own. |
| **Library** | everyone but Claude's token | All photos from every source, with search and source filters. "Same photo in several places" groups duplicates. |
| **Website** | owner | Photos on the live pages (slots). A change shows within a minute, with no redeploy. |
| **More** | owner | **Sources** (paste a Drive folder link, import, hide), **People** (personal links: can decide / can comment / Claude), **Claude** (the job queue), **Brand** (story colours and names). |

Rules built in:
- **Never crop.** Every photo is fitted and padded, both on the website and in stories.
- **Stock photos are mood only.** A stock photo can't be approved as the product, so the Studio asks you to request a real one, or to mark the photo "mood only".
- **Changes after approval send the story back to review**, and the saved image is marked out of date.
- **Nothing is deleted.** Rejected stories are archived, a hidden source keeps its photos, and every swap can be undone.
- **Claude never approves or posts.** Its token can only draft, edit drafts, suggest and finish jobs.

## How it runs

```
 Drive folders (added in More → Sources) · Instagram · uploads from phones · stock (mood only)
            ▼ importers
   Cloudinary  <site>/library/*  ──►  stories (templates + text + photo)  ──►  PNG on approve  <site>/stories/*
            └──►  website slots  <site>/slots/*  ──►  live pages
   Netlify Blobs: stories, requests, comments, people, sources, jobs, brand
```

- **Live:** `https://<site>/admin/photos`. The owner logs in with a password. Everyone else opens their personal link (`…/admin/photos#r=…`), which logs them in on its own for 60 days, and the owner can switch it off at any time.
- **Offline:** `npx site-kit-photo dev` runs the same app on the laptop at `http://127.0.0.1:4747/admin/photos`, against the repo's `photos/` folder. Website photos sync both ways with Cloudinary (newer wins, a tie goes to online). Stories are online-first, because several people decide on them. `site-kit-photo export` saves a JSON backup into the repo.

## Claude's routine (phase 2, once a site is live)

Make a person with role **Claude** under More → People, then put its token and the site address in the routine's `.env` as `PHOTO_TOKEN` and `PHOTO_SITE_URL`. A scheduled Claude session then runs:

```
npx site-kit-photo jobs                  # what people asked for
npx site-kit-photo stories --status review
npx site-kit-photo story-add drafts.json # new drafts: [{ "fields": {...}, "template": "B", "photo": "moba/library/…", "source": "Google review 2026-12" }]
npx site-kit-photo job-done <id> "Drafted 4 stories from new reviews"
```

## Install in a site (on or after 9 Dec)

1. `site-kit`: copy this folder to `packages/photo/`, then run `npm install` and `npm test` (28 tests). Commit, then run `bash scripts/release.sh photo` (creates the tag `photo-v0.3.0`). Push `main` and the tag.
2. In the site: add `"@site-kit/photo": "github:Terraeclat/site-kit#photo-v0.3.0"` to its dependencies, then run `npm install` and commit the lockfile.
3. Run `npx site-kit-photo init --site <slug>`. It writes `photos/slots.json`, `photos/.gitignore`, `netlify/functions/photos.mts` and `netlify/functions/photos-import.mts`, and never overwrites anything.
4. Netlify environment variables:
   - required: `CLOUDINARY_URL`, `PHOTO_ADMIN_PASSWORD`, `PHOTO_ADMIN_SECRET` (32+ random characters)
   - optional: `PHOTO_OWNER_NAME`, `GOOGLE_API_KEY` (Drive folders), `PEXELS_API_KEY` (stock search), `PHOTO_IG_TOKEN` (Instagram)
5. Website pages use `<CloudImage slots={slots} slot="…" cloud="…" />` or `photoUrl()`.

## Commands

```
site-kit-photo init --site moba | check | dev [--offline] | sync [--download] | import [--source drive]
site-kit-photo jobs | job-done <id> <result> | stories [--status s] | story-add <file.json> | export | ig-refresh
```

## Editing the app

The app lives in `src/admin/browser/` (app.js, app.css and render.js, the story templates). `npm run build:ui` turns them into `src/admin/ui.js`, which the server sends. Never edit `ui.js` by hand.

## Not yet

Automatic posting (scheduler or Meta API), per-person passwords (personal links cover this for now), OneDrive folders, the Claude routine itself (the queue and the commands are ready), Instagram stories with a link sticker (added by hand when posting).
