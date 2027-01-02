#!/usr/bin/env bash
# Chạy kịch bản thử trên máy ảo đang mở. Dùng: e2e/run.sh <địa chỉ máy chủ nhìn từ máy ảo> <thư mục kết quả>
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$2" && cd "$2"
maestro test --test-output-dir "$PWD/maestro" --debug-output "$PWD/debug" -e SERVER="$1:3901" -e SERVER_BAD="$1:3999" "$here/smoke.yaml"
