#!/usr/bin/env bash
# Gets a prebuilt Rattle compiler and unpacks it for tools/rattle.sh.
#
#   tools/setup-rattle.sh          into a Docker volume (macOS, or any system with Docker)
#   tools/setup-rattle.sh DIR      into a folder, on x86-64 Linux itself (CI)
#
# Anthropic publishes Rattle as source, and building it takes hours. This is an unofficial
# build of the unmodified source at commit 3237c1496 (github.com/mikamika06/rattleup). The
# digests are pinned here. The compiler's own digest is the same as that of an independent
# build by someone else (github.com/Decryptu/rattle-prebuilt), which is what a reproducible
# bootstrap should give. To trust neither, build it yourself from github.com/anthropics/rattle.
set -euo pipefail
url=https://github.com/mikamika06/rattleup/releases/download/rattle-3237c1496/rattle-x86_64-linux.tar.zst
archive_sha=71fce15c5c67b74e81a5236d9e5d1a3018adb6ad7244cd82bafa6cd810b3d78f
compiler_sha=f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0
here=$(cd "$(dirname "$0")" && pwd)

digest() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }
check() { [ "$(digest "$1")" = "$2" ] || { echo "setup-rattle: $1 has the wrong SHA-256" >&2; exit 1; }; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
echo "Downloading Rattle (925 MB)"
curl -fL --retry 3 -o "$tmp/rattle.tar.zst" "$url"
check "$tmp/rattle.tar.zst" "$archive_sha"

if [ $# -ge 1 ]; then
  mkdir -p "$1"
  tar --zstd -xf "$tmp/rattle.tar.zst" -C "$1"
  check "$1/rattle-x86_64-linux/bin/rattle" "$compiler_sha"
else
  docker build --platform linux/amd64 -t recuva-rattle-base -f "$here/Dockerfile" "$here"
  docker volume create recuva-rattle >/dev/null
  docker run --rm --network none --platform linux/amd64 -v recuva-rattle:/opt/rattle -v "$tmp":/in:ro \
    recuva-rattle-base bash -c "tar --zstd -xf /in/rattle.tar.zst -C /opt/rattle &&
      echo '$compiler_sha  /opt/rattle/rattle-x86_64-linux/bin/rattle' | sha256sum -c"
fi
echo "Rattle is ready. Try: tools/rattle.sh prove"
