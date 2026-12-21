#!/usr/bin/env bash
# A fast test of the whole path: make small images, check the harness, score recuva. For CI on Linux.
#
#   tests/images/smoke.sh RECUVA [LEAST]
#
# Fails if recuva ends with an error on any image, or brings back less than LEAST percent of the intact
# files (default 0) over all of them. It mounts loop devices, so it needs root or sudo without a password.
# Needs python3, dosfstools, e2fsprogs, ntfs-3g. With ffmpeg, libjpeg-turbo-progs and webp the corpus
# also has pictures, sound and video. exfatprogs is used if the kernel has exFAT.
set -euo pipefail
tool=$(realpath "$1")
least=${2:-0}
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/recuva-smoke.XXXXXX")
root=()
[ "$(id -u)" = 0 ] || root=(sudo -n)
trap '"${root[@]}" rm -rf "$work"' EXIT
export PYTHONDONTWRITEBYTECODE=1

systems=ext3,ext4,ntfs,fat16,fat32
"${root[@]}" modprobe exfat 2>/dev/null || true
if command -v mkfs.exfat >/dev/null && grep -qw exfat /proc/filesystems; then
  systems=$systems,exfat
fi
"${root[@]}" python3 "$here/build.py" "$work" --small --here --systems "$systems,raw" --scenarios deleted,formatted,whole
"${root[@]}" chown -R "$(id -u):$(id -g)" "$work"
python3 "$here/check_harness.py" "$work"
python3 "$here/score.py" "$tool" "$work" --least "$least"
