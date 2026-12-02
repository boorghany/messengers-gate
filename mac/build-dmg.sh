#!/bin/bash
# Builds build/Messengers Gate.app and build/MessengersGate-<version>.dmg
# (app + link to /Applications). Needs Xcode command line tools and Node.js.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VERSION="$(node -p 'require("./package.json").version')"
BUILD="$ROOT/build"
APP="$BUILD/Messengers Gate.app"
RES="$APP/Contents/Resources"
PAYLOAD="$RES/app"

rm -rf "$BUILD"
mkdir -p "$APP/Contents/MacOS" "$PAYLOAD"

echo "== payload"
cp -R bin src package.json package-lock.json README.md LICENSE "$PAYLOAD/"
rm -f "$PAYLOAD/bin/messengers-gate-approve" "$PAYLOAD/src/approve.swift"
(cd "$PAYLOAD" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error)

echo "== node runtime (bundled, so users need no Node.js)"
# Official builds from nodejs.org, checked against SHASUMS256.txt, merged into one universal binary.
NODE_VERSION="v24.22.3"
CACHE="$ROOT/.cache/node-$NODE_VERSION"
mkdir -p "$CACHE"
[[ -f "$CACHE/SHASUMS256.txt" ]] || curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" -o "$CACHE/SHASUMS256.txt"
for arch in arm64 x64; do
  tgz="node-$NODE_VERSION-darwin-$arch.tar.gz"
  [[ -f "$CACHE/$tgz" ]] || curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/$tgz" -o "$CACHE/$tgz"
  (cd "$CACHE" && grep " $tgz\$" SHASUMS256.txt | shasum -a 256 -c - >/dev/null) || { echo "checksum mismatch: $tgz" >&2; rm -f "$CACHE/$tgz"; exit 1; }
  tar -xzf "$CACHE/$tgz" -C "$CACHE" "node-$NODE_VERSION-darwin-$arch/bin/node" "node-$NODE_VERSION-darwin-$arch/LICENSE"
done
mkdir -p "$RES/node"
lipo -create "$CACHE/node-$NODE_VERSION-darwin-arm64/bin/node" "$CACHE/node-$NODE_VERSION-darwin-x64/bin/node" -output "$RES/node/node"
cp "$CACHE/node-$NODE_VERSION-darwin-arm64/LICENSE" "$RES/node/LICENSE"
chmod 755 "$RES/node/node"

echo "== approval helper"
swiftc -O src/approve.swift -o "$PAYLOAD/bin/messengers-gate-approve"

echo "== launcher"
cp mac/launcher.sh "$APP/Contents/MacOS/messengers-gate"
chmod 755 "$APP/Contents/MacOS/messengers-gate"

echo "== icon"
ICONSET="$BUILD/AppIcon.iconset"
mkdir -p "$ICONSET"
swift mac/make-icon.swift "$BUILD/icon-1024.png"
for s in 16 32 128 256 512; do
  sips -z $s $s "$BUILD/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2)); sips -z $d $d "$BUILD/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$RES/AppIcon.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Messengers Gate</string>
  <key>CFBundleDisplayName</key><string>Messengers Gate</string>
  <key>CFBundleIdentifier</key><string>com.boorghany.messengers-gate</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleExecutable</key><string>messengers-gate</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

echo "== sign (ad hoc)"
codesign --force --deep --sign - "$APP"

echo "== dmg"
STAGE="$BUILD/dmg"
mkdir -p "$STAGE"
ditto "$APP" "$STAGE/Messengers Gate.app"
ln -s /Applications "$STAGE/Applications"
DMG="$BUILD/MessengersGate-$VERSION.dmg"
hdiutil create -volname "Messengers Gate $VERSION" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
rm -rf "$STAGE" "$ICONSET"
echo "built: $DMG"
