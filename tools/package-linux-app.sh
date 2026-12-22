#!/usr/bin/env bash
# Builds the Linux app: a window (rustc) around the engine that Rattle proved.
#
#   tools/package-linux-app.sh ENGINE     ENGINE is build/recuva-linux-x86_64
set -euo pipefail
cd "$(dirname "$0")/.."
engine=$1
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
cargo build --release --manifest-path desktop/Cargo.toml
root=target/deb
rm -rf $root && mkdir -p dist $root/DEBIAN $root/usr/{bin,lib/recuva,share/applications,share/icons/hicolor/scalable/apps,share/doc/recuva}
install -m755 "$engine" $root/usr/lib/recuva/recuva
install -m755 desktop/target/release/recuva-desktop $root/usr/lib/recuva/recuva-desktop
ln -s ../lib/recuva/recuva $root/usr/bin/recuva
ln -s ../lib/recuva/recuva-desktop $root/usr/bin/recuva-desktop
install -m644 assets/app-icon.svg $root/usr/share/icons/hicolor/scalable/apps/recuva.svg
install -m644 LICENSE $root/usr/share/doc/recuva/copyright
cat > $root/usr/share/applications/recuva.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=Recuva
Comment=Recover deleted files
Exec=recuva-desktop
Icon=recuva
Categories=System;Utility;
StartupWMClass=recuva-desktop
DESKTOP
cat > $root/DEBIAN/control <<CONTROL
Package: recuva
Version: $version
Architecture: amd64
Maintainer: Velofy <59671878+anishfyi@users.noreply.github.com>
Depends: libwebkit2gtk-4.1-0, libgtk-3-0t64 | libgtk-3-0
Recommends: pkexec | policykit-1
Section: utils
Priority: optional
Homepage: https://velofy.github.io/recuva/
Description: Recover deleted, formatted and lost files
 An app and a command line tool. The engine is proved memory safe.
CONTROL
dpkg-deb --root-owner-group --build $root dist/recuva-linux-app-amd64.deb
