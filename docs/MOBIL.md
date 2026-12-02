# Mobile Apps

Agora ist eine PWA (installierbar, Service Worker, Safe Areas, Wake Lock, ≥ 44 px Bedienelemente). Für die Stores gibt
es zusätzlich eine **Android-App als Trusted Web Activity (TWA)** in `mobil/android/`. iOS bleibt bei der PWA.

## Android: Trusted Web Activity statt Capacitor

| | TWA (Bubblewrap) | Capacitor |
|---|---|---|
| Was läuft | die Seite in Chrome (bzw. dem Standard-Browser mit TWA-Unterstützung), ohne Adressleiste | die Seite in einer Android-WebView mit nativer Hülle |
| WebRTC, getUserMedia, E2EE, Bildschirmfreigabe | wie in Chrome (getestet über die Browser-Matrix) | WebView: Kamera/Mikro nur mit eigenem Rechte-Code, `getDisplayMedia` fehlt, Insertable Streams je nach WebView |
| Updates | kommen mit der Seite (nichts neu einreichen); die Hülle aktualisiert sich selbst (siehe „Auto-Update“) | Web-Teil kann gebündelt sein → neue App-Version |
| Code im Repo | erzeugte Gradle-Dateien (~1 MB, meist Symbole) + Selbst-Update (`update/`, ~1200 Zeilen Java mit Kommentaren) | Capacitor-Projekt + Plugins + Brücke |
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
  `ICONS_VON=http://127.0.0.1:8221 sh mobil/scripts/twa-erzeugen.sh` (Symbole von einer Testinstanz). Das
  Selbst-Update (eigene Dateien unter `update/`, Tests, Layout, Texte) übernimmt das Skript aus dem bisherigen Projekt
  und setzt es an vier Stellen in die erzeugten Dateien ein (LauncherActivity erbt von `UpdateStart`, Rechte, Activity
  und Job im Manifest, Testabhängigkeiten) – geprüft: Neuerzeugen ergibt dieselben Dateien.
- Links auf `https://agora.slxt.dev/…` (z. B. Einladungen `/r/<code>`) öffnen die App, sobald Android die Domain
  bestätigt hat (Intent-Filter mit `autoVerify`).
- Die Seite unterscheidet nicht zwischen TWA und Chrome.

### Auto-Update

Die Seite kommt immer frisch von agora.slxt.dev; die **Hülle** (APK) aktualisiert sich ab 1.1.0 selbst aus den
GitHub-Releases. Code: `mobil/android/app/src/main/java/dev/slxt/agora/twa/update/`.

- **Woher:** `GET https://api.github.com/repos/slxt47/agora/releases?per_page=30` ohne Anmeldung. Genommen wird das
  höchste Release, das veröffentlicht ist (kein Entwurf, keine Vorabversion), den Tag genau `android-vX.Y.Z` hat
  (`desktop-v*` gehört der Desktop-App) und die Dateien `agora-X.Y.Z.apk` und `SHA256SUMS` aus genau diesem Release
  enthält. versionCode = X·10000 + Y·100 + Z (wie unten unter „Versionen“).
- **Wann:** ein Hintergrund-Job (JobScheduler) etwa alle 12 h, nur mit Netz und nicht bei niedrigem Akku; außerdem beim
  App-Start, wenn die letzte Prüfung älter als 12 h ist (im Hintergrund, der Start wartet nie). Nach einem Fehler oder
  Rate-Limit (60 Anfragen/h je IP) frühestens nach 1 h wieder, still. Mit `ETag`: ist nichts neu, antwortet GitHub nur
  mit 304 statt der ~40 KB Liste (zählt ohne Anmeldung trotzdem zum Limit – bei ~2 Abfragen je Gerät und Tag egal,
  auch viele Geräte hinter einer IP bleiben meist darunter). Im WLAN (ungemessenes Netz) lädt der Job die neue APK
  schon vor und prüft sie. Der Job wird bei jedem App-Start geplant; nach einem Neustart des Geräts erst wieder nach dem
  nächsten Start (ohne `RECEIVE_BOOT_COMPLETED`).
