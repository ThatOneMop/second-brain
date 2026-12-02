#!/usr/bin/env bash
# Cross-builds the Second Brain desktop apps (Windows, macOS, Linux) from any computer with Go 1.22+.
# usage: bash tools/build-desktop.sh <version> [outDir]   (optional: go-winres for the Windows icon, rcodesign for a macOS ad-hoc signature)
set -euo pipefail
VER="${1:?version, e.g. 0.4.0}"; ROOT="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${2:-$ROOT/desktop/dist-desktop}"
D="$ROOT/desktop"; rm -rf "$D/webapp" "$OUT"; mkdir -p "$OUT"; cp -a "$ROOT/web-app" "$D/webapp"
ICON="$ROOT/web-app/icons/icon-512.png"
# Windows icon + version info (go-winres), if installed
WINRES="$(command -v go-winres || echo "$HOME/go/bin/go-winres")"
if [ -x "$WINRES" ]; then
  mkdir -p "$D/winres"
  cat > "$D/winres/winres.json" <<JSON
{"RT_GROUP_ICON":{"APP":{"0000":"../webapp/icons/icon-512.png"}},"RT_MANIFEST":{"#1":{"0409":{"identity":{"name":"SecondBrain","version":"$VER.0"},"description":"Second Brain","minimum-os":"win10","execution-level":"as invoker","dpi-awareness":"system"}}},
 "RT_VERSION":{"#1":{"0000":{"fixed":{"file_version":"$VER.0","product_version":"$VER.0"},"info":{"0409":{"FileDescription":"Second Brain — your private chief of staff","ProductName":"Second Brain","ProductVersion":"$VER","CompanyName":"Second Brain (hobby project)","LegalCopyright":"MIT licence"}}}}}}
JSON
  (cd "$D" && "$WINRES" make --in winres/winres.json --arch amd64,arm64 >/dev/null)
fi
build() { (cd "$D" && CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath -ldflags "-s -w -X main.version=$VER" -o "$3" .); }
readme() { cat > "$1" <<TXT
Second Brain $VER — desktop app ($2)
=====================================
Your notes stay on this computer. Nothing is uploaded; no account.

Start: $3
It opens Second Brain in an app window (or your browser) at http://127.0.0.1:8765
Quit: close the black window, or Settings -> "Quit the desktop app".

$4

Same app as https://thatonemop.github.io/second-brain/app/ — but your data here is separate
from the website's. Move notes between them with Settings -> Backup / Restore.
TXT
}
# Windows
for A in amd64 arm64; do
  W="$OUT/SecondBrain-$VER-windows-$A"; mkdir -p "$W"; build windows $A "$W/SecondBrain.exe"
  readme "$W/README.txt" "Windows $A" "double-click SecondBrain.exe" "First time: Windows SmartScreen may say \"Windows protected your PC\" because this hobby app isn't code-signed. Click \"More info\" -> \"Run anyway\"."
  (cd "$OUT" && python3 -c "import shutil,sys; shutil.make_archive(sys.argv[1], 'zip', '.', sys.argv[2])" "SecondBrain-$VER-windows-$A" "SecondBrain-$VER-windows-$A") && rm -rf "$W"
done
# macOS (.app bundle)
python3 - "$ICON" "$OUT/AppIcon.icns" <<'PY'
import struct, sys, subprocess, tempfile, os
src, out = sys.argv[1], sys.argv[2]
# icns can hold PNG data directly: ic07=128, ic08=256, ic09=512 (resize with Pillow if present, else reuse 512)
chunks = []
try:
    from PIL import Image
    im = Image.open(src).convert('RGBA')
    for t, s in ((b'ic07', 128), (b'ic08', 256), (b'ic09', 512)):
        import io; b = io.BytesIO(); im.resize((s, s)).save(b, 'PNG'); chunks.append((t, b.getvalue()))
except Exception:
    chunks.append((b'ic09', open(src, 'rb').read()))
body = b''.join(t + struct.pack('>I', len(d) + 8) + d for t, d in chunks)
open(out, 'wb').write(b'icns' + struct.pack('>I', len(body) + 8) + body)
PY
for A in arm64 amd64; do
  NAME=$([ $A = arm64 ] && echo "mac-apple-silicon" || echo "mac-intel")
  M="$OUT/SecondBrain-$VER-$NAME"; APP="$M/Second Brain.app"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
  build darwin $A "$APP/Contents/MacOS/SecondBrain"; cp "$OUT/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
  cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Second Brain</string><key>CFBundleDisplayName</key><string>Second Brain</string>
<key>CFBundleIdentifier</key><string>io.github.thatonemop.secondbrain</string><key>CFBundleVersion</key><string>$VER</string>
<key>CFBundleShortVersionString</key><string>$VER</string><key>CFBundleExecutable</key><string>SecondBrain</string>
<key>CFBundleIconFile</key><string>AppIcon</string><key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>11.0</string><key>LSUIElement</key><false/><key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
  RCS="$(command -v rcodesign || echo "$HOME/.cargo/bin/rcodesign")"
  if [ -x "$RCS" ]; then "$RCS" sign "$APP" >/dev/null 2>&1 && echo "ad-hoc signed $NAME"; fi
  readme "$M/README.txt" "macOS $A" "double-click \"Second Brain.app\" (move it to Applications first if you like)" \
"First time: macOS says it can't check this app for malware, because this hobby app isn't notarised by Apple.
Open System Settings -> Privacy & Security, scroll down and click \"Open Anyway\" next to Second Brain (or right-click the app -> Open).
Intel Macs use the mac-intel download; M1/M2/M3/M4 Macs use mac-apple-silicon."
  (cd "$OUT" && python3 - "SecondBrain-$VER-$NAME" <<'PY'
import os, sys, zipfile, stat
name = sys.argv[1]
with zipfile.ZipFile(name + '.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for root, dirs, fs in os.walk(name):
        for f in fs:
            p = os.path.join(root, f); i = zipfile.ZipInfo.from_file(p)
            i.external_attr = ((0o755 if os.access(p, os.X_OK) else 0o644) | stat.S_IFREG) << 16
            z.writestr(i, open(p, 'rb').read(), zipfile.ZIP_DEFLATED)
PY
  ) && rm -rf "$M"
done
rm -f "$OUT/AppIcon.icns"
# Linux
for A in amd64 arm64; do
  L="$OUT/SecondBrain-$VER-linux-$A"; mkdir -p "$L"; build linux $A "$L/second-brain"; cp "$ICON" "$L/second-brain.png"
  cat > "$L/second-brain.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Second Brain
Comment=Your private chief of staff
Exec=second-brain
Icon=second-brain
Terminal=false
Categories=Office;Utility;
DESK
  readme "$L/README.txt" "Linux $A" "./second-brain   (optional: copy second-brain.desktop to ~/.local/share/applications)" "No install needed. Needs a desktop browser (Chrome/Chromium gives an app window)."
  tar -C "$OUT" -czf "$OUT/SecondBrain-$VER-linux-$A.tar.gz" "SecondBrain-$VER-linux-$A" && rm -rf "$L"
done
(cd "$OUT" && sha256sum SecondBrain-* > SHA256SUMS.txt)
rm -rf "$D/webapp" "$D/winres" "$D"/*.syso
ls -la "$OUT"
