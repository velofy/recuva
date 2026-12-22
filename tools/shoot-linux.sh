#!/usr/bin/env bash
# Installs the Linux app, opens it on a screen that isn't there, and keeps a picture. For CI.
set -euo pipefail
sudo apt-get install -y ./dist/recuva-linux-app-amd64.deb xvfb imagemagick
Xvfb :77 -screen 0 1280x800x24 &
export DISPLAY=:77 RECUVA_PLAIN=1
sleep 2
recuva-desktop &
app=$!
sleep 15
pgrep -f "recuva ui"
import -window root shot-linux.png
colours=$(identify -format %k shot-linux.png)
kill $app
echo "colours: $colours"
[ "$colours" -gt 100 ] || { echo "the window is blank" >&2; exit 1; }
sleep 4
if pgrep -f "recuva ui"; then echo "the engine outlived its window" >&2; exit 1; fi
