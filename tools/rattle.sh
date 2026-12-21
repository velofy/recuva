#!/usr/bin/env bash
# Runs the Rattle compiler on this checkout, inside a Linux container with no network.
#
#   tools/rattle.sh check          compile without proofs (seconds)
#   tools/rattle.sh prove          prove the program memory safe, and build it at O3
#   tools/rattle.sh run ARGS..     run the last build
#   tools/rattle.sh shell CMD..    run a command in the container, with this checkout at /w
#
# See docs/BUILDING.md for how to set up the container.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
image=${RATTLE_IMAGE:-recuva-rattle-base}
volume=${RATTLE_VOLUME:-recuva-rattle}
home=/opt/rattle/rattle-x86_64-linux
mkdir -p "$root/build"

inside() {
  docker run --rm --network none --platform linux/amd64 -v "$volume":/opt/rattle:ro -v "$root":/w -w /w \
    -e RATTLE_HOME=$home -e XDG_CACHE_HOME=/tmp/cache "$image" bash -c "export PATH=$home/bin:\$PATH; $1"
}

# One proof at a time on this machine: each can take several gigabytes. The lock goes when
# its holder does.
if [ "${1:-}" = prove ] && [ -z "${RECUVA_LOCKED:-}" ]; then
  export RECUVA_LOCKED=1
  lock=${TMPDIR:-/tmp}/recuva-prove.lockfile
  if command -v lockf >/dev/null; then exec lockf -k "$lock" "$0" "$@"; fi
  if command -v flock >/dev/null; then exec flock "$lock" "$0" "$@"; fi
fi

command=${1:-check}
shift || true
case $command in
  check) inside "rattle-run --build-only --name recuva -o build/recuva-linux-unproved /w" ;;
  prove) inside "time rattle-run --proved --release --build-only --name recuva -o build/recuva-linux-x86_64 /w" ;;
  run) inside "build/recuva-linux-x86_64 $*" ;;
  shell) inside "$*" ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
