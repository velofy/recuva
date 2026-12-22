#!/usr/bin/env bash
# Installs the Linux app, opens it on a screen that isn't there, and keeps a picture. For CI.
set -euo pipefail
sudo apt-get install -y ./dist/recuva-linux-app-amd64.deb xvfb imagemagick
RECUVA_PLAIN=1 xvfb-run -a -s "-screen 0 1280x800x24" bash -c 'recuva-desktop & p=$!; sleep 12; pgrep -f "recuva ui" ; import -window root shot-linux.png; kill $p'
sleep 3
! pgrep -f "recuva ui"
