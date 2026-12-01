#!/bin/sh
# Regenerates docs/VERIFICATION.md from the bundled example data.
cd "$(dirname "$0")"; DD=$(mktemp -d); python3 -m secondbrain --data $DD import examples/demo-notes >/dev/null
{ echo "# Verification (demo data) — $(date '+%d %b %Y %H:%M %Z')"; echo; echo "Tests: \`python -m unittest discover -s tests -t .\` → $(python3 -m unittest discover -s tests -t . 2>&1 | grep -E '^Ran|^OK|FAILED' | tr '\n' ' ')"; echo; echo "Questions asked against the bundled EXAMPLE data in Offline mode:"
for q in "What's the status of my game project?" "What are my swim events?" "When is my maths exam?" "What did I decide recently?" "What should I do next?"; do echo; echo "## Q: $q"; echo '```'; python3 -m secondbrain --data $DD ask "$q"; echo '```'; done; } > docs/VERIFICATION.md
rm -rf "$DD"
