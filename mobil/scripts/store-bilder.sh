#!/bin/sh
# Bilder für den Play-Store-Eintrag neu erzeugen: Telefon-Screenshots (de-DE, en-US), Feature-Grafik 1024×500 und
# Store-Symbol 512×512 nach mobil/store/metadata/android/<sprache>/images/ (Fastlane-Namen).
# Quelle ist eine Wegwerf-Testinstanz wie in tests/e2e/lauf.sh (echte LiveKit, App im Testmodus, nur 127.0.0.1),
# gezeichnet mit Playwright/Chromium (mobile Emulation, Kamera-Attrappe aus selbst erzeugten Y4M-Bildern).
# Aufruf aus dem Projektordner: sh mobil/scripts/store-bilder.sh
# Eigene Ports (Vorgabe 8341/7950, LiveKit nutzt LK_PORT, +1 TCP, +2 UDP): APP_PORT=… LK_PORT=… sh mobil/scripts/store-bilder.sh
# Nur einzelne Teile: TEILE="grafik" bzw. "de-DE en-US grafik" (Vorgabe).
set -e
cd "$(dirname "$0")/../.."
WURZEL=$PWD
export APP_PORT=${APP_PORT:-8341} LK_PORT=${LK_PORT:-7950}
export KI_PORT=${KI_PORT:-$((APP_PORT+5))}
export COMPOSE_PROJECT_NAME="agora-store-$APP_PORT"
export LK_CONFIG="/tmp/agora-livekit-store-$APP_PORT.yaml"
cd tests/e2e
sed -e "s/^port: 7980/port: $LK_PORT/; s/tcp_port: 7981/tcp_port: $((LK_PORT+1))/; s/udp_port: 7982/udp_port: $((LK_PORT+2))/" livekit-test.yaml > "$LK_CONFIG"
chmod 644 "$LK_CONFIG"
docker compose -f docker-compose.test.yml up -d --build
trap 'docker compose -f docker-compose.test.yml down -v >/dev/null 2>&1; rm -f "$LK_CONFIG"' EXIT
i=0; until curl -sf "http://127.0.0.1:$APP_PORT/api/gesund" >/dev/null; do i=$((i+1)); [ $i -gt 60 ] && { echo "App startet nicht"; exit 1; }; sleep 1; done
docker build -q -t agora-playwright:1.64.1 -f Dockerfile.playwright . >/dev/null
# Eigene Benutzerkennung: die Bilder gehören danach dir, nicht root
docker run --rm --network host --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$WURZEL/mobil:/mobil" -e "BASIS=http://127.0.0.1:$APP_PORT" -e "TEILE=${TEILE:-de-DE en-US grafik}" \
  agora-playwright:1.64.1 python3 -u /mobil/scripts/store_bilder.py
