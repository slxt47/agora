#!/bin/sh
# Android-Release auf dem Server signieren und veröffentlichen – der Upload-Schlüssel verlässt den Server nie.
#
#   sh mobil/scripts/release-signieren.sh 1.1.0                    # Draft android-v1.1.0 signieren und veröffentlichen
#   sh mobil/scripts/release-signieren.sh --probe app.apk [ziel]   # nur signieren und prüfen, ohne GitHub (Test)
#
# Ablauf (docs/MOBIL.md, „Release“): Tag android-vX.Y.Z pushen → Workflow android.yml baut das unsignierte Release-APK
# und legt den Draft „Agora Android X.Y.Z“ mit agora-X.Y.Z-unsigned.apk an → dieses Skript
#   1. prüft die gh-Anmeldung und den Draft, wartet nötigenfalls auf den Workflow-Lauf, lädt die unsignierte APK
#      (SHA-256 = digest von GitHub);
#   2. holt apksigner aus Googles Build-Tools 36.0.0 (dl.google.com, Prüfsummen fest hier im Skript) nach
#      ~/.cache/agora-android/;
#   3. signiert in Docker (JDK 17, ohne Netz, Dateisystem nur lesend, Keystore nur lesend eingehängt; das Passwort liegt
#      nur in einer Datei in einem 0700-Temp-Ordner, nie auf der Kommandozeile oder in der Umgebung, und wird danach
#      gelöscht), prüft die Ausrichtung (zipalign-Regeln) vor und nach dem Signieren, die Signatur und vergleicht den
#      SHA-256 des Zertifikats mit fingerabdruck.txt – sonst Abbruch;
#   4. lädt agora-X.Y.Z.apk + SHA256SUMS hoch, löscht die unsignierte Datei, setzt die Notizen aus
#      mobil/RELEASE-NOTES.md und veröffentlicht mit --latest=false („Latest“ bleibt bei der Desktop-App).
# Wiederholbar: schon veröffentlicht → nichts zu tun; nach einem Abbruch macht der nächste Lauf dort weiter.
#
# Umgebung (optional): AGORA_ANDROID_GEHEIM (Vorgabe ~/geheim/agora-android: upload.jks, passwoerter.env,
# fingerabdruck.txt), AGORA_ANDROID_CACHE (~/.cache/agora-android), AGORA_REPO (slxt47/agora).
set -eu

REPO=${AGORA_REPO:-slxt47/agora}
GEHEIM=${AGORA_ANDROID_GEHEIM:-$HOME/geheim/agora-android}
CACHE=${AGORA_ANDROID_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/agora-android}
JDK=eclipse-temurin:17.0.21_9-jdk@sha256:fbe9d94debbe24e529acfe235b98f065edea050a2dc00129b7d86261ce3248c8
# Build-Tools 36.0.0 für Linux: SHA-1 aus https://dl.google.com/android/repository/repository2-3.xml
# (build-tools;36.0.0, host-os linux), SHA-256 und apksigner.jar beim Einrichten am 2.12.2026 daraus bestimmt
BT_URL=https://dl.google.com/android/repository/build-tools_r36_linux.zip
BT_SHA1=b0b6376977657e8ad9b969bacf4093601da2c6fb
BT_SHA256=5d9ac77fb6ff43d9da518a337b4fcf8f9097113df531d99ccefe80ef7ce8250b
APKSIGNER_SHA256=3716d9311e55d2b0918a2fd9d54ba9e406c5f6abeea700b287f11259bc163dec
ZIPALIGN_SHA256=c5f559e946de5a9e7d58792181db20383b228877812136bc469d97ae00a43b0a
BT=$CACHE/build-tools-36.0.0
SKRIPTE=$(cd "$(dirname "$0")" && pwd)
NOTIZEN=$SKRIPTE/../RELEASE-NOTES.md

fehler() { echo "✗ $*" >&2; exit 1; }
schritt() { echo "• $*"; }
gut() { echo "✓ $*"; }