- **Hinweis:** Ist eine neuere Version bekannt, erscheint beim nächsten Start über das App-Symbol **vor** der TWA ein
  Bildschirm in den App-Farben: „Agora X.Y.Z ist da“, kurzer Text, **Jetzt aktualisieren**, **Später** (blendet diese
  Version 24 h aus; Zurück wirkt wie Später) und der Link zur Release-Seite (Notizen). Links (Einladungen) und die
  Verknüpfungen „Neues Meeting“/„Beitreten“ halten nie an – wer in ein Meeting will, kommt sofort hinein (das Update
  beendet die App, der Link wäre weg). Technisch: `LauncherActivity.shouldLaunchImmediately()` von
  androidbrowserhelper 2.7.4 gibt `false` zurück, der Hinweis kommt als eigene Activity, danach `launchTwa()`.
- **Jetzt aktualisieren:** laden (Fortschritt in %) in den App-Cache → **prüfen**: SHA-256 laut `SHA256SUMS`, Paketname,
  versionCode = Release und größer als installiert, **Signaturzertifikat = das der installierten App** (API 28+
  `signingInfo`, inkl. Schlüsselwechsel per v3-Verlauf; älter `signatures`). Dann einmalig die Erlaubnis „Unbekannte Apps
  installieren“ für Agora (Android 8+, der Bildschirm erklärt es und öffnet die Einstellung; zurück geht es von selbst
  weiter) und die Installation über eine `PackageInstaller`-Sitzung. Android fragt nach („Aktualisieren“); ab Android 12
  entfällt die Rückfrage, sobald Agora selbst die App zuletzt installiert hat. Android beendet die App dabei; danach
  öffnet man sie wieder (der Bildschirm sagt es vorher). Abbruch oder Fehler zeigt er mit „Erneut versuchen“.
- **Anderer Schlüssel:** Ist die installierte App anders signiert (der **Test-Build 1.0.0** mit Debug-Schlüssel, eigene
  Debug-Builds), lässt Android kein Update darüber zu. Dann erklärt der Bildschirm „Einmal neu installieren“ (Agora
  deinstallieren, X.Y.Z von der Release-Seite installieren; Anmeldung und Einstellungen liegen in Chrome) und öffnet die
  Release-Seite. Ab 1.1.0 sind alle Releases mit dem festen Upload-Schlüssel signiert.
- **Google Play:** Kam die App aus Play (Installer `com.android.vending`), prüft sie nie selbst – Play erlaubt kein
  Selbst-Update. Für einen Play-Upload müsste zusätzlich das Recht `REQUEST_INSTALL_PACKAGES` aus dem Manifest
  (Play verlangt dafür eine Begründung, Selbst-Updates zählen nicht).
- **Datenschutz:** Die App spricht dafür nur mit `api.github.com` (Release-Liste), `github.com` (Dateien) und GitHubs
  Download-Servern, auf die github.com weiterleitet (`release-assets.githubusercontent.com`, früher
  `objects.githubusercontent.com`). Sie schickt **keine Kennungen**: kein Konto, keine Geräte-ID, keine Cookies,
  User-Agent fest `Agora-Android-Update` (statt Gerätemodell und Android-Version); GitHub sieht nur die IP-Adresse
  (Datenschutz: [GitHub General Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement)).
  Gespeichert wird nur auf dem Gerät (SharedPreferences `agora_update`: Zeitpunkte, ETag, gefundene Version,
  „Später“; die APK im App-Cache, gelöscht sobald installiert oder überholt).
- **Rechte (neu in 1.1.0):** `INTERNET`, `ACCESS_NETWORK_STATE` (WLAN erkennen, Job mit Netz-Bedingung – Pflicht ab
  targetSdk 36), `REQUEST_INSTALL_PACKAGES` (nur nach Zustimmung in den Einstellungen wirksam).
