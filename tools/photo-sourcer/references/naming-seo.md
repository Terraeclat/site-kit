# Naming, SEO, and brand-look conventions

## Filenames / Cloudinary public IDs

Pattern: `<site>-<section>-<subject>-<descriptor>`, kebab-case, lowercase, no spaces.

- `noob-hero-teak-terrace-golden-hour`
- `noob-service-qc-joint-inspection`
- `noob-product-rattan-pendant-detail`

Descriptive filenames are a small but real SEO signal and make the Cloudinary library browsable. The Cloudinary folder is `<site_prefix>/<section>/`, so the public ID need not repeat the folder.

## Alt text

- ≤ 125 characters. Describe the subject **and** its context as a sighted user would.
- Include an honest material/region cue when natural ("Hand-woven rattan pendant lights in a Javanese workshop"). Don't stuff keywords.
- No "image of" / "photo of". No photographer credit in alt — credit belongs on the credits page; putting it in alt harms accessibility and SEO.
- One alt per slot, unique. Screen-reader users and search engines both read it, so write for a human first.

## Credit must never go in alt

Attribution lives on the generated credits page only. Alt text is for accessibility and search relevance. This keeps both jobs clean.

## Brand-look checklist (tune per site via config `brand_look`)

A set of stock photos from different shoots will look incoherent unless filtered to a consistent look. Reject a candidate if it fails these:

- **Light & tone:** matches the site's mood (e.g. warm natural light, golden hour) — not cold, neon, or heavily filtered.
- **Authenticity:** the subject, materials, and setting are honest for the business (e.g. Indonesian teak/rattan, not generic Scandinavian/IKEA; the right region, not a mismatched country).
- **Material truth:** the depicted material matches the slot (teak ≠ painted MDF; rattan ≠ plastic wicker).
- **People & logos:** avoid recognisable faces as the focal subject unless model-released; no visible third-party brand logos.
- **Coherence:** sits naturally beside the other chosen images — similar palette and styling. De-duplicate: never the same photo in two slots.
- **Resolution headroom:** at least as wide as the largest rendered width for the slot.

When in doubt between two compliant, on-brand options for a `HERO` slot, surface both in the contact sheet and let the human choose.