aufruf() {
  sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//' >&2
  exit 2
}

PROBE=; EINGABE=; AUSGABE=; VER=
case "${1:-}" in
  --probe) PROBE=1; EINGABE=${2:-}; AUSGABE=${3:-}; [ -n "$EINGABE" ] || aufruf; [ -f "$EINGABE" ] || fehler "$EINGABE fehlt" ;;
  -h|--help|'') aufruf ;;
  *) VER=$1; [ $# -eq 1 ] || aufruf ;;
esac
if [ -z "$PROBE" ]; then
  echo "$VER" | grep -Eq '^[0-9]{1,4}\.[0-9]{1,2}\.[0-9]{1,2}$' || fehler "Version '$VER': erwartet X.Y.Z (Y, Z < 100)"
fi

command -v docker >/dev/null || fehler "docker fehlt"
for d in upload.jks passwoerter.env fingerabdruck.txt; do
  [ -s "$GEHEIM/$d" ] || fehler "$GEHEIM/$d fehlt (Schlüssel: sh mobil/scripts/schluessel-erzeugen.sh)"
done
SOLL_FP=$(tr -d ' \r\n' < "$GEHEIM/fingerabdruck.txt")
echo "$SOLL_FP" | grep -Eq '^([0-9A-F]{2}:){31}[0-9A-F]{2}$' || fehler "$GEHEIM/fingerabdruck.txt: kein SHA-256-Fingerabdruck"

# Ein Temp-Ordner für alles (0700); pw/ mit den Passwort-Dateien gibt es nur während des Signierens
umask 077
T=$(mktemp -d "${TMPDIR:-/tmp}/agora-signieren.XXXXXX")
chmod 700 "$T"
trap 'rm -rf "$T"' EXIT
trap 'exit 130' HUP INT TERM
mkdir "$T/arbeit"

# ---- Werkzeuge: apksigner (Java, läuft überall) und zipalign (nur x86_64) aus Googles Build-Tools ----
werkzeuge() {
  if [ ! -f "$BT/lib/apksigner.jar" ]; then
    schritt "Build-Tools 36.0.0 laden ($BT_URL)"
    mkdir -p "$CACHE"
    zip=$T/build-tools.zip
    curl -fsSL --proto '=https' --tlsv1.2 -o "$zip" "$BT_URL"
    echo "$BT_SHA1  $zip" | sha1sum -c --quiet - || fehler "SHA-1 der Build-Tools falsch"
    echo "$BT_SHA256  $zip" | sha256sum -c --quiet - || fehler "SHA-256 der Build-Tools falsch"
    rm -rf "$T/bt" "$BT.neu"
    unzip -q "$zip" 'android-16/lib/apksigner.jar' 'android-16/zipalign' 'android-16/lib64/libc++.so*' -d "$T/bt"
    mv "$T/bt/android-16" "$BT.neu" && rm -rf "$BT" && mv "$BT.neu" "$BT"
    chmod -R go-w "$BT"
    rm -f "$zip"
  fi
  # bei jedem Lauf: die eingehängten Werkzeuge sind noch dieselben
  echo "$APKSIGNER_SHA256  $BT/lib/apksigner.jar" | sha256sum -c --quiet - || fehler "$BT/lib/apksigner.jar verändert – Ordner löschen und neu laden"
  echo "$ZIPALIGN_SHA256  $BT/zipalign" | sha256sum -c --quiet - || fehler "$BT/zipalign verändert – Ordner löschen und neu laden"
  gut "apksigner und zipalign (Build-Tools 36.0.0) geprüft"
}

# ---- signieren <unsigniert.apk> <ziel.apk>: Fingerabdruck danach in $FP ----
signieren() {
  cp "$1" "$T/arbeit/unsigniert.apk"
  rm -f "$T/arbeit/signiert.apk" "$T/arbeit/zertifikat.txt"
  mkdir "$T/pw"
  sed -n 's/^AGORA_KEYSTORE_PASSWORT=//p' "$GEHEIM/passwoerter.env" | head -n1 > "$T/pw/ks"
  sed -n 's/^AGORA_KEY_PASSWORT=//p' "$GEHEIM/passwoerter.env" | head -n1 > "$T/pw/key"
  [ -s "$T/pw/ks" ] || { rm -rf "$T/pw"; fehler "AGORA_KEYSTORE_PASSWORT fehlt in $GEHEIM/passwoerter.env"; }
  [ -s "$T/pw/key" ] || cp "$T/pw/ks" "$T/pw/key"   # PKCS12: Key-Passwort = Keystore-Passwort
  alias=$(sed -n 's/^AGORA_KEY_ALIAS=//p' "$GEHEIM/passwoerter.env" | head -n1)
  alias=${alias:-agora}
  case "$alias" in *[!a-z0-9_-]*) rm -rf "$T/pw"; fehler "AGORA_KEY_ALIAS ungültig" ;; esac
  # Auf x86_64 zusätzlich Googles zipalign (braucht x86_64); die Java-Prüfung läuft immer
  za=0; [ "$(uname -m)" = x86_64 ] && za=1
  schritt "Signieren in Docker (ohne Netz)"
  status=0
  docker run --rm --network none --read-only --tmpfs /tmp:rw,size=64m --cap-drop ALL \
    --security-opt no-new-privileges --memory 1g --pids-limit 256 --user "$(id -u):$(id -g)" \
    -e HOME=/tmp -e "ALIAS=$alias" -e "ZA=$za" \
    -v "$GEHEIM/upload.jks:/k/upload.jks:ro" -v "$T/pw:/pw:ro" -v "$T/arbeit:/arbeit" \
    -v "$BT:/bt:ro" -v "$SKRIPTE/ZipAusrichtung.java:/w/ZipAusrichtung.java:ro" \
    "$JDK" sh -ec '
      za() { if [ "$ZA" = 1 ]; then /bt/zipalign -c -P 16 4 "$1" && echo "zipalign ok"; fi; }
      java /w/ZipAusrichtung.java /arbeit/unsigniert.apk
      za /arbeit/unsigniert.apk
      java -jar /bt/lib/apksigner.jar sign --v1-signing-enabled false --v2-signing-enabled true --v3-signing-enabled true \
        --ks /k/upload.jks --ks-type PKCS12 --ks-key-alias "$ALIAS" \
        --ks-pass file:/pw/ks --key-pass file:/pw/key --out /arbeit/signiert.apk /arbeit/unsigniert.apk
      java /w/ZipAusrichtung.java /arbeit/signiert.apk
      za /arbeit/signiert.apk
      java -jar /bt/lib/apksigner.jar verify --verbose --print-certs /arbeit/signiert.apk > /arbeit/zertifikat.txt
    ' > "$T/arbeit/protokoll.txt" 2>&1 || status=$?
  rm -rf "$T/pw"
  sed 's/^/    /' "$T/arbeit/protokoll.txt"
  [ "$status" -eq 0 ] && [ -s "$T/arbeit/signiert.apk" ] && [ -s "$T/arbeit/zertifikat.txt" ] || fehler "Signieren fehlgeschlagen"
  pruefen "$T/arbeit/zertifikat.txt"
  mv "$T/arbeit/signiert.apk" "$2"
}

