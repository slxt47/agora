# Mobile Apps

Agora ist eine PWA (installierbar, Service Worker, Safe Areas, Wake Lock, ≥ 44 px Bedienelemente). Für die Stores gibt
es zusätzlich eine **Android-App als Trusted Web Activity (TWA)** in `mobil/android/`. iOS bleibt bei der PWA.

## Android: Trusted Web Activity statt Capacitor

| | TWA (Bubblewrap) | Capacitor |
|---|---|---|
| Was läuft | die Seite in Chrome (bzw. dem Standard-Browser mit TWA-Unterstützung), ohne Adressleiste | die Seite in einer Android-WebView mit nativer Hülle |
| WebRTC, getUserMedia, E2EE, Bildschirmfreigabe | wie in Chrome (getestet über die Browser-Matrix) | WebView: Kamera/Mikro nur mit eigenem Rechte-Code, `getDisplayMedia` fehlt, Insertable Streams je nach WebView |
| Updates | kommen mit der Seite (nichts neu einreichen) | Web-Teil kann gebündelt sein → neue App-Version |
| Code im Repo | erzeugte Gradle-Dateien (~1 MB, meist Symbole), keine eigene Logik | Capacitor-Projekt + Plugins + Brücke |
| APK | ~1–2 MB | ~5–10 MB |

**Gewählt: TWA.** Sie ist die leichtere Lösung: keine zweite Laufzeit, dieselbe Engine wie die getesteten Browser, keine
Plugin-Pflege, Kamera/Mikro/Bildschirm laufen über Chrome (Rechte-Dialog von Chrome). Nachteil: ohne Chrome (oder einen
anderen TWA-fähigen Browser) öffnet sie als Custom Tab; native Extras (z. B. Systemweite Kürzel, CallKit-ähnliche
Anrufanzeige) gibt es nicht.

### Aufbau

- `mobil/scripts/twa-erzeugen.js` erzeugt `mobil/android/` mit dem Kern von Bubblewrap (`@bubblewrap/core` 1.27.0, fest)
  aus `web/public/manifest.webmanifest`: Paket `dev.slxt.agora.twa`, Host `agora.slxt.dev`, Start `/`, Farben
  `#0b0e2a`, Verknüpfungen „Neues Meeting“ und „Beitreten“, minSdk 24, Rückfall Custom Tabs, keine
  Benachrichtigungs-Delegation (Agora schickt keine Push-Nachrichten). Neu erzeugen:
  `ICONS_VON=http://127.0.0.1:8221 sh mobil/scripts/twa-erzeugen.sh` (Symbole von einer Testinstanz).
- Links auf `https://agora.slxt.dev/…` (z. B. Einladungen `/r/<code>`) öffnen die App, sobald Android die Domain
  bestätigt hat (Intent-Filter mit `autoVerify`).
- Die Seite unterscheidet nicht zwischen TWA und Chrome.

### Digital Asset Links (`/.well-known/assetlinks.json`)

Ohne bestätigte Verknüpfung zeigt Chrome oben eine Adressleiste. Die App liefert die Datei aus, sobald in `app.env`
der Fingerabdruck steht (sonst 404):

```sh
AGORA_ANDROID_SHA256=AB:CD:…:EF          # SHA-256 des Signatur-Zertifikats, mehrere Komma-getrennt (z. B. Upload + Play)
AGORA_ANDROID_PAKET=dev.slxt.agora.twa   # optional, das ist die Vorgabe
```

