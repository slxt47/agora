# syntax=docker/dockerfile:1
# Agora – Frontend (Vite) + API (FastAPI). Läuft als Nicht-root, Dateisystem nur lesbar außer /daten.

FROM --platform=$BUILDPLATFORM node:22.23.5-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY web/ ./
RUN npm run build

FROM python:3.14.10-slim@sha256:9aaa474097d094040649f2162a627c0049b408f52138d980916788d80f04802f AS basis
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN pip install --root-user-action=ignore -r requirements.txt
COPY VERSION ./VERSION
COPY app ./app
COPY --from=web /web/dist ./web/dist

# Tests: docker build --target test -t agora:test . && docker run --rm agora:test
FROM basis AS test
COPY requirements-test.txt .
RUN pip install --root-user-action=ignore -r requirements-test.txt
COPY tests ./tests
ENV AGORA_TEST=1 AGORA_DATEN=/tmp/daten AGORA_WEB=/srv/web/dist
CMD ["python", "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests", "--ignore=tests/browser_e2e.py"]

FROM basis AS laufzeit
RUN python -m pip uninstall -y --root-user-action=ignore pip setuptools 2>/dev/null; rm -rf /usr/local/lib/python3.14/site-packages/pip* /usr/local/bin/pip*
ENV AGORA_DATEN=/daten AGORA_WEB=/srv/web/dist
USER 1000:1000
EXPOSE 8110
# Release-Images (.github/workflows/release.yml) setzen die Version aus dem Git-Tag; sonst gilt die Datei VERSION.
ARG AGORA_VERSION=""
ENV AGORA_VERSION=${AGORA_VERSION}
LABEL org.opencontainers.image.title="Agora" org.opencontainers.image.description="Videokonferenzen mit eigenem LiveKit" \
      org.opencontainers.image.source="https://github.com/slxt47/agora" org.opencontainers.image.licenses="Elastic-2.0"
HEALTHCHECK --interval=60s --timeout=5s --start-period=15s --retries=3 \
  CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8110/api/gesund', timeout=4).status == 200 else 1)"]
CMD ["uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8110", "--workers", "1", "--no-access-log", "--no-server-header", "--timeout-keep-alive", "15"]