- **Tests:** `UpdateLogikTest` (JUnit 4, `./gradlew testDebugUnitTest`, läuft im Workflow): Versionen/versionCode,
  Release-Auswahl aus Fällen (Desktop-Tags, Entwürfe, Vorabversionen, fehlende/unfertige Dateien, fremde URLs,
  1.10.0 > 1.2.3) und aus einer **gespeicherten echten API-Antwort**, `SHA256SUMS`, Prüf-Zeitpunkte, „Später“,
  Startarten, Zertifikatsvergleich. Android-Teile (Download, PackageInstaller, Bildschirm) sind nicht automatisch
  getestet – vor einem Release einmal von Hand auf einem Gerät: 1.1.0 installieren, Release 1.1.1 anlegen, App starten.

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

### Bauen und veröffentlichen

GitHub Actions (`.github/workflows/android.yml`) baut bei einem Tag `android-v<versionName>` (oder von Hand über
„Run workflow“, dann ohne Release):

- immer die **Unit-Tests** (`testDebugUnitTest`, Ergebnis im Job-Summary) und ein **Debug-APK** (`assembleDebug`, JDK 17,
  Android SDK 36), Artefakt `agora-android-debug` – mit dem Debug-Schlüssel des Laufs signiert, also ohne
  Domain-Bestätigung (Adressleiste) und ohne Updates; nur zum Ausprobieren, **wird nie veröffentlicht**;
- **ohne Signatur-Secrets (so gewollt – der Upload-Schlüssel liegt nur auf dem Server):** das **unsignierte
  Release-APK** (`assembleRelease` → `app-release-unsigned.apk`, R8, ~1,2 MB), geprüft mit `zipalign -c -P 16 4`,
  Artefakt `agora-android-release-unsigned-<version>` (90 Tage). Dazu eine **Probe** von `release-signieren.sh
  --probe` mit einem Wegwerf-Schlüssel (Build-Tools laden und gegen die festen Prüfsummen prüfen, in Docker signieren,
  echtes `zipalign` auf x86_64, Fingerabdruck vergleichen);
- **mit den vier Signatur-Secrets** (nur falls man doch in CI signieren will, z. B. für die Play Console): stattdessen
  `bundleRelease` + `assembleRelease`, signiert mit dem Upload-Schlüssel, Signatur geprüft (`apksigner`/`jarsigner`),
  Fingerabdruck im Job-Summary, Artefakt `agora-android-release-<version>`;
- nur bei Tags `android-v*`: der Job `release` (`contents: write`) legt das **GitHub-Release** „Agora Android
  <version>“ an, immer mit `--latest=false` („Latest“ bleibt bei der Desktop-App, deren Updater es braucht):
  - **ohne Secrets:** einen **Entwurf** nur mit `agora-<version>-unsigned.apk` und der Notiz „wird auf dem Server
    signiert“ (mit SHA-256 und Link zum Lauf). Entwürfe sieht die App nicht. Läuft der Job erneut, ersetzt er Datei und
    Notiz des Entwurfs; ein schon veröffentlichtes Release fasst er nicht an (Fehler im Lauf);
  - **mit Secrets:** gleich veröffentlicht mit `agora-<version>.apk` + `SHA256SUMS`, Notizen aus
    `mobil/RELEASE-NOTES.md`.

**Release auf dem Server signieren** (`mobil/scripts/release-signieren.sh`, auf prodslxt00 als fneubauer, `gh`
angemeldet):

```sh
git tag android-v1.1.0 <commit> && git push github android-v1.1.0   # Workflow baut, legt den Entwurf an
sh mobil/scripts/release-signieren.sh 1.1.0                           # wartet ggf. auf den Lauf, signiert, veröffentlicht
```

