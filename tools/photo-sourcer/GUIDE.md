# Photo Selection — Reviewer's Guide

*web-photo-sourcer · sheet v1.19. A practical guide for the person choosing the website photos. No software to install — it all runs in your web browser.*

---

## Your role (and mine)

You are the **reviewer**. Your job is to look at the photo options for each spot on the website and pick the best one — or send a spot back for fresh options, or drop in your own photo. You do **not** upload anything to the live site.

When you're finished you send me (the admin) two small files. **I** do the uploading and put the final images live. So you can experiment freely — nothing you do touches the real website.

**The whole loop in one line:** open the sheet → pick / recycle / browse → **Save status** + **Export recycle.json** → send me both files.

---

## Quick start (the 4 things that matter)

1. **Open** `contact-sheet.html` by double-clicking it (use **Chrome on a laptop/PC** — a warning shows on small screens because the grid gets cramped).
2. For each slot, **tick the photo you want**. Don't like any? Edit its **keywords** and mark it **Recycle**, or **Browse**/paste your own.
3. When done, or before you close the browser: hit **💾 Save status**, and **Export recycle.json**.
4. **Send me both files** (`status.json` + `recycle.json`). I export the final `selections.json` and do the upload.

Everything you do **auto-saves in your browser** as you go, so you can stop and come back — but **Save status writes it to a file** so it survives a new computer or reaches me. Always Save status before you finish.

---

## Choosing a photo for a slot

Each card is one **slot** (one image position on the site). Under it sit the photo **options**.

- **Pick** — tick an option's checkbox. **Why:** that's your choice for the slot. Normal slots take one; the **hero** takes up to **four** (see below).
- **⤓ Browse** (on each option) — use a photo from your own computer. **Why/use case:** you have a better shot, or it's a real product/person that stock can't provide. It embeds a preview and travels inside the export, so I get it automatically.
- **…or paste image URL** — drop in a link to any image you found yourself. **Use case:** you found a great photo on Pexels/Pixabay and want to use it directly.
- **⧉ URL** (hover an option) — copies that photo's link. **Use case:** a photo would suit a *different* slot — copy it here, paste it there.

### The hero (the big rotating banner)
The hero is the first thing visitors see, so it gets the most attention. It's split into **4 slides**, each with its **own keyword box** and its own set of options.
- **Pick any 4 photos from any slides** (e.g. two great ones from slide 2 is fine) and type a number **1–4** in the small **#** box to set the slide order.
- Each slide has a **↻ recycle slide** toggle — tick only the slides you want fresh options for, so you don't re-search slides you're already happy with.
- If a slide's keyword box is blank, it shows **"defaulted to slide 1"** and borrows slide 1's keywords.

---

## When the stock photos are wrong: Recycle

If a slot's options don't fit, send it back for new ones.

- **Keywords box** (under each slot / per hero slide) — describe what you want. **Why:** this is what the search uses. Editing it auto-sets the reason to "new keywords" and resets that slot's recycle counter (a fresh start).
- **scan: Pexels / Pixabay / Unsplash** links — open a live search for your keywords in a new tab. **Use case:** quickly eyeball whether good stock even exists before recycling; if you spot a winner, copy its URL into the slot.
- **Status → Recycle** — flags the slot for a fresh search. It auto-picks **Pexels + Pixabay** as the sources. **Use case:** "these are off-topic, find me different ones." When I run the recycle, that slot gets new options and the old ones move to the **Gallery**.
- **↻ count + warning** — shows how many times a slot's been sent back on the same keywords. After **3 tries**, or if you add Unsplash, it warns that stock may simply not exist — time to **change the keywords or shoot your own photo**.

> After I run a recycle, slots that found fresh photos show a green **✓ new options** badge (filter: **Updated**); slots that found nothing show a red **✗ none found** badge (filter: **Failed**) — review those and change their keywords.

---

## Keeping track of your progress

