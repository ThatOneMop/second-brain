#!/usr/bin/env bash
# Assemble the GitHub Pages site: landing pages at /, the app at /app/.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-_site}"
rm -rf "$OUT"; mkdir -p "$OUT"
cp -r site/. "$OUT/"
cp -r web-app "$OUT/app"
# brand: the one constant in web-app/js/config.js also names the installed app
BRAND="$(sed -n "s/^ *productName: '\([^']*\)'.*/\1/p" web-app/js/config.js)"
if [ -n "$BRAND" ] && [ "$BRAND" != "Second Brain" ]; then
  python3 - "$OUT/app/manifest.webmanifest" "$BRAND" <<'PY2'
import json, sys
p, b = sys.argv[1], sys.argv[2]; m = json.load(open(p)); m['name'] = b; m['short_name'] = b; open(p, 'w').write(json.dumps(m, indent=2))
PY2
fi
touch "$OUT/.nojekyll"
echo "built $OUT"
