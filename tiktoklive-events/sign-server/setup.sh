#!/usr/bin/env bash
# Cai dat sign server carcabot/tiktok-signature (ban da kiem chung)
# Chay tu thu muc tiktoklive-events:  bash sign-server/setup.sh
set -e
COMMIT="28f16b3ad9bbec42beee4d15e24046a4205cf2f3"
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HERE/carcabot"

if [ ! -f "$DEST/server.mjs" ]; then
  git clone https://github.com/carcabot/tiktok-signature.git "$DEST"
fi
cd "$DEST"
git checkout "$COMMIT"
npm install

# Va /fetch: tra them data_b64 (base64) thay vi chi text - tranh hong
# du lieu protobuf nhi phan khi fetch qua browser cua signer.
node "$HERE/patch-fetch.mjs" "$DEST"
echo "Xong. Kiem tra: chay 'node server.mjs' trong sign-server/carcabot roi mo http://127.0.0.1:8080/health"