- **Status buttons** (top-right of each card): **Undecided / Done / Recycle / Manual**. **Why:** marks where each slot stands so you (and I) know what's settled. *Manual* = "I'll supply my own photo."
- **Filters** (top bar): show only **Undecided / Done / Recycle / Manual / Updated / Recent / Failed**. **Use case:** "show me only what still needs deciding," or "only what changed since I last looked."
- **Updated / Recent** — any change flags a slot **Updated**; it stays **Recent** until you click **Mark reviewed**. **Use case:** after a round of edits, the **Recent** filter is your to-review list.
- **📋 Status window** — opens a colour-coded table (same colours as the sheet) with a **Refresh** button and **Copy (for Excel)**. **Use case:** a clean at-a-glance overview to scan progress, or to paste into a spreadsheet/email when we discuss it.
- **Copy status** (header) — copies the same slot/status/keywords list straight to your clipboard for a quick paste.
- **Check duplicates** — warns if you've picked the same photo for two different slots. **Why:** the same image twice on the site looks careless.

---

## The Gallery (▦, opens in a new window)

Every photo the system has ever shown — current and recycled-out — in one place.

- **Tags:** **current** (an active option), gold **LIVE** (currently live on the site), **archived** (replaced by a recycle).
- **Filters** are multi-select toggles — **Current / Live / Archived** — so you can view any mix (e.g. Current + Live together).
- **⧉ URL** copies a photo's link; **🗑 delete** removes a junk image so it stops cluttering the view.
- **Use case:** "I saw a great photo earlier that would suit *this* slot" — open the Gallery, find it, copy its URL, paste it into the slot. Nothing is lost when a slot is recycled — the old photos live here.

---

## When the website changes (New / Changed / Removed)

Sometimes the website itself changes between rounds — a page is added, a heading or caption is reworded, or a spot is taken down. When that happens the admin runs a quick **rescan** and the sheet flags what moved, so nothing is lost and nothing is a surprise:

- **New** (blue badge) — a fresh photo spot that has no options yet. Pick or recycle it like any other. There's a one-click **“＋ use «suggested keywords»”** chip — the system reads the heading and caption near the spot and proposes search words; click it to drop them into the keyword box, then mark **Recycle** to fetch options.
- **Changed** (amber **COPY CHANGED** badge) — the words around an existing photo changed, so the current photo *might* no longer fit. Your existing choice is untouched; review it, and if it no longer matches, edit the keywords (the suggestion chip is there too) and recycle.
- **Removed** (red badge, the card is dimmed) — that spot is gone from the website. Nothing for you to do except confirm — the admin decides whether to drop it.

Use the **New / Changed / Removed** filters in the top bar to jump straight to these. Everything you'd already decided stays exactly as it was.

## The live-site link

Beside each slot's **CURRENT** strip is a **↗ on noobdistrict.com/…** link (opens in a new tab) to the exact page (and section, where known) that placement appears on. **Use case:** see the image in real context before you decide.

---

## Saving and handing back (important)

- **Your choices auto-save in this browser** as you work — close and reopen, it's all still there. But that's *this browser only*.
- **💾 Save status** writes a `status.json` to disk. **Do this when you finish, whenever you want a checkpoint, and before you close the browser.** It's what lets your progress survive a different computer and reach me.
- **Export recycle.json** writes the slots you changed or want re-searched.
- Both downloads use a **Save-File dialog** (on Chrome) so you can browse to the right folder; otherwise they go to your Downloads folder.
- **Send me both files: `status.json` + `recycle.json`.** If you used **Browse** for your own photos, they're inside the export already; for big/many photos, drop them in the **manual-photos** folder and send that too.

**What I do with them:** I fold your status back in, run any recycles, and when everything's settled **I** export the final `selections.json` and upload the images to the live site. You never touch the upload — you just curate.

---

## Tips & limits

- **Use Chrome on a laptop/PC.** Mobile works but is cramped.
- **Save status before closing** — the browser remembers, but the *file* is the safe copy and the thing I need.
- Your picks live in **your** browser; they don't sync between machines. The exported files are the source of truth.
- You can re-open and change anything any time — there's no "submit," just export-and-send when you're happy.