# ---- pruefen <ausgabe von apksigner verify>: genau ein Signierer, v2/v3, Zertifikat = fingerabdruck.txt ----
pruefen() {
  grep -q '^Verifies$' "$1" || fehler "apksigner: Signatur ungültig"
  grep -q '^Number of signers: 1$' "$1" || fehler "apksigner: nicht genau ein Signierer"
  grep -Eq '^Verified using v2 scheme \(APK Signature Scheme v2\): true$' "$1" || fehler "apksigner: keine v2-Signatur"
  ist=$(sed -n 's/^Signer #1 certificate SHA-256 digest: //p' "$1" | head -n1 | tr 'a-f' 'A-F')
  soll=$(echo "$SOLL_FP" | tr -d ':')
  [ -n "$ist" ] && [ "$ist" = "$soll" ] || fehler "Zertifikat der APK ($ist) ist nicht das aus fingerabdruck.txt – nichts veröffentlicht"
  FP=$SOLL_FP
  gut "Signatur gültig (v2/v3), Zertifikat = fingerabdruck.txt ($FP)"
}

# ---- nur prüfen (schon signierte APK aus einem abgebrochenen Lauf) ----
nur_pruefen() {
  docker run --rm --network none --read-only --tmpfs /tmp:rw,size=64m --cap-drop ALL \
    --security-opt no-new-privileges --memory 1g --pids-limit 256 --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$(dirname "$1"):/arbeit:ro" -v "$BT:/bt:ro" \
    -v "$SKRIPTE/ZipAusrichtung.java:/w/ZipAusrichtung.java:ro" "$JDK" sh -ec "
      java /w/ZipAusrichtung.java /arbeit/$(basename "$1") >&2
      java -jar /bt/lib/apksigner.jar verify --verbose --print-certs /arbeit/$(basename "$1")
    " > "$T/arbeit/zertifikat.txt" || fehler "Prüfung von $(basename "$1") fehlgeschlagen"
  pruefen "$T/arbeit/zertifikat.txt"
}

