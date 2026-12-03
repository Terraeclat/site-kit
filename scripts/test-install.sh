#!/usr/bin/env bash
# Proves the real install path: packs packages/hero as a git repo root (exactly what a
# release tag contains), installs it into a copy of the fixture the way a site would
# (a git dependency, ending up as a real folder in node_modules, not a workspace symlink),
# builds, and runs the fixture's tests against that copy.   npm run test:install
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/pkg" && cp -r "$root/packages/hero/." "$tmp/pkg/"
( cd "$tmp/pkg" && git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm release && git tag t1 )
mkdir "$tmp/site"
( cd "$root/fixtures/basic" && cp -r src content scripts astro.config.mjs tsconfig.json package.json "$tmp/site/" )
cd "$tmp/site"
node -e 'const fs=require("fs");const j=JSON.parse(fs.readFileSync("package.json"));j.dependencies["@site-kit/hero"]="git+file://"+process.argv[1]+"#t1";fs.writeFileSync("package.json",JSON.stringify(j,null,2))' "$tmp/pkg"
npm install --no-audit --no-fund --loglevel=error
[ ! -L node_modules/@site-kit/hero ] || { echo "FAIL: expected a real folder in node_modules, got a symlink" >&2; exit 1; }
echo "installed: $(ls node_modules/@site-kit/hero | tr '\n' ' ')"
node scripts/test.mjs
