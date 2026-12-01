#!/bin/sh
# Build a one-file program for this computer (Mac/Linux). Needs: python3 -m pip install pyinstaller
cd "$(dirname "$0")" && pyinstaller --onefile --name SecondBrain --add-data "web:web" --add-data "web-app:web-app" run_app.py && echo "Done: dist/SecondBrain"