# ======== Probe: nur lokal ========
if [ -n "$PROBE" ]; then
  werkzeuge
  if [ -z "$AUSGABE" ]; then
    AUSGABE=$(mktemp -d "${TMPDIR:-/tmp}/agora-probe.XXXXXX")/agora-probe.apk
  fi
  signieren "$EINGABE" "$AUSGABE"
  gut "Probe fertig: $AUSGABE (SHA-256 $(sha256sum "$AUSGABE" | cut -d' ' -f1)) – nichts hochgeladen"
  exit 0
fi

# ======== Release ========
TAG=android-v$VER
APK=agora-$VER.apk
UNSIGNIERT=agora-$VER-unsigned.apk
command -v gh >/dev/null || fehler "gh fehlt"
gh auth status >/dev/null 2>&1 || fehler "gh ist nicht angemeldet (gh auth login)"
[ -f "$NOTIZEN" ] || fehler "$NOTIZEN fehlt"

# Release als Zeilen „Feld Wert“ (auch Entwürfe – dafür braucht gh Schreibrechte am Repo)
release_lesen() {
  gh api "repos/$REPO/releases?per_page=100" --jq ".[] | select(.tag_name == \"$TAG\") |
    \"id \(.id)\", \"draft \(.draft)\", (.assets[] | \"asset \(.name) \(.digest // \"-\") \(.state)\")" > "$T/release.txt"
}
feld() { sed -n "s/^$1 //p" "$T/release.txt" | head -n1; }
hat() { grep -q "^asset $1 .* uploaded$" "$T/release.txt"; }
digest() { sed -n "s/^asset $1 sha256:\([0-9a-f]*\) .*/\1/p" "$T/release.txt" | head -n1; }

# Auf den Workflow-Lauf des Tags warten, falls er noch läuft
warten() {
  lauf=$(gh run list --repo "$REPO" --workflow android.yml --branch "$TAG" --limit 1 \
         --json databaseId,status,conclusion,url \
         --jq '.[0] // empty | "\(.databaseId) \(.status) \(if (.conclusion // "") == "" then "-" else .conclusion end) \(.url)"' \
         2>/dev/null || true)
  [ -n "$lauf" ] || fehler "Kein Release $TAG und kein Workflow-Lauf – Tag gepusht? (git push github $TAG)"
  set -- $lauf
  if [ "$2" != completed ]; then
    schritt "Workflow-Lauf $4 läuft noch – warte (höchstens 45 min)"
    i=0
    while [ "$i" -lt 135 ]; do
      sleep 20; i=$((i + 1))
      st=$(gh run view "$1" --repo "$REPO" --json status,conclusion --jq '"\(.status) \(.conclusion)"' 2>/dev/null || echo "? ?")
      case "$st" in completed*) set -- "$1" completed "${st#completed }" "$4"; break ;; esac
    done
  fi
  [ "$2" = completed ] || fehler "Workflow-Lauf nach 45 min nicht fertig: $4"
  [ "$3" = success ] || fehler "Workflow-Lauf ist '$3': $4"
  gut "Workflow-Lauf erfolgreich: $4"
}

