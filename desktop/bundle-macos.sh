#!/usr/bin/env bash
# Makes dist/Recuva.app: the window, the engine beside it, and the icon.
#
#   desktop/bundle-macos.sh            for this Mac's processor
#   desktop/bundle-macos.sh universal  for Apple silicon and Intel
#
# The app is signed for this Mac only. To give it to others, sign it with a Developer ID and
# have Apple notarize it.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
app=$root/dist/Recuva.app
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# build <folder> <program>: puts the program into the app.
build() {
  local folder=$1 program=$2 target parts=()
  if [ "${kind:-}" = universal ]; then
    for target in aarch64-apple-darwin x86_64-apple-darwin; do
      (cd "$folder" && cargo build --release --target "$target" --target-dir "$root/target/bundle")
      parts+=("$root/target/bundle/$target/release/$program")
    done
    lipo -create "${parts[@]}" -output "$app/Contents/MacOS/$program"
  else
    (cd "$folder" && cargo build --release --target-dir "$root/target/bundle")
    cp "$root/target/bundle/release/$program" "$app/Contents/MacOS/$program"
  fi
}

kind=${1:-}
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
build "$root" recuva
build "$root/desktop" recuva-desktop

# The logo on the rounded square that Mac icons have, at each size that macOS asks for.
swift desktop/icon.swift src/ui/logo.svg "$work/icon.iconset"
iconutil -c icns "$work/icon.iconset" -o "$app/Contents/Resources/Recuva.icns"

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Recuva</string>
  <key>CFBundleDisplayName</key><string>Recuva</string>
  <key>CFBundleIdentifier</key><string>com.velofy.recuva</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleExecutable</key><string>recuva-desktop</string>
  <key>CFBundleIconFile</key><string>Recuva</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>13.3</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.utilities</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Velofy. MIT license.</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSRemovableVolumesUsageDescription</key><string>Recuva reads the disk that you choose, to find deleted files on it.</string>
  <key>NSDesktopFolderUsageDescription</key><string>Recuva saves recovered files where you choose.</string>
  <key>NSDocumentsFolderUsageDescription</key><string>Recuva saves recovered files where you choose.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>Recuva saves recovered files where you choose.</string>
</dict>
</plist>
PLIST
plutil -lint -s "$app/Contents/Info.plist"
codesign --force --sign - "$app/Contents/MacOS/recuva"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
echo "$app"
