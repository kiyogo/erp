#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$PWD/e2e-android"; mkdir -p "$out"
adb install -r "$1" || exit 1
adb logcat -c
# Máy ảo vừa bật còn bận; chỉ chạy lại khi mất kết nối adb, không chạy lại khi ứng dụng sai.
sleep 45
for attempt in 1 2 3; do
  "$here/run.sh" 10.0.2.2 "$out/lan-$attempt"; result=$?
  [ $result -ne 0 ] && grep -rqE "DeviceServerDied|device offline" "$out/lan-$attempt" || break
  adb wait-for-device; sleep 20
done
adb exec-out screencap -p > "$out/cuoi.png"
adb logcat -d > "$out/logcat.txt"
adb shell ls -l /sdcard/Download | tee "$out/download.txt"
if [ $result -eq 0 ] && ! grep -q xlsx "$out/download.txt"; then echo "Không thấy tệp Excel trong Tải về"; result=1; fi
exit $result