release_lesen
if [ -z "$(feld id)" ] || { [ "$(feld draft)" = true ] && ! hat "$UNSIGNIERT" && ! hat "$APK"; }; then
  warten
  release_lesen
fi
[ -n "$(feld id)" ] || fehler "Kein Release $TAG gefunden"

if [ "$(feld draft)" = false ]; then
  if hat "$APK" && hat SHA256SUMS; then
    gut "$TAG ist schon veröffentlicht – nichts zu tun: https://github.com/$REPO/releases/tag/$TAG"
    exit 0
  fi
  fehler "$TAG ist veröffentlicht, aber ohne $APK/SHA256SUMS – bitte von Hand prüfen"
fi
gut "Draft $TAG gefunden"

werkzeuge
if hat "$UNSIGNIERT"; then
  schritt "$UNSIGNIERT laden"
  gh release download "$TAG" --repo "$REPO" --pattern "$UNSIGNIERT" --dir "$T/arbeit" --clobber
  d=$(digest "$UNSIGNIERT")
  if [ -n "$d" ]; then
    echo "$d  $T/arbeit/$UNSIGNIERT" | sha256sum -c --quiet - || fehler "SHA-256 von $UNSIGNIERT passt nicht zu GitHub"
  fi
  signieren "$T/arbeit/$UNSIGNIERT" "$T/arbeit/$APK"
else
  # früherer Lauf brach nach dem Hochladen ab: die signierte APK aus dem Draft nur prüfen
  schritt "$UNSIGNIERT ist schon weg – prüfe $APK aus dem Draft"
  gh release download "$TAG" --repo "$REPO" --pattern "$APK" --dir "$T/arbeit" --clobber
  nur_pruefen "$T/arbeit/$APK"
fi

(cd "$T/arbeit" && sha256sum -- "$APK" > SHA256SUMS)
{
  sed -e "s/{{VERSION}}/$VER/g" -e "s/{{SHA256}}/$FP/g" "$NOTIZEN"
  echo
  echo '### SHA256SUMS'
  echo
  echo '```'
  cat "$T/arbeit/SHA256SUMS"
  echo '```'
} > "$T/notizen.md"

schritt "Hochladen: $APK, SHA256SUMS"
gh release upload "$TAG" "$T/arbeit/$APK" "$T/arbeit/SHA256SUMS" --clobber --repo "$REPO"
if hat "$UNSIGNIERT"; then
  gh release delete-asset "$TAG" "$UNSIGNIERT" --yes --repo "$REPO"
fi
schritt "Notizen setzen und veröffentlichen (--latest=false)"
gh release edit "$TAG" --repo "$REPO" --title "Agora Android $VER" --notes-file "$T/notizen.md" \
  --draft=false --latest=false >/dev/null

# Gegenprobe: veröffentlicht, genau APK + SHA256SUMS, Prüfsumme stimmt
release_lesen
[ "$(feld draft)" = false ] || fehler "Release ist noch ein Entwurf"
[ "$(grep -c '^asset ' "$T/release.txt")" -eq 2 ] && hat "$APK" && hat SHA256SUMS || fehler "Release hat nicht genau $APK + SHA256SUMS"
[ "$(digest "$APK")" = "$(cut -d' ' -f1 "$T/arbeit/SHA256SUMS")" ] || fehler "SHA-256 von $APK auf GitHub weicht ab"
gut "Veröffentlicht: https://github.com/$REPO/releases/tag/$TAG – die Apps finden das Update innerhalb von ~12 h"
