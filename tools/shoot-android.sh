#!/usr/bin/env bash
# Runs the APK on an emulator: the first page, the trash, and a scan of a FAT card. For CI.
set -euxo pipefail
app=com.velofy.recuva
adb install dist/recuva-android.apk
adb shell appops set $app MANAGE_EXTERNAL_STORAGE allow
adb push card.img /sdcard/Download/card.img
adb push photo.jpg "/sdcard/Pictures/.trashed-4102444800-holiday.jpg"
adb shell am start -W -n $app/.MainActivity; sleep 4
adb exec-out screencap -p > shot-android-1.png
adb shell uiautomator dump /sdcard/ui.xml
tap() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null; read -r x y < <(adb shell cat /sdcard/ui.xml | python3 -c "
import re,sys
m=re.search(r'text=\"$1\"[^>]*?bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]',sys.stdin.read()); print((int(m[1])+int(m[3]))//2,(int(m[2])+int(m[4]))//2)"); adb shell input tap $x $y; }
tap "Look in the trash"; sleep 4
adb exec-out screencap -p > shot-android-2.png
tap "Select all"; tap "Restore"; sleep 4
adb shell ls /sdcard/Pictures/holiday.jpg
adb shell am force-stop $app
adb shell am start -W -n $app/.MainActivity --es open plain; sleep 10
adb exec-out screencap -p > shot-android-3.png
adb shell "ps -A | grep -E 'recuva|velofy'" || true
adb logcat -d -b crash | tail -40
adb logcat -d | grep -iE "velofy|recuva" | tail -30
adb shell pidof $app
# The engine itself, as the app would use it.
adb push target/android/lib/x86_64/librecuva.so /data/local/tmp/recuva && adb shell chmod 755 /data/local/tmp/recuva
adb shell "HOME=/sdcard /data/local/tmp/recuva recover /sdcard/Download/card.img --to /data/local/tmp/out"
adb shell "find /data/local/tmp/out -name '*.jpg' | head"
adb shell "find /data/local/tmp/out -name '*.jpg' | grep -q ."
# Whether something ended the app since, and what. An update of the system's web view does that too.
adb logcat -d | grep -E "Killing|Force stopping" | grep recuva || true
adb shell pidof $app || echo "the app is gone"
