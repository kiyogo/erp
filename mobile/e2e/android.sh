#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$PWD/e2e-android"; mkdir -p "$out"
adb install -r "$1" || exit 1
adb logcat -c
"$here/run.sh" 10.0.2.2 "$out"; result=$?
adb exec-out screencap -p > "$out/cuoi.png"
adb logcat -d > "$out/logcat.txt"
adb shell ls -l /sdcard/Download | tee "$out/download.txt"
if [ $result -eq 0 ] && ! grep -q xlsx "$out/download.txt"; then echo "Không thấy tệp Excel trong Tải về"; result=1; fi
exit $result
