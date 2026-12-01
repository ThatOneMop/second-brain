#!/bin/sh
# Double-click on a Mac. If it says "unidentified developer": right-click > Open.
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then echo "Install Python 3 from https://www.python.org/downloads/"; read x; exit 1; fi
[ -f data/brain.db ] || python3 -m secondbrain import examples/demo-notes
python3 -m secondbrain serve
