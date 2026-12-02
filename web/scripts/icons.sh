#!/bin/sh
# App-Icons der slxt-Icon-Familie (seit 02.12.2026) aus scripts/icon.svg rendern – einmalig nach einer Logo-Änderung,
# die Ergebnisse liegen im Repo (public/icons/). Chromium aus dem E2E-Image, ohne Netz; gleiche Quelle = gleiche Pixel.
# Quelle der Familie: ~/startseite/web/icons/marken/slxt-agora.svg (scripts/icon.svg ist eine Kopie davon).
set -eu
cd "$(dirname "$0")/.."
BILD="${AGORA_PLAYWRIGHT:-agora-playwright:1.64.1}"
mkdir -p public/icons
docker run --rm --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/scripts:/s:ro" -v "$PWD/public/icons:/icons" "$BILD" \
  python3 /s/favicons.py /s/icon.svg /icons/icon.svg=svg /icons/apple-touch-icon.png=180:voll \
    /icons/icon-192.png=192 /icons/icon-512.png=512 /icons/icon-maskable-192.png=192:maskable /icons/icon-maskable-512.png=512:maskable
# Prüfung wie im Build (kein Node auf dem Server → im Node-Image)
if command -v node >/dev/null 2>&1; then node scripts/icons.mjs
else docker run --rm --network none -v "$PWD:/w:ro" -w /w "${AGORA_NODE:-node:22.23.5-alpine}" node scripts/icons.mjs; fi
