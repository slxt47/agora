#!/bin/sh
# Upload-Schlüssel für die Android-App (Play Store) erzeugen – einmalig, von Florian auszuführen.
#
#   sh mobil/scripts/schluessel-erzeugen.sh            # legt ~/geheim/agora-android/ an
#   ZIEL=/anderer/ordner sh mobil/scripts/schluessel-erzeugen.sh
#
# Erzeugt mit keytool (JDK 17 in Docker, läuft auch auf aarch64; ohne Netz im Container):
#   upload.jks          PKCS12-Keystore, RSA 4096, Alias $ALIAS, gültig 10000 Tage (~27 Jahre; Play verlangt > 2033)
#   upload.jks.b64      derselbe Keystore als Base64 (Inhalt für das Secret ANDROID_KEYSTORE_B64)
#   passwoerter.env     zufälliges Passwort (PKCS12: Store- und Key-Passwort sind gleich)
#   fingerabdruck.txt   SHA-256 des Zertifikats (öffentlich, für AGORA_ANDROID_SHA256)
# Ordner 700, Dateien 600. Passwörter erscheinen nie auf dem Bildschirm, nur in passwoerter.env.
# Am Ende stehen die `gh secret set …`-Befehle (lesen die Werte aus den Dateien, nichts landet in der Shell-Historie).
# Den Ordner zusätzlich sicher sichern (z. B. Vaultwarden-Anhang): ohne Upload-Schlüssel keine Updates, bis Google
# ihn auf Antrag zurücksetzt (geht nur mit Play-App-Signatur, die die Play Console standardmäßig nutzt).
set -eu
ZIEL=${ZIEL:-$HOME/geheim/agora-android}
ALIAS=${ALIAS:-agora}
REPO=${REPO:-slxt47/agora}
JDK=eclipse-temurin:17.0.21_9-jdk
DNAME=${DNAME:-CN=Agora, O=slxt, C=DE}

case "$ALIAS" in *[!a-z0-9_-]*|'') echo "ALIAS nur aus a-z, 0-9, _ und -" >&2; exit 2 ;; esac
if [ -e "$ZIEL/upload.jks" ]; then
  echo "$ZIEL/upload.jks gibt es schon – nicht überschrieben. Einen Upload-Schlüssel erzeugt man nur einmal." >&2
  exit 1
fi
command -v docker >/dev/null || { echo "docker fehlt" >&2; exit 1; }

umask 077
mkdir -p "$ZIEL"
chmod 700 "$ZIEL"
ZIEL=$(cd "$ZIEL" && pwd)

# 32 Zeichen aus [A-Za-z0-9] (~190 Bit), ohne Zeichen, die in Shell oder Gradle stören
pw=$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32)
[ ${#pw} -eq 32 ] || { echo "Zufallspasswort fehlgeschlagen" >&2; exit 1; }
{
  echo "# Agora Android Upload-Schlüssel – GEHEIM, nie ins Repo. PKCS12: Store- und Key-Passwort sind gleich."
  echo "AGORA_KEYSTORE_PASSWORT=$pw"
  echo "AGORA_KEY_PASSWORT=$pw"
  echo "AGORA_KEY_ALIAS=$ALIAS"
} > "$ZIEL/passwoerter.env"
unset pw
chmod 600 "$ZIEL/passwoerter.env"

# Passwort nur über die Umgebung an keytool (:env), nie als Argument (sonst in `ps` sichtbar)
docker run --rm --network none --user "$(id -u):$(id -g)" --env-file "$ZIEL/passwoerter.env" \
  -e "DNAME=$DNAME" -v "$ZIEL:/k" "$JDK" sh -ec '
    umask 077
    keytool -genkeypair -noprompt -keystore /k/upload.jks -storetype PKCS12 -alias "$AGORA_KEY_ALIAS" \
      -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 10000 -dname "$DNAME" \
      -storepass:env AGORA_KEYSTORE_PASSWORT -keypass:env AGORA_KEY_PASSWORT 2>&1 | grep -v -i "passw" || true
    test -s /k/upload.jks
    keytool -list -v -keystore /k/upload.jks -storepass:env AGORA_KEYSTORE_PASSWORT -alias "$AGORA_KEY_ALIAS" \
      | sed -n "s/^[[:space:]]*SHA256:[[:space:]]*//p" | head -n1 > /k/fingerabdruck.txt
  '
fp=$(cat "$ZIEL/fingerabdruck.txt")
echo "$fp" | grep -Eq '^([0-9A-F]{2}:){31}[0-9A-F]{2}$' || { echo "Fingerabdruck nicht lesbar – $ZIEL prüfen" >&2; exit 1; }
base64 -w0 "$ZIEL/upload.jks" > "$ZIEL/upload.jks.b64"
chmod 600 "$ZIEL"/upload.jks "$ZIEL"/upload.jks.b64 "$ZIEL"/fingerabdruck.txt

cat <<EOF

Upload-Schlüssel erzeugt in $ZIEL (Ordner 700, Dateien 600).

SHA-256 des Upload-Zertifikats (öffentlich):
  $fp

GitHub-Secrets setzen (gh angemeldet, Werte kommen aus den Dateien – nichts erscheint auf dem Bildschirm):

  gh secret set ANDROID_KEYSTORE_B64 --repo $REPO < "$ZIEL/upload.jks.b64"
  sed -n 's/^AGORA_KEYSTORE_PASSWORT=//p' "$ZIEL/passwoerter.env" | tr -d '\n' | gh secret set ANDROID_KEYSTORE_PASSWORT --repo $REPO
  sed -n 's/^AGORA_KEY_PASSWORT=//p' "$ZIEL/passwoerter.env" | tr -d '\n' | gh secret set ANDROID_KEY_PASSWORT --repo $REPO
  gh secret set ANDROID_KEY_ALIAS --repo $REPO --body $ALIAS

Danach: Ordner $ZIEL zusätzlich sicher sichern. Weiter in docs/MOBIL.md, „Für den Play Store“.
EOF
