#!/bin/sh
# Update-E2E-Test für Linux in Docker (AppImage, Architektur des Rechners): baut die aktuelle Version (AppImage +
# latest-linux*.yml nach dist/) und eine alte 0.0.1 (nach dist-alt/), startet die alte unter xvfb gegen einen lokalen
# Feed und prüft, dass sie sich selbst auf die neue Version bringt (test/e2e/aktualisierung-e2e.js). Dazu der Hinweis-Weg
# einer entpackten Installation (wie deb). Aufruf aus dem Projektordner: sh desktop/scripts/docker-update-e2e.sh
# (OHNE_BAU=1: vorhandene dist/ und dist-alt/ nehmen). Aufräumen: rm -rf desktop/node_modules desktop/.cache desktop/dist desktop/dist-alt
set -e
cd "$(dirname "$0")/.."
case "$(uname -m)" in aarch64|arm64) ARCH=arm64 ;; *) ARCH=x64 ;; esac
BILD=node:22.23.5-bookworm-slim
mkdir -p .cache
docker run --rm --shm-size=1g -v "$PWD":/d -w /d -e HOME=/d/.cache/home \
  -e ELECTRON_CACHE=/d/.cache/electron -e ELECTRON_BUILDER_CACHE=/d/.cache/builder \
  -e "UID_GID=$(id -u):$(id -g)" -e "ARCH=$ARCH" -e "OHNE_BAU=${OHNE_BAU:-}" "$BILD" sh -ec '
    trap "chown -R \"\$UID_GID\" /d/dist /d/dist-alt /d/node_modules /d/.cache 2>/dev/null || :" EXIT
    # zlib1g-dev: die AppImage-Laufzeit lädt libz.so (auf Desktops und GitHub-Runnern vorhanden)
    apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates binutils xz-utils xvfb xauth \
      libgtk-3-0 libnss3 libasound2 libgbm1 libxss1 libxtst6 libx11-6 libpng16-16 libatspi2.0-0 libdrm2 libxkbcommon0 \
      libsecret-1-0 libnotify4 dbus-x11 zlib1g-dev >/dev/null
    if [ -z "$OHNE_BAU" ]; then
      npm ci --no-audit --no-fund
      npm test
      rm -rf dist dist-alt
      npx electron-builder --linux AppImage --$ARCH --publish never
      npx electron-builder --linux AppImage --$ARCH --publish never -c.extraMetadata.version=0.0.1 -c.directories.output=dist-alt
    fi
    cat dist/latest-linux*.yml
    timeout 900 xvfb-run -a -s "-screen 0 1280x900x24" node test/e2e/aktualisierung-e2e.js --alt-ordner dist-alt
  '
