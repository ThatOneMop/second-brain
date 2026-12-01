#!/usr/bin/env bash
# Assemble the GitHub Pages site: landing pages at /, the app at /app/.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-_site}"
rm -rf "$OUT"; mkdir -p "$OUT"
cp -r site/. "$OUT/"
cp -r web-app "$OUT/app"
touch "$OUT/.nojekyll"
echo "built $OUT"
