#!/usr/bin/env bash
# Builds the macOS release: one command line tool for both processors, and the app.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist/recuva
for target in aarch64-apple-darwin x86_64-apple-darwin; do
  MACOSX_DEPLOYMENT_TARGET=11.0 cargo build --release --target "$target"
done
lipo -create -output dist/recuva/recuva target/{aarch64,x86_64}-apple-darwin/release/recuva
codesign --force --sign - dist/recuva/recuva
cp README.md LICENSE dist/recuva/
tar -C dist -czf dist/recuva-macos-universal.tar.gz recuva
if [ -x desktop/bundle-macos.sh ]; then
  desktop/bundle-macos.sh dist/recuva/recuva dist
fi
rm -r dist/recuva
ls -l dist