Fingerabdrücke: Upload-Schlüssel in `~/geheim/agora-android/fingerabdruck.txt` (auch im Job-Summary des Release-Laufs),
Play-App-Signatur in der Play Console unter „App-Integrität“. Ungültige Werte → 404 und ein Hinweis im Log. Prüfen: `curl https://agora.slxt.dev/.well-known/assetlinks.json`
und Googles [Statement List Tester](https://developers.google.com/digital-asset-links/tools/generator).

### Bauen

GitHub Actions (`.github/workflows/android.yml`) baut bei einem Tag `android-v<versionName>` (oder von Hand über
„Run workflow“):

- immer ein **Debug-APK** (`./gradlew assembleDebug`, JDK 17, Android SDK 36), Artefakt `agora-android-debug`. Es ist
  mit dem Debug-Schlüssel des Laufs signiert – dessen Fingerabdruck steht nicht in `assetlinks.json`, also zeigt es die
  Adressleiste (zum Ausprobieren reicht das);
- mit den vier Signatur-Secrets zusätzlich ein **Release**: `bundleRelease` (AAB für die Play Console) und
  `assembleRelease` (APK zum direkten Installieren), signiert mit dem Upload-Schlüssel. Der Workflow prüft die Signatur
  (APK mit `apksigner`, AAB mit `jarsigner`), schreibt den SHA-256-Fingerabdruck ins **Job-Summary** und legt beides als
  Artefakt `agora-android-release-<version>` ab (90 Tage). Fehlen Secrets, steht im Lauf ein Hinweis
  (`::notice::`) und nur das Debug-APK entsteht;
- nur bei Tags `android-v*`: der Job `release` (`contents: write`) legt das **GitHub-Release** „Agora Android
  <version>“ an – mit `agora-<version>.apk` (direkt installierbar) und `SHA256SUMS`:
  - **mit Signatur-Secrets:** das signierte Release-APK, Notizen aus `mobil/RELEASE-NOTES.md`;
  - **ohne (derzeit so gewollt, kein Signieren):** das **Debug-APK** als Test-Build, Notizen aus
    `mobil/RELEASE-NOTES-DEBUG.md` und ein `::notice::` im Lauf. Ehrlich in den Notizen: nicht mit einem
    Release-Schlüssel signiert, oben eine kleine Adressleiste (keine Domain-Bestätigung), Einladungslinks öffnen in
    Chrome. Gradle legt den Debug-Schlüssel in jedem Lauf neu an – **jede Version hat einen anderen Schlüssel**, ein
    Update geht nur per Deinstallieren + Neuinstallieren (Anmeldung bleibt, sie liegt in Chrome). Einen festen
    Debug-Schlüssel ins Repo zu legen wäre unsicher (jeder könnte damit „Updates“ signieren) – deshalb nicht.

  Die Notizen (DE + EN) erklären „Unbekannte Apps installieren“ und Play Protect; der Job ersetzt `{{VERSION}}` und
  `{{SHA256}}` (Fingerabdruck des Signaturzertifikats aus diesem Lauf, per `apksigner` geprüft) und hängt
  `SHA256SUMS` an. Das AAB kommt **nicht** ins Release (nur Artefakt, für die Play Console). Ein erneuter Lauf ersetzt
  Dateien und Notizen. Kein Upload in den Play Store – das macht Florian von Hand.

| Secret | Inhalt |
|---|---|
| `ANDROID_KEYSTORE_B64` | Keystore (`upload.jks`) als Base64 |
| `ANDROID_KEYSTORE_PASSWORT` | Passwort des Keystores |
| `ANDROID_KEY_ALIAS` | Alias des Schlüssels (`agora`) |
| `ANDROID_KEY_PASSWORT` | Passwort des Schlüssels (bei PKCS12 = Keystore-Passwort) |

Im Workflow landet der Keystore nur in `$RUNNER_TEMP` (am Ende gelöscht); `app/build.gradle` liest ihn über
`AGORA_KEYSTORE`, `AGORA_KEYSTORE_PASSWORT`, `AGORA_KEY_ALIAS`, `AGORA_KEY_PASSWORT` (`signingConfigs.release`, nur wenn
`AGORA_KEYSTORE` gesetzt ist). `twa-erzeugen.js` setzt diesen Block beim Neuerzeugen wieder ein. R8 (`minifyEnabled`)
bleibt wie von Bubblewrap vorgegeben – eine TWA hat kaum eigenen Code.

**Versionen:** `versionName` in `mobil/android/app/build.gradle` (und `appVersionName` in `twa-manifest.json`) ist die
sichtbare Version, `versionCode` wird daraus berechnet: **Major·10000 + Minor·100 + Patch** (1.0.0 → 10000, 1.2.3 →
10203; Minor und Patch < 100). So steigt der Code mit jeder Version, wie Google es verlangt. Der Workflow bricht ab,
wenn `versionCode` nicht zur Formel passt oder der Tag nicht `android-v<versionName>` ist. Neue Version:
`AGORA_ANDROID_VERSION=1.0.1 ICONS_VON=http://127.0.0.1:8221 sh mobil/scripts/twa-erzeugen.sh` (oder beide Zeilen in
`build.gradle` und `twa-manifest.json` von Hand ändern), committen, Tag `android-v1.0.1` pushen. Da die Seite selbst
von agora.slxt.dev kommt, braucht es neue Versionen nur bei Änderungen an der Hülle (Symbole, Farben, Verknüpfungen,
SDK-Vorgaben von Google).

**Lokal nicht gebaut:** Der Server ist aarch64. Googles Build-Werkzeuge (`aapt2` aus dem Maven-Repo, `build-tools`)
gibt es für Linux nur als x86_64, und Docker hat hier keine amd64-Emulation (binfmt/QEMU müsste am Host eingerichtet
werden – das ändert die Kernel-Konfiguration des Servers und wurde deshalb nicht gemacht). Die Gradle-Konfiguration
selbst läuft auch auf aarch64: `./gradlew :app:signingReport` (JDK 17 + SDK-Plattform in Docker) zeigt ohne Variablen
„release: Config null“ und mit Testschlüssel dessen SHA-256 – so wurde die Signatur-Konfiguration geprüft.

### Store-Eintrag (`mobil/store/`)

Fastlane-Struktur, damit die Texte später auch per `fastlane supply` hochgeladen werden könnten:

```
mobil/store/metadata/android/<de-DE|en-US>/
  title.txt (≤ 30)  short_description.txt (≤ 80)  full_description.txt (≤ 4000)
  changelogs/10000.txt          ← Name = versionCode
  images/icon.png (512×512)  images/featureGraphic.png (1024×500)  images/phoneScreenshots/1_…7_….png (1080×1920)
mobil/store/DATENSICHERHEIT.md  ← Antworten für Datensicherheit, Inhaltsbewertung, App-Inhalte (mit Code-Stellen)
```

Bilder neu erzeugen: `sh mobil/scripts/store-bilder.sh` – startet eine Wegwerf-Testinstanz (wie `tests/e2e/lauf.sh`,
Ports `APP_PORT=8341 LK_PORT=7950`), fotografiert mit Playwright im Telefonformat (Android-Kennung, ohne
`getDisplayMedia` wie Chrome auf Android) je Sprache Start, Vorschau, Beitreten mit Ende-zu-Ende-Verschlüsselung,
Galerie mit vier Personen, Chat, Mehr-Menü und Einstellungen. Die Kamerabilder sind selbst erzeugte Standbilder
(Hintergrund + Umriss), die Gerätenamen der Attrappe werden nur in der Anzeige durch „Frontkamera“ usw. ersetzt. Die
Feature-Grafik zeigt Symbol, Name, eine Zeile Text und den Galerie-Screenshot. Nur Grafiken: `TEILE=grafik`.

### Für den Play Store (Florian)

Alles andere ist vorbereitet; diese Schritte gehen nur mit Florians Konten und Geheimnissen.

1. **Upload-Schlüssel erzeugen** (einmalig, auf dem Server):
   ```sh
   sh mobil/scripts/schluessel-erzeugen.sh
   ```
   Legt `~/geheim/agora-android/` an (Ordner 700, Dateien 600): `upload.jks`, `upload.jks.b64`, `passwoerter.env`,
   `fingerabdruck.txt`. Passwörter erscheinen nie auf dem Bildschirm. Den Ordner zusätzlich sicher sichern (z. B. als
   Anhang in Vaultwarden) – nie ins Repo (`mobil/.gitignore` deckt die Dateinamen ab).
2. **GitHub-Secrets setzen:** die vier `gh secret set …`-Befehle, die das Skript am Ende ausgibt (lesen die Werte aus
   den Dateien, nichts landet in der Shell-Historie). Prüfen: `gh secret list --repo slxt47/agora`.
3. **Bauen:** Tag setzen und pushen – `git tag android-v1.0.0 && git push github android-v1.0.0`. Im Lauf unter
   *Actions → Android* das Artefakt `agora-android-release-1.0.0` laden (enthält `app-release.aab` und
   `app-release.apk`); im Job-Summary steht der SHA-256 des Upload-Zertifikats (gleich `fingerabdruck.txt`). Das
   signierte APK liegt außerdem im GitHub-Release. Gab es für die Version schon ein Release mit Debug-APK, eine neue
   Version taggen statt den alten Lauf zu wiederholen – sonst trägt dieselbe Versionsnummer zwei verschiedene APKs.
4. **Play Console:** Entwicklerkonto (einmalig 25 USD, Identitätsprüfung), App anlegen (Name „Agora – Videokonferenzen“,
   Standardsprache Deutsch, App, kostenlos). Bei neuen privaten Entwicklerkonten verlangt Google vor der Produktion einen
   **geschlossenen Test** (mindestens 12 Testende, 14 Tage) – also zuerst unter *Testen → Geschlossener Test* einen
   Release anlegen. **Play-App-Signatur** dabei annehmen (Google signiert die ausgelieferte App, der Upload-Schlüssel
   bleibt bei uns und ließe sich bei Verlust zurücksetzen). `app-release.aab` hochladen, Versionshinweise aus
   `mobil/store/metadata/android/*/changelogs/10000.txt`.
5. **Digital Asset Links:** In der Play Console unter *Testen und veröffentlichen → App-Integrität → App-Signatur* den
   SHA-256 des **App-Signaturschlüssels** (von Google) kopieren. Beide Werte in `app.env`:
   ```sh
   AGORA_ANDROID_SHA256=<Play-App-Signatur>,<Upload-Schlüssel aus fingerabdruck.txt>
   ```
   App neu starten, prüfen: `curl https://agora.slxt.dev/.well-known/assetlinks.json` und Googles
   [Statement List Tester](https://developers.google.com/digital-asset-links/tools/generator). Erst dann öffnet die
   App ohne Adressleiste (gilt für die Play-Version **und** das signierte Release-APK aus Artefakt bzw. GitHub-Release;
   Debug-Test-Builds zeigen die Adressleiste immer).
6. **Store-Eintrag:** *Wachsen → Store-Präsenz → Hauptstore-Eintrag*: Texte aus
   `mobil/store/metadata/android/de-DE/` (Übersetzung en-US hinzufügen und die englischen Dateien nehmen), Symbol,
   Feature-Grafik und Telefon-Screenshots aus `images/`. Kategorie „Business“ oder „Kommunikation“, Kontakt-E-Mail,
   Datenschutz https://slxt.org/datenschutz.
7. **App-Inhalte:** Datensicherheit, Inhaltsbewertung, Zielgruppe, Werbung, App-Zugriff (Testkonto für die Prüfung
   anlegen) nach [`mobil/store/DATENSICHERHEIT.md`](../mobil/store/DATENSICHERHEIT.md) ausfüllen.
8. **Datenschutzerklärung** auf slxt.org um die Android-App ergänzen (Abschnitt Agora: App = Hülle um die Web-App,
   keine eigenen Rechte, Verteilung über Google Play).
9. Zur Prüfung einreichen; später Updates: Version erhöhen (siehe „Versionen“), Tag pushen, AAB hochladen.

## iOS: PWA

Auf iPhone/iPad läuft Agora in Safari bzw. als PWA („Teilen → Zum Home-Bildschirm“; die Startseite zeigt die Anleitung).
Seit iOS 16.4 haben Home-Bildschirm-Apps Wake Lock und eigenen Speicher; Kamera/Mikro fragt iOS je App.
Grenzen (siehe [`BROWSER.md`](BROWSER.md)): keine Bildschirmfreigabe (`getDisplayMedia` fehlt), kein Lautsprecher-Wahlfeld,
Kamera/Mikro pausieren im Hintergrund (Agora nimmt sie beim Zurückkommen wieder auf), kein Systemton.
E2EE funktioniert mit `RTCRtpScriptTransform` (iOS ≥ 15.4) – von Hand auf einem echten Gerät prüfen.

### Was eine App-Store-App bräuchte (nicht gebaut)

- Einen **Mac** mit Xcode (iOS-Apps lassen sich nur auf macOS bauen und signieren) und ein **Apple-Developer-Konto**
  (99 USD/Jahr), App-ID, Zertifikate, Provisioning-Profile.
- Eine Hülle mit `WKWebView` (z. B. Capacitor oder eigenes Swift-Projekt): `getUserMedia` geht in WKWebView ab iOS 14.3,
  Rechte-Texte `NSCameraUsageDescription`/`NSMicrophoneUsageDescription`, Hintergrund-Modus „Audio“, damit ein Meeting
  beim Sperren weiterläuft (sonst wie Safari).
- App-Review: Apple lehnt reine Website-Hüllen oft ab (Richtlinie 4.2 „Minimum Functionality“) – es bräuchte echte
  native Teile, z. B. CallKit, Push-Einladungen (APNs), Bildschirmfreigabe per ReplayKit-Broadcast-Extension.
- Universal Links (`/.well-known/apple-app-site-association`) für Einladungslinks.

Bis dahin ist die PWA der iOS-Weg; sie braucht keinen Store und bekommt Updates sofort.
