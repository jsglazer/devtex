#!/usr/bin/env bash
# Redraw the app icon (make-icon.swift) and refresh the Tauri and iOS icon sets. Only files that already exist are replaced.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TAURI="$ROOT/apps/devtex/src-tauri"
APPICON="$TAURI/gen/apple/Assets.xcassets/AppIcon.appiconset"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
swift "$ROOT/scripts/make-icon.swift" "$WORK"
cd "$ROOT/apps/devtex"
# macOS: rounded tile
pnpm tauri icon "$WORK/mac-1024.png" -o "$WORK/mac"
for f in "$TAURI"/icons/*.*; do cp "$WORK/mac/$(basename "$f")" "$f"; done
# iOS: full-bleed opaque square at each size the asset catalog already has
for f in "$APPICON"/*.png; do
  px=$(sips -g pixelWidth "$f" | awk '/pixelWidth/ {print $2}')
  sips -z "$px" "$px" "$WORK/ios-1024.png" --out "$f" >/dev/null
  cp "$f" "$TAURI/icons/ios/$(basename "$f")"
done
