#!/usr/bin/env bash
# Chạy máy chủ ERP với cơ sở dữ liệu SQLite riêng để thử ứng dụng. Không đụng dữ liệu thật.
set -euo pipefail
cd "$(dirname "$0")/../../legacy/api"
export KIYOVN_DATA_DIR="${1:?thư mục dữ liệu thử}" USE_SQLITE=true HOST=0.0.0.0 PORT="${PORT:-3901}"
export CORS_ORIGIN=capacitor://localhost SEED_ADMIN_EMAIL=admin@mobile.test SEED_ADMIN_PASSWORD=MobileTest2027x
mkdir -p "$KIYOVN_DATA_DIR"
[ -f "$KIYOVN_DATA_DIR/kiyovn.sqlite" ] || node index.mjs --seed-admin
exec node index.mjs
