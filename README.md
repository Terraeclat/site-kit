# site-kit

Shared modules for Stephen's Astro + TinaCMS sites. Public repo, MIT.

| Package | What | Install |
|---|---|---|
| [`@site-kit/hero`](packages/hero/README.md) | Hero module: 1-N slide hero (1 slide = static, no JS), inner-page hero, framed image, rich headline, overlay controls, Tina schema | `"@site-kit/hero": "github:Terraeclat/site-kit#hero-v1.2.0"` |

Spec and rules: Fable project, `2026-12-03_F_spec_site-standard-v1.md` (section 3). Rule of thumb: if a bug fixed on one site should be fixed on all sites, it belongs here, not in `site-base`.

## Layout

```
packages/hero/      the package (ships source: .astro + .ts)
fixtures/basic/     a minimal Astro site that uses the package: 1, 2, 3 (overrides), 6 slides, page hero, flow, headlineAs, rich headline, headline slot, framed image
scripts/release.sh  cuts a release tag (see below)
scripts/test-install.sh  proves the real "installed from git" path
```

## Develop and test

```
npm install        # root, once (workspaces)
npm test           # builds the fixture site and asserts on the built HTML + unit checks
npm run test:install   # same checks, but with the package installed from a git tag copy (real node_modules)
```

`npm test` asserts: 1-slide page has no slideshow script, arrows or dots; 2 and 6 slides do; exactly one `<h1>` per page; the first image has `fetchpriority="high"` (and only it); later slides are lazy (`data-src`); inactive layers are `aria-hidden` (text layers `inert`); overlay/Tina helpers behave.

## Release flow (fix once, update everywhere)

1. Fix in `packages/hero`, add a fixture/assert if the bug was not covered, run `npm test`.
2. Bump `version` in `packages/hero/package.json`, add a `CHANGELOG.md` entry, commit on `main`.
3. `bash scripts/release.sh hero` creates the annotated tag `hero-vX.Y.Z`.
4. Push (Stephen, after the Netlify credit reset): `git push origin main hero-vX.Y.Z`.
5. Renovate opens a PR on each site (SS-6). No auto-merge, no auto-deploy.

**Why a script, not just `git tag`:** npm cannot install a sub-folder of a git repo. A site's `github:Terraeclat/site-kit#hero-v1.2.0` installs the repo *root* at that tag, so the tag has to point at a commit whose root is the package. `release.sh` builds exactly that commit (tree = `packages/hero`, parent = the `main` commit it was cut from) and tags it. The tag is therefore not on the `main` line, but it is in this repo and linked to it.

See [CHANGELOG.md](CHANGELOG.md).