Das Skript prüft die gh-Anmeldung und den Entwurf (läuft der Workflow noch, wartet es bis zu 45 min), lädt
`agora-<v>-unsigned.apk` (SHA-256 = `digest` von GitHub), holt `apksigner`/`zipalign` aus Googles Build-Tools 36.0.0
(`dl.google.com`, SHA-1 aus Googles `repository2-3.xml` und SHA-256 fest im Skript, Cache
`~/.cache/agora-android/build-tools-36.0.0/`, bei jedem Lauf gegen feste SHA-256 geprüft) und signiert in Docker
(`eclipse-temurin:17.0.21_9-jdk` per Digest, `--network none`, Dateisystem nur lesend, `--cap-drop ALL`; Keystore nur
lesend eingehängt; die Passwörter aus `~/geheim/agora-android/passwoerter.env` liegen nur als Dateien in einem
0700-Temp-Ordner, `apksigner --ks-pass file:`, und werden gleich danach gelöscht – nie auf der Kommandozeile, in der
Umgebung oder in `docker inspect`). Signiert wird v2 + v3 (minSdk 24 braucht kein v1). Geprüft werden die Ausrichtung
vor und nach dem Signieren (`ZipAusrichtung.java` – dieselben Regeln wie `zipalign -c -P 16 4`, läuft auch auf aarch64;
auf x86_64 zusätzlich Googles `zipalign`), die Signatur (`apksigner verify`: gültig, genau ein Signierer, v2) und der
**SHA-256 des Zertifikats gegen `fingerabdruck.txt`** – weicht er ab, bricht es ab, bevor etwas hochgeladen wird.
Dann: `agora-<v>.apk` + `SHA256SUMS` hochladen, die unsignierte Datei löschen, Notizen aus `mobil/RELEASE-NOTES.md`
(`{{VERSION}}`, `{{SHA256}}`, dazu `SHA256SUMS`) setzen, veröffentlichen (`--draft=false --latest=false`) und
gegenprüfen (genau zwei Dateien, Prüfsumme). Wiederholbar: schon veröffentlicht → nichts zu tun; nach einem Abbruch
macht der nächste Lauf weiter (auch wenn die unsignierte Datei schon weg ist). Probe ohne GitHub:
`sh mobil/scripts/release-signieren.sh --probe app-release-unsigned.apk [ziel.apk]`.

Weil alle Releases ab 1.1.0 mit dem Upload-Schlüssel signiert sind, dessen Fingerabdruck agora.slxt.dev in
`assetlinks.json` ausliefert, läuft die App ohne Adressleiste und Einladungslinks öffnen die App.

| Secret (optional, derzeit nicht gesetzt) | Inhalt |
|---|---|
| `ANDROID_KEYSTORE_B64` | Keystore (`upload.jks`) als Base64 |
| `ANDROID_KEYSTORE_PASSWORT` | Passwort des Keystores |
| `ANDROID_KEY_ALIAS` | Alias des Schlüssels (`agora`) |
| `ANDROID_KEY_PASSWORT` | Passwort des Schlüssels (bei PKCS12 = Keystore-Passwort) |

Mit Secrets landet der Keystore im Workflow nur in `$RUNNER_TEMP` (am Ende gelöscht); `app/build.gradle` liest ihn über
`AGORA_KEYSTORE`, `AGORA_KEYSTORE_PASSWORT`, `AGORA_KEY_ALIAS`, `AGORA_KEY_PASSWORT` (`signingConfigs.release`, nur wenn
`AGORA_KEYSTORE` gesetzt ist). `twa-erzeugen.js` setzt diesen Block beim Neuerzeugen wieder ein. R8 (`minifyEnabled`)
bleibt wie von Bubblewrap vorgegeben.

**Versionen:** `versionName` in `mobil/android/app/build.gradle` (und `appVersionName` in `twa-manifest.json`) ist die
sichtbare Version, `versionCode` wird daraus berechnet: **Major·10000 + Minor·100 + Patch** (1.0.0 → 10000, 1.1.0 →
10100, 1.2.3 → 10203; Minor und Patch < 100). So steigt der Code mit jeder Version, wie Google es verlangt – und das
Selbst-Update rechnet genauso. Der Workflow bricht ab, wenn `versionCode` nicht zur Formel passt oder der Tag nicht
`android-v<versionName>` ist. Neue Version: `AGORA_ANDROID_VERSION=1.1.1 ICONS_VON=http://127.0.0.1:8221 sh
mobil/scripts/twa-erzeugen.sh` (oder die Zeilen in `build.gradle` und `twa-manifest.json` von Hand ändern),
`RELEASE-NOTES.md` anpassen, committen, taggen, `release-signieren.sh`. Da die Seite selbst von agora.slxt.dev kommt,
braucht es neue Versionen nur bei Änderungen an der Hülle (Symbole, Farben, Verknüpfungen, Selbst-Update, SDK-Vorgaben
von Google). Nie eine Version zweimal mit verschiedenen APKs veröffentlichen – lieber die nächste Nummer.

