#!/bin/sh
# Barrierefreiheit (WCAG 2.1 AA, axe-core 4.14.1 aus tests/e2e/axe/, nur im Test injiziert): Wegwerf-Testinstanz bauen,
# alle wichtigen Ansichten hell + dunkel, 1440 px + 390 px, Deutsch + Englisch prüfen, aufräumen. Exit 1 bei
# serious/critical, Ablauffehler oder Überlauf. Bilder + barriere.json landen in tests/e2e/bilder/.
#   sh tests/e2e/barriere.sh
#   APP_PORT=8361 LK_PORT=7970 sh tests/e2e/barriere.sh      eigene Ports, wenn andere Läufe parallel laufen
#   LAEUFE=mobil-en sh tests/e2e/barriere.sh                 nur einzelne Läufe (desktop-de, mobil-de, mobil-en, desktop-en)
set -e
cd "$(dirname "$0")"
export APP_PORT=${APP_PORT:-8171} LK_PORT=${LK_PORT:-7940}
export KI_PORT=${KI_PORT:-$((APP_PORT+5))}
export COMPOSE_PROJECT_NAME="agora-barriere-$APP_PORT"
export LK_CONFIG="/tmp/agora-livekit-barriere-$APP_PORT.yaml"
# axe-core in fester Version (package-lock.json) – nie aus einem CDN
if [ ! -f axe/node_modules/axe-core/axe.min.js ]; then
  docker run --rm -v "$PWD/axe:/x" -w /x node:22.23.5-alpine sh -c "npm ci --ignore-scripts --no-audit --no-fund >/dev/null 2>&1; s=\$?; chown -R $(id -u):$(id -g) /x; exit \$s"
fi
sed -e "s/^port: 7980/port: $LK_PORT/; s/tcp_port: 7981/tcp_port: $((LK_PORT+1))/; s/udp_port: 7982/udp_port: $((LK_PORT+2))/" livekit-test.yaml > "$LK_CONFIG"
chmod 644 "$LK_CONFIG"
mkdir -p bilder
docker compose -f docker-compose.test.yml up -d --build
trap 'docker compose -f docker-compose.test.yml down -v >/dev/null 2>&1; rm -f "$LK_CONFIG"' EXIT
i=0; until curl -sf "http://127.0.0.1:$APP_PORT/api/gesund" >/dev/null; do i=$((i+1)); [ $i -gt 60 ] && { echo "App startet nicht"; exit 1; }; sleep 1; done
docker build -q -t agora-playwright:1.64.1 -f Dockerfile.playwright . >/dev/null
docker run --rm --network host --ipc=host -v "$PWD:/e2e" -v "$PWD/axe/node_modules/axe-core:/axe:ro" \
  -e "BASIS=http://127.0.0.1:$APP_PORT" -e AUSGABE=/e2e/bilder/ -e "LAEUFE=${LAEUFE:-}" -e "BILDER=${BILDER:-1}" \
  agora-playwright:1.64.1 python3 -u /e2e/barriere.py
