#!/bin/sh
# Android-App lokal bauen und testen (Docker, JDK 17) – auch auf dem aarch64-Server.
#
#   sh mobil/scripts/lokal-bauen.sh                                   # Unit-Tests + Debug- und Release-APK (unsigniert)
#   sh mobil/scripts/lokal-bauen.sh testDebugUnitTest                 # beliebige Gradle-Aufgaben
#
# Alles Heruntergeladene liegt in ~/.cache/agora-android/ (SDK, Gradle, aapt2), geprüft gegen feste Prüfsummen bzw. die
# Prüfsummen aus Googles Repository-Liste. Googles aapt2 gibt es für Linux nur als x86_64: auf aarch64 läuft es im
# Container über qemu-user (nur im Container – am Host wird nichts eingerichtet, kein binfmt).
# Sparsam mit dem Speicher: Gradle ohne Daemon, höchstens 2 Worker, Container höchstens 3 GB.
# Ergebnis: mobil/android/app/build/outputs/apk/{debug/app-debug.apk,release/app-release-unsigned.apk}
set -eu
cd "$(dirname "$0")/../android"
CACHE=${AGORA_ANDROID_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/agora-android}
JDK=eclipse-temurin:17.0.21_9-jdk@sha256:fbe9d94debbe24e529acfe235b98f065edea050a2dc00129b7d86261ce3248c8
BILD=agora-android-bau:lokal
# cmdline-tools 19.0 (reines Java; in 23.0 ruft sdkmanager ein x86_64-Programm auf, das auf arm64 nicht läuft)
CLT=commandlinetools-linux-13114758_latest.zip
CLT_SHA1=5fdcc763663eefb86a5b8879697aa6088b041e70
CLT_SHA256=7ec965280a073311c339e571cd5de778b9975026cfcbe79f2b1cdcb1e15317ee
[ $# -gt 0 ] || set -- testDebugUnitTest assembleDebug assembleRelease

command -v docker >/dev/null || { echo "docker fehlt" >&2; exit 1; }
mkdir -p "$CACHE/dl" "$CACHE/gradle" "$CACHE/android-user"

laden() {  # laden <url> <datei> <sha1> [sha256]
  [ -s "$CACHE/dl/$2" ] || curl -fsSL --proto '=https' --tlsv1.2 -o "$CACHE/dl/$2.teil" "$1"
  [ -s "$CACHE/dl/$2" ] || mv "$CACHE/dl/$2.teil" "$CACHE/dl/$2"
  echo "$3  $CACHE/dl/$2" | sha1sum -c --quiet - || { rm -f "$CACHE/dl/$2"; echo "Prüfsumme von $2 falsch" >&2; exit 1; }
  [ -z "${4:-}" ] || echo "$4  $CACHE/dl/$2" | sha256sum -c --quiet - || { rm -f "$CACHE/dl/$2"; echo "SHA-256 von $2 falsch" >&2; exit 1; }
}

# Bau-Image: JDK + (nur für aarch64 nötig) qemu-user mit x86_64-Bibliotheken für aapt2
if ! docker image inspect "$BILD" >/dev/null 2>&1; then
  echo "Bau-Image $BILD anlegen …"
  printf '%s\n' "FROM $JDK" \
    'RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends unzip qemu-user \' \
    '    libc6-amd64-cross libgcc-s1-amd64-cross libstdc++6-amd64-cross && rm -rf /var/lib/apt/lists/*' \
    | docker build -q -t "$BILD" - >/dev/null
fi

# Android SDK (Plattform 36, Build-Tools 36.0.0 wie im Workflow; 35.0.0 ist die Vorgabe von AGP 8.9)
if [ ! -d "$CACHE/sdk/platforms/android-36" ] || [ ! -d "$CACHE/sdk/build-tools/36.0.0" ] || [ ! -d "$CACHE/sdk/build-tools/35.0.0" ]; then
  echo "Android SDK nach $CACHE/sdk …"
  laden "https://dl.google.com/android/repository/$CLT" "$CLT" "$CLT_SHA1" "$CLT_SHA256"
  rm -rf "$CACHE/sdk/cmdline-tools" && mkdir -p "$CACHE/sdk/cmdline-tools"
  unzip -q "$CACHE/dl/$CLT" -d "$CACHE/sdk/cmdline-tools" && mv "$CACHE/sdk/cmdline-tools/cmdline-tools" "$CACHE/sdk/cmdline-tools/latest"
  docker run --rm --memory 1500m --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$CACHE/sdk:/sdk" "$BILD" sh -ec '
    yes | /sdk/cmdline-tools/latest/bin/sdkmanager --sdk_root=/sdk --licenses >/dev/null 2>&1 || true
    /sdk/cmdline-tools/latest/bin/sdkmanager --sdk_root=/sdk "platforms;android-36" "build-tools;36.0.0" "build-tools;35.0.0" >/dev/null'
fi

# aapt2 passend zur AGP-Version (auf x86_64 lädt Gradle es selbst)
UEBERSCHREIBEN=
if [ "$(uname -m)" != x86_64 ]; then
  agp=$(sed -n "s/.*com.android.tools.build:gradle:\([0-9.]*\)'.*/\1/p" build.gradle)
  ver=$(curl -fsSL --proto '=https' "https://dl.google.com/android/maven2/com/android/tools/build/aapt2/maven-metadata.xml" \
        | grep -o "<version>$agp-[0-9]*</version>" | sed 's/<[^>]*>//g' | tail -n1)
  [ -n "$ver" ] || { echo "aapt2 für AGP $agp nicht gefunden" >&2; exit 1; }
  # AGP verlangt eine Datei namens aapt2: davor ein Starter, der das x86_64-Programm über qemu-user aufruft
  if [ ! -x "$CACHE/aapt2-$ver/x86/aapt2" ]; then
    url="https://dl.google.com/android/maven2/com/android/tools/build/aapt2/$ver/aapt2-$ver-linux.jar"
    laden "$url" "aapt2-$ver.jar" "$(curl -fsSL --proto '=https' "$url.sha1")"
    rm -rf "$CACHE/aapt2-$ver" && mkdir -p "$CACHE/aapt2-$ver/x86"
    unzip -q "$CACHE/dl/aapt2-$ver.jar" aapt2 -d "$CACHE/aapt2-$ver/x86"
    chmod +x "$CACHE/aapt2-$ver/x86/aapt2"
  fi
  printf '#!/bin/sh\nexec qemu-x86_64 -L /usr/x86_64-linux-gnu /aapt2/x86/aapt2 "$@"\n' > "$CACHE/aapt2-$ver/aapt2"
  chmod +x "$CACHE/aapt2-$ver/aapt2"
  UEBERSCHREIBEN="-v $CACHE/aapt2-$ver:/aapt2:ro"
  set -- -Pandroid.aapt2FromMavenOverride=/aapt2/aapt2 "$@"
fi

# shellcheck disable=SC2086  # UEBERSCHREIBEN ist absichtlich leer oder zwei Wörter
docker run --rm --memory 3g --cpus 4 --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e ANDROID_HOME=/sdk -e ANDROID_USER_HOME=/android-user -e GRADLE_USER_HOME=/gradle -e GRADLE_OPTS=-Xmx256m \
  -v "$CACHE/sdk:/sdk" -v "$CACHE/gradle:/gradle" -v "$CACHE/android-user:/android-user" $UEBERSCHREIBEN \
  -v "$PWD:/p" -w /p "$BILD" \
  sh -c 'chmod +x gradlew && ./gradlew --no-daemon --console=plain -Dorg.gradle.workers.max=2 "$@"' gradle "$@"