**Lokal bauen** (auch auf dem aarch64-Server): `sh mobil/scripts/lokal-bauen.sh` führt in Docker (JDK 17, Container
höchstens 3 GB, Gradle ohne Daemon mit 2 Workern) `testDebugUnitTest assembleDebug assembleRelease` aus, andere
Aufgaben als Argumente. SDK (cmdline-tools 19.0, reines Java – 23.0 läuft auf arm64 nicht –, Plattform 36,
Build-Tools 36/35), Gradle und aapt2 liegen in `~/.cache/agora-android/`, Downloads gegen Googles Prüfsummen geprüft. Googles `aapt2` gibt
es für Linux nur als x86_64: auf aarch64 läuft es **im Container** über `qemu-user` mit x86_64-Bibliotheken
(`android.aapt2FromMavenOverride`) – am Host wird nichts eingerichtet (kein binfmt). Ein Lauf dauert ~1–2 min.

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
2. **AAB signieren:** Die GitHub-Releases signiert der Server (`release-signieren.sh`, ohne Secrets). Für die Play
   Console braucht es ein mit dem Upload-Schlüssel signiertes **AAB** – dafür entweder die vier `gh secret set …`-Befehle
   ausführen, die `schluessel-erzeugen.sh` ausgibt (dann baut der Workflow `agora-android-release-<version>` mit
   `app-release.aab`), oder das AAB später ebenso auf dem Server signieren (noch nicht gebaut). **Vorher** für die
   Play-Version das Selbst-Update herausnehmen bzw. `REQUEST_INSTALL_PACKAGES` entfernen (siehe „Auto-Update“) – Play
   erlaubt kein Selbst-Update; die App prüft bei Play-Installationen zwar nicht, das Recht im Manifest verlangt aber
   eine Begründung.
3. **Bauen:** Tag setzen und pushen – `git tag android-v<version> && git push github android-v<version>`. Im Lauf unter
   *Actions → Android* das Artefakt laden; im Job-Summary steht der SHA-256 des Upload-Zertifikats (gleich
   `fingerabdruck.txt`).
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
   App ohne Adressleiste (gilt für die Play-Version **und** die signierten APKs aus den GitHub-Releases; Debug-Builds
   zeigen die Adressleiste immer).
6. **Store-Eintrag:** *Wachsen → Store-Präsenz → Hauptstore-Eintrag*: Texte aus
   `mobil/store/metadata/android/de-DE/` (Übersetzung en-US hinzufügen und die englischen Dateien nehmen), Symbol,
   Feature-Grafik und Telefon-Screenshots aus `images/`. Kategorie „Business“ oder „Kommunikation“, Kontakt-E-Mail,
   Datenschutz https://slxt.org/datenschutz.
7. **App-Inhalte:** Datensicherheit, Inhaltsbewertung, Zielgruppe, Werbung, App-Zugriff (Testkonto für die Prüfung
   anlegen) nach [`mobil/store/DATENSICHERHEIT.md`](../mobil/store/DATENSICHERHEIT.md) ausfüllen.
8. **Datenschutzerklärung** auf slxt.org um die Android-App ergänzen (Abschnitt Agora: App = Hülle um die Web-App,
   Verteilung über GitHub-Releases bzw. Google Play; die GitHub-APK fragt für Updates `api.github.com` ab, ohne
   Kennungen – siehe „Auto-Update“, Datenschutz).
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
