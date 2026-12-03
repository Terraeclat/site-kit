#!/usr/bin/env bash
# Cut a release of one package:  scripts/release.sh hero
#
# Why this exists: npm cannot install a sub-folder of a git repo, and sites install with
#   "@site-kit/hero": "github:Terraeclat/site-kit#hero-v1.0.0"
# so the tag must point at a commit whose ROOT is the package. This script builds that
# commit with git plumbing (tree = packages/<pkg> at HEAD, parent = HEAD, so history stays
# connected) and puts an annotated tag <pkg>-v<version> on it. It never pushes.
set -euo pipefail
pkg="${1:?usage: scripts/release.sh <package-folder-name, e.g. hero>}"
cd "$(git rev-parse --show-toplevel)"
dir="packages/$pkg"
[ -f "$dir/package.json" ] || { echo "no such package: $dir" >&2; exit 1; }
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$dir/package.json" | head -1)
tag="$pkg-v$version"
git rev-parse -q --verify "refs/tags/$tag" >/dev/null && { echo "tag $tag already exists (bump the version in $dir/package.json)" >&2; exit 1; }
if [ -n "$(git status --porcelain -- "$dir")" ]; then echo "uncommitted changes in $dir: commit them first" >&2; exit 1; fi
tree=$(git rev-parse "HEAD:$dir")
commit=$(git commit-tree "$tree" -p HEAD -m "release $tag" -m "Package root of $dir at $(git rev-parse --short HEAD). Install: github:Terraeclat/site-kit#$tag")
git tag -a "$tag" "$commit" -m "$tag"
echo "created $tag -> $(git rev-parse --short "$commit") (tree of $dir at $(git rev-parse --short HEAD))"
echo "install line:  \"@site-kit/$pkg\": \"github:Terraeclat/site-kit#$tag\""
echo "publish with:  git push origin main $tag      (not done here)"
