#!/bin/sh
# Leistungsmessung (docs/LEISTUNG.md) gegen eine Wegwerf-Testinstanz – nie gegen Produktion.
#   sh tests/e2e/leistung.sh seiten     LCP/TBT/CLS für Start- und Beitrittsseite (Handy-Profil, ca. 2 min)
#   sh tests/e2e/leistung.sh speicher   JS-Heap/Listener im Meeting mit 3 Gästen (MINUTEN=10, ca. 12 min)
#   APP_PORT=8361 LK_PORT=7970 sh tests/e2e/leistung.sh seiten   eigene Ports, wenn andere Läufe parallel laufen
# Ergebnis: tests/e2e/bilder/leistung-<messung>.json
set -e
cd "$(dirname "$0")"
MESSUNG=${1:-seiten}
export APP_PORT=${APP_PORT:-8141} LK_PORT=${LK_PORT:-7950}
export KI_PORT=${KI_PORT:-$((APP_PORT+5))}
export COMPOSE_PROJECT_NAME="agora-leistung-$APP_PORT"
export LK_CONFIG="/tmp/agora-livekit-leistung-$APP_PORT.yaml"
sed -e "s/^port: 7980/port: $LK_PORT/; s/tcp_port: 7981/tcp_port: $((LK_PORT+1))/; s/udp_port: 7982/udp_port: $((LK_PORT+2))/" livekit-test.yaml > "$LK_CONFIG"
chmod 644 "$LK_CONFIG"
mkdir -p bilder
docker compose -f docker-compose.test.yml up -d --build
trap 'docker compose -f docker-compose.test.yml down -v >/dev/null 2>&1; rm -f "$LK_CONFIG"' EXIT
i=0; until curl -sf "http://127.0.0.1:$APP_PORT/api/gesund" >/dev/null; do i=$((i+1)); [ $i -gt 60 ] && { echo "App startet nicht"; exit 1; }; sleep 1; done
docker build -q -t agora-playwright:1.64.1 -f Dockerfile.playwright . >/dev/null
docker run --rm --network host --ipc=host -v "$PWD:/e2e" -e "BASIS=http://127.0.0.1:$APP_PORT" -e AUSGABE=/e2e/bilder/ \
  -e "MESSUNG=$MESSUNG" -e "MINUTEN=${MINUTEN:-10}" agora-playwright:1.64.1 python3 -u /e2e/leistung.py
