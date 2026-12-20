#!/usr/bin/env bash
# Takes the design review screens on a running emulator, first from the base
# branch's app (checked out in base/) and then from this branch's app, with
# this branch's test APK, which holds DesignShotsTest.
set -euo pipefail

PKG=io.github.abooodbah.leandoc
mkdir -p screenshots
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk >/dev/null
adb shell settings put global sysui_demo_allowed 1
demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null; }
demo enter
demo clock -e hhmm 0900
demo battery -e level 100 -e plugged false
demo network -e wifi hide -e mobile hide -e airplane hide
demo notifications -e visible false

capture() {
  tag=$1
  apk=$2
  extra=${3:-}
  adb uninstall "$PKG" >/dev/null 2>&1 || true
  adb install -r "$apk" >/dev/null
  adb shell am instrument -w -e designShots "$tag" $extra \
    -e class "$PKG.DesignShotsTest" "$PKG.test/androidx.test.runner.AndroidJUnitRunner"
  adb pull "/sdcard/Android/data/$PKG/files/shots/$tag/." screenshots/
}

capture before base/app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk >/dev/null
capture after app/build/outputs/apk/debug/app-debug.apk

# The whole screen 320 dp wide (840 px at 2.625), so the app fills it.
adb shell wm size 840x1494
capture before-320dp base/app/build/outputs/apk/debug/app-debug.apk "-e fullScreen yes"
capture after-320dp app/build/outputs/apk/debug/app-debug.apk "-e fullScreen yes"
adb shell wm size reset
ls -l screenshots
