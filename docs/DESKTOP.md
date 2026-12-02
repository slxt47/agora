# Desktop-App

`desktop/` ist eine schlanke Electron-Hülle (Electron 45.3.1, electron-builder 26.18.0, electron-updater 6.8.11, alle
fest) um die Web-App. Sie bringt, was im Browser nicht geht: **systemweite Tastenkürzel** (auch wenn ein anderes Fenster
vorne ist), ein Tray-Symbol, Deep Links `agora://r/<code>` und eine eigene Bildschirmauswahl. Alles andere – Meetings,
E2EE, Whiteboard, Aufnahme – ist dieselbe Web-App wie auf https://agora.slxt.dev; Updates der Seite kommen ohne neues
Paket an. Die Hülle selbst aktualisiert sich ab 1.1.0 automatisch (siehe „Automatische Updates“).

## Aufbau

| Datei | Aufgabe |
|---|---|
| `src/main.js` | Fenster, Navigation, Rechte, Bildschirmauswahl, Kürzel, Tray, Deep Links |
| `src/konfig.js` | Einstellungen + reine Prüf-Funktionen (Adresse, Kürzel, Deep Link, Navigation, „Automatisch aktualisieren“ schreiben), getestet in `test/konfig.test.js` |
| `src/aktualisierung.js` | Automatische Updates: reine Regeln (Release-Auswahl, Metadaten, Dateiwahl, sha512, Adressen, Entscheidungen, macOS-Hilfsskript), `test/aktualisierung.test.js` |
| `src/aktualisierer.js` | Automatische Updates im Hauptprozess: Zeitplan, electron-updater (Windows/AppImage), eigener macOS-Updater, Benachrichtigungen, Tray-Einträge |
| `test/e2e/` | Update-E2E-Test (`aktualisierung-e2e.js`) mit lokalem Feed (`feed.js`); läuft im Workflow, Linux auch per `scripts/docker-update-e2e.sh` |
| `src/preload.js` | Brücke zur Seite: genau `window.agoraDesktop = { desktop: true, beiKuerzel(fn), fernsteuerung: {…} }` |
| `src/fernsteuerung.js` | Fernsteuerung: reine Prüfregeln (Freigabe, Absender, E2EE, Format, Grenzen, Koordinaten, Kürzel-Sperre), `test/fernsteuerung.test.js` |
| `src/steuerung.js` | Fernsteuerung im Hauptprozess: Dialog, roter Rahmen (`rahmen.*`), Kürzel/Tray, Weitergabe an den Adapter |
| `src/eingabe.js` | Eingabe-Adapter: `@jitsi/robotjs` (Vorgabe) oder `xdotool` (Linux) |
| `src/selbsttest-fernsteuerung.js` | Smoke-Test der Fernsteuerung (`scripts/docker-smoke-fernsteuerung.sh`, Zielfenster `test/ziel.py`) |
| `src/auswahl.*` | Bildschirmauswahl (Bildschirme/Fenster mit Vorschau), eigenes Preload |
| `src/selbsttest.js` | nur mit `AGORA_DESKTOP_TEST=1` + `AGORA_DESKTOP_SELBSTTEST=1`: Smoke-Test der gebauten App |
| `web/src/raum/desktop.js` | Seite: Kürzel der Brücke → dieselben Handler wie die Tasten M, V, H |

## Sicherheit

- `contextIsolation`, `sandbox`, kein `nodeIntegration`, kein `<webview>`; Fuses: kein `RunAsNode`, keine
  `NODE_OPTIONS`/`--inspect`, nur aus der ASAR-Datei laden (mit Integritätsprüfung), Cookies verschlüsselt.
- **Navigation:** nur innerhalb der eingestellten Agora-Herkunft (Schema + Host + Port). Andere `https`-Links
  (Impressum auf slxt.org, Kalender-Links, …) öffnet der Standardbrowser, alles andere wird verworfen. Neue Fenster
  (`target=_blank`) gibt es nicht: Agora-Links öffnen im selben Fenster, fremde im Standardbrowser.
- **Rechte** nur für die Agora-Herkunft: Kamera/Mikrofon (`media`, nur Ton/Bild), Bildschirm (`display-capture`). Dazu
  bewusst zwei harmlose: `fullscreen` (Taste F) und `clipboard-sanitized-write` („Link kopieren“, nur schreiben).
  Alles andere (Benachrichtigungen, Standort, MIDI, HID/USB/Seriell, …) wird abgelehnt.
- **Brücke:** Die Seite bekommt keine IPC- oder Node-Objekte, nur `beiKuerzel(fn)` und `fernsteuerung` (siehe unten);
  die Brücke reicht nur `mikro`, `kamera`, `hand` durch (alles andere verwirft sie, auch wenn der Hauptprozess es schicken
  würde), höchstens 4 Hörer. Der Hauptprozess nimmt Fernsteuerungs-Nachrichten nur vom eigenen Hauptfenster an.
- Bildschirmauswahl: eigenes Fenster mit eigener CSP und eigenem Preload; nur ids aus der angebotenen Liste werden
  angenommen. Systemton beim Teilen nur unter Windows (`loopback`); macOS 15+ nutzt die System-Auswahl.
- **Updates der Hülle:** Die App lädt die Seite live, also kommen alle Agora-Änderungen sofort an. Die Hülle selbst
  (Electron mit Chromium) bekommt Sicherheitsupdates über neue Versionen: Electron-Version in `desktop/package.json`
  heben, Tag `desktop-vX.Y.Z` setzen – der Workflow legt das GitHub-Release an, die installierten Apps holen es sich
  selbst (siehe „Automatische Updates“). Echtheit ohne Code-Signing-Zertifikat: sha512 aus den Update-Metadaten,
  geladen per https von GitHub.

## Einstellungen

Datei `einstellungen.json` im Profilordner (Linux `~/.config/Agora/`, Windows `%APPDATA%\Agora\`, macOS
`~/Library/Application Support/Agora/`), beim ersten Start angelegt, über das Tray-Menü zu öffnen; Änderungen gelten
nach einem Neustart:

```json
{
  "adresse": "https://agora.slxt.dev/",
  "kuerzel": { "mikro": "CommandOrControl+Shift+M", "kamera": "CommandOrControl+Shift+V", "hand": "CommandOrControl+Shift+H",
               "fernsteuerungEnde": "CommandOrControl+Alt+X" },
  "automatischAktualisieren": true
}
```

- `adresse`: eigene Agora-Instanz; nur `https` (oder `http` auf 127.0.0.1/localhost für Tests). Umgebung
  `AGORA_ADRESSE` geht vor.
- `kuerzel`: [Electron-Accelerator](https://www.electronjs.org/docs/latest/api/accelerator) mit mindestens einem
  Modifikator (eine nackte Taste systemweit wäre gefährlich); `""` schaltet ein Kürzel ab. Ungültiges → Vorgabe.
  Ist ein Kürzel schon von einem anderen Programm belegt, bleibt es aus (Hinweis im Log). Unter Wayland erlauben viele
  Desktops globale Kürzel für X11-Programme nur, wenn das Fenster vorne ist – dann über XWayland starten oder die
  Kürzel des Desktops nutzen.
- Die Kürzel wirken nur im laufenden Meeting (wie die Tasten M/V/H) und auch über das Tray-Menü.
- `automatischAktualisieren`: `true` (Vorgabe) oder `false`, sonst Vorgabe. Schaltet der Tray-Haken „Automatisch
  aktualisieren“ (wirkt sofort; die App schreibt nur diesen Schlüssel und lässt den Rest der Datei stehen – ist die
  Datei kaputt, schreibt sie nichts und meldet das).

## Deep Links

`agora://r/abc-defg-hij` öffnet den Raum (auch `agora://abc-defg-hij`); `#k=…` (E2EE-Schlüssel) wird übernommen und
bleibt wie im Web nur im Fragment. Alles andere am Link wird verworfen. Registriert wird das Schema von den
Installationspaketen (deb/NSIS/dmg) und beim Start (`setAsDefaultProtocolClient`). Läuft die App schon, übernimmt die
laufende Instanz den Link.

## Fernsteuerung

Wer in der Desktop-App einen **ganzen Bildschirm** teilt, kann anderen im Meeting Maus und Tastatur überlassen (im
Browser geht das nicht – der Browser darf keine Eingaben ins System geben).

**Ablauf:** Die Seite meldet dem Server „bereit“, solange die Freigabe läuft (der Server prüft die Bildschirmspur bei
LiveKit). Andere sehen im Menü der Bildschirm-Kachel „Steuerung anfragen“. Die Anfrage öffnet einen **nativen Dialog der
App** („… möchte deinen Bildschirm steuern“, Vorgabe „Ablehnen“) – die Seite allein kann nichts erlauben. Bei „Erlauben“
erzeugt die App eine Kennung, die Seite meldet sie dem Server, und der Server schreibt die Freigabe `{von, an, id}` in die
Raum-Metadaten. Die steuernde Person sieht „Du steuerst …“, eine Eingabe-Ebene über der Kachel (Fadenkreuz) und gibt mit
**Esc** zurück. Ihre Eingaben gehen als Datenpakete (zuverlässig, Topic `fernsteuerung`, nur an die teilende Person) über
LiveKit – in E2EE-Meetings Ende-zu-Ende verschlüsselt, nie über den Agora-Server.

**Was die App prüft, bevor sie irgendetwas eingibt** (`src/fernsteuerung.js`):
1. eigene Freigabe läuft, und zwar ein Bildschirm (bei Fenstern kennt Electron die Lage des fremden Fensters nicht – dort
   gibt es keine Fernsteuerung, der Dialog erscheint gar nicht);
2. Zustimmung im eigenen Dialog für genau diese identity;
3. Freigabe des Servers in den Raum-Metadaten mit derselben identity **und derselben Kennung**;
4. Absender des Pakets laut LiveKit (nicht aus dem Inhalt) = diese identity;
5. im E2EE-Meeting nur Pakete, die die Seite mit dem Fernsteuerungs-Schlüssel entschlüsseln konnte (AES-GCM, per HKDF
   aus dem Link-Geheimnis abgeleitet, AAD = identity des Absenders). Eigene Schicht, weil livekit-client 2.25 bei
   E2EE-verschlüsselten Datenpaketen dem Empfänger `encryptionType` als NONE meldet (im E2E-Test gesehen) – darauf kann
   sich die App nicht verlassen;
6. bekanntes Format, Werte im Bereich (x/y 0…1, Rad ±20, bekannte Tasten, Modifikatoren nur Umschalt/Strg/Alt – nie
   Meta/Win/Cmd), höchstens 512 Byte; Grenzen 120 Maus-/Rad-Ereignisse/s (Stoß 240) und 40 Tasten/s (Stoß 80); mehr als
   600 verworfene in 10 s beenden die Steuerung.

**Schutz der App selbst (Entscheidung):** Solange ein Agora-Fenster den Fokus hat oder ein Dialog offen ist, gehen
Klicks, Rad und Tasten **nicht** weiter; Klicks/Rad auf Punkte in einem Agora-Fenster nie (auch ohne Fokus). Nur
Mausbewegungen dürfen (harmlos, zeigen, wohin jemand zeigt). So kann niemand aus der Ferne den Erlauben-Dialog, die
Bildschirmauswahl, „Verlassen“ oder die Einstellungen bedienen. Tastenkombinationen, die eigene systemweite Kürzel
auslösen würden (Mikro, Kamera, Hand, Fernsteuerung beenden), gibt die App nie weiter.

**Sichtbar und jederzeit beendbar:** roter Rahmen + Banner („… steuert deinen Bildschirm – Strg+Alt+X beendet“) über dem
geteilten Bildschirm (durchklickbar, immer oben, nicht fokussierbar). Beenden per Kürzel `CommandOrControl+Alt+X`
(einstellbar: `kuerzel.fernsteuerungEnde`, `""` = aus; nur registriert, solange jemand steuert), Tray „Fernsteuerung
beenden“, Ende der Freigabe, Neuladen/Navigation/Absturz der Seite, Schließen des Fensters, Server nimmt die Freigabe
zurück (die steuernde Person beendet, Host/Co-Host greift ein, Person verlässt das Meeting, Meeting endet). Gedrückte
Maustasten werden beim Ende losgelassen.

**Eingabe-Adapter** (`src/eingabe.js`, fest über `AGORA_EINGABE=robotjs|xdotool`):
- `@jitsi/robotjs` 0.6.24 (MIT, von Jitsi gepflegt; N-API-Prebuilds für Linux x64/arm64, Windows x64/arm64/ia32,
  macOS x64+arm64 – kein Neubau für Electron; `asarUnpack`, `npmRebuild: false`). Unter Linux gehen Zeichen außerhalb
  ASCII (ä, €) über `xdotool type`, weil robotjs sie als „NoSymbol“ schickt (im Test gesehen); alle Eingaben laufen dann
  durch eine Warteschlange, damit die Reihenfolge stimmt.
- `xdotool` (nur Linux/X11) als Rückfall, wenn robotjs nicht lädt; das deb-Paket empfiehlt `xdotool`.
- Ohne Adapter bietet die App keine Fernsteuerung an.

**Grenzen je System:**

| System | Stand |
|---|---|
| Linux X11 (arm64) | **geprüft** (Docker, Xvfb, beide Adapter): Maus, Klick, Tasten inkl. Umlaut, Rad, Absender-/Freigabe-/E2EE-Regeln, Grenzen, Kürzel-Sperre, Agora-Fenster tabu, Beenden per echtem Tastendruck (globalShortcut), Server-Rücknahme, Ende der Freigabe. Ein Fenstermanager fehlte – Fokusfragen nur so weit geprüft |
| Linux Wayland | robotjs/xdotool erreichen nur XWayland-Programme; native Wayland-Fenster lassen sich so nicht steuern (bräuchte das RemoteDesktop-Portal, nicht eingebaut). Bildschirmteilen läuft über PipeWire – die Zuordnung zum Bildschirm kann fehlen, dann gibt es keine Fernsteuerung |
| Linux x64 | gleicher Code, Prebuild vorhanden; nicht ausgeführt |
| Windows | nicht ausgeführt. robotjs gibt Eingaben per `SendInput`; Fenster mit höheren Rechten (UAC, Programme als Administrator) nehmen keine Eingaben an. Koordinaten in physischen Pixeln (× Skalierung) |
| macOS | nicht ausgeführt. Braucht die Freigabe „Bedienungshilfen“ (Systemeinstellungen → Datenschutz → Bedienungshilfen) für Agora, sonst kommen keine Eingaben an; Koordinaten in Punkten. Mit der Systemauswahl (macOS 15+) kennt die App die gewählte Quelle nicht sicher – dann keine Fernsteuerung |

Smoke-Test (Linux): `sh desktop/scripts/docker-smoke-fernsteuerung.sh` (baut bei Bedarf nur `dist/linux-<arch>-unpacked`,
startet Xvfb mit deutschem Layout, ein fremdes Tk-Zielfenster und die App mit `src/selbsttest-fernsteuerung.js`;
`EINGABE=xdotool` prüft den Rückfall). Er geht den echten Weg Seite → Brücke → Hauptprozess → Adapter → X-Server und
beobachtet die Wirkung außerhalb der App (`xdotool getmouselocation`, Log des Zielfensters). Den Server-Teil und den
Datenkanal prüfen `tests/test_fernsteuerung.py`, die Browser-E2E (Fernsteuerung im E2EE-Meeting mit nachgebauter Brücke)
und der Sicherheitstest (nicht freigegebene identity wird mit den Regeln der App verworfen).

### Ergebnis 27.11.2026 (Linux arm64, Docker, Xvfb 1280×900, Layout de)

| Prüfung | robotjs | xdotool |
|---|---|---|
| ohne Freigabe / ohne Zustimmung / ohne Server-Freigabe / fremde Kennung | verworfen | verworfen |
| Dialog-Zustimmung (Testantwort), zweite Anfrage in < 3 s | Kennung 32 Zeichen, „zu-schnell“ | ebenso |
| roter Rahmen + Banner | „Stefan steuert deinen Bildschirm – Strg+Alt+X beendet“ | ebenso |
| Maus bewegen (normiert → 240,190) | `xdotool getmouselocation` x:240 y:190 | ebenso |
| falscher Absender (2 Pakete) | verworfen, Maus unbewegt, kein Klick | ebenso |
| Klick ins fremde Zielfenster | `klick 1 240 190` | ebenso |
| Tasten a, B (Umschalt), ä, Enter | in dieser Reihenfolge angekommen | ebenso |
| Rad | `rad unten` | ebenso |
| eigene Kürzel (Strg+Umschalt+M, Strg+Alt+X) | nicht weitergegeben | ebenso |
| Klick in Agora-Fenster / bei Fokus auf Agora | verworfen | verworfen |
| E2EE: unverschlüsselt | verworfen | verworfen |
| kaputte Formate (4) / 400 Pakete auf einmal | 4 verworfen / ≈ 150 über der Grenze | ebenso |
| Server nimmt Freigabe zurück | beendet, Rahmen weg | ebenso |
| echter Tastendruck Strg+Alt+X (über X) | globalShortcut beendet, Seite bekommt „kuerzel“ | ebenso |
| Freigabe endet | beendet | ebenso |

Der Meeting-Smoke-Test (`docker-smoke.sh`, siehe unten) lief mit dieser Fassung am 27.11.2026 erneut grün (Brücke jetzt
`beiKuerzel, desktop, fernsteuerung`, Kürzel, Bildschirmfreigabe, Navigation, Rechte).

## Automatische Updates

Ab Version 1.1.0 (1.0.0 hat keinen Updater – einmal von Hand auf 1.1.0, danach automatisch).

**Ablauf:** erste Prüfung 30 s nach dem Start, dann alle 6 h. Gibt es eine neuere Version, lädt die App sie im
Hintergrund und meldet sich mit einer Benachrichtigung „Agora X.Y.Z ist bereit – wird beim Beenden installiert“. Ein
Klick darauf (oder im Tray „Neu starten und Agora X.Y.Z installieren“) startet neu und installiert; ist gerade ein
Meeting offen (Adresse `/r/…`), fragt die App vorher. Sonst wird beim Beenden installiert. Hintergrund-Prüfungen zeigen
nie Fehlerdialoge (nur Log, Präfix `Agora-Update:`).

**Tray-Menü:** „Nach Updates suchen…“ (sucht sofort und sagt klar, was ist: aktuell / wird geladen / bereit /
verfügbar mit Link / Fehler) und der Haken „Automatisch aktualisieren“ (`automatischAktualisieren` in
`einstellungen.json`, Vorgabe an). Aus: keine automatische Suche; „Nach Updates suchen…“ geht weiter und fragt vor dem
Herunterladen.

**Welches Release:** Im Repo gibt es mehrere Release-Reihen (`desktop-v*`, `android-v*`, `v*` für den Server). Die
App fragt `GET https://api.github.com/repos/slxt47/agora/releases?per_page=30` und nimmt das höchste veröffentlichte
`desktop-vX.Y.Z` (kein Entwurf, keine Vorabversion, nur X.Y.Z), das die Metadaten-Datei für das eigene System enthält –
das „Latest“-Kennzeichen spielt keine Rolle. Ist die API nicht nutzbar (60 Anfragen/h je IP ohne Anmeldung), nimmt sie
`https://github.com/slxt47/agora/releases.atom`. Feed ist dann
`https://github.com/slxt47/agora/releases/download/desktop-vX.Y.Z/`.

| System / Installation | Weg |
|---|---|
| Windows, Installer (`…-win.exe`, `…-win-x64.exe`, `…-win-arm64.exe`) | electron-updater (`NsisUpdater`) mit generischem Feed: `latest.yml`, Installer der eigenen Architektur (`-win-x64.exe` bzw. `-win-arm64.exe`), sha512-Prüfung, differentieller Download über `.blockmap` (Rückfall: ganzer Download); Installation still (`/S`, gleicher Ordner), beim Neustart mit `--force-run`. Ohne `publisherName` keine Signaturprüfung – die Pakete sind unsigniert. Erkannt an `Uninstall Agora.exe` neben `Agora.exe` |
| Windows, zip | nur Hinweis mit Link (eine zip kann sich nicht sinnvoll selbst ersetzen) |
| Linux, AppImage | electron-updater (`AppImageUpdater`): `latest-linux.yml` bzw. `latest-linux-arm64.yml`, differentiell über die eingebettete Blockmap; die neue Datei ersetzt die alte (heißt die Datei mit Versionsnummer, trägt die neue die neue Nummer – Tipp: `Agora.AppImage` nennen) |
| Linux, deb (und alles ohne `APPIMAGE`) | nur Hinweis mit Link (Paketverwaltung braucht root) |
| macOS | eigener Updater, siehe unten |
| macOS aus dem DMG (`/Volumes/…`), App Translocation, ohne Schreibrecht | nur Hinweis: „Agora in den Programme-Ordner ziehen und von dort starten“ |

**macOS ohne Squirrel:** electron-updaters `MacUpdater` nutzt Squirrel.Mac, und das verlangt, dass die neue Version
dieselbe „designated requirement“ erfüllt wie die alte. Bei einer ad-hoc-Signatur ist das der cdhash – der ändert sich
mit jedem Build, Squirrel lehnt jedes Update ab. Deshalb ein eigener, kleiner Updater (`src/aktualisierer.js`):
1. `latest-mac.yml` aus dem Release laden (Version muss zum Tag passen), die zip für `process.arch` wählen
   (`Agora-X.Y.Z-mac-arm64.zip` bzw. `-x64.zip`).
2. Prüfen, ob die App sich selbst ersetzen darf (Bundle aus `process.execPath`; nicht unter `/Volumes/`, nicht in
   `AppTranslocation`, Ordner und Bundle beschreibbar) – sonst nur Hinweis.
3. In einen frischen Arbeitsordner **neben dem Bundle** laden (`.Agora-Aktualisierung-XXXXXX`, gleiches Volume →
   Austausch per Umbenennen): nur https zu GitHub (auch bei Weiterleitungen), höchstens 1 GiB, Größe genau wie in der yml,
   60 s ohne Daten = Abbruch; sha512 nebenbei, muss zur yml passen.
4. Mit `ditto -x -k` entpacken; genau ein `.app` erwartet. Prüfen: `codesign --verify --deep --strict`,
   `CFBundleIdentifier` = `dev.slxt.agora`, `CFBundleShortVersionString` = Version der yml und neuer als die laufende,
   `lipo -archs` enthält die eigene Architektur. Sonst wird alles verworfen.
5. Beim Beenden (oder „Jetzt neu starten“) startet die App losgelöst `/bin/sh -c <festes Skript> … <Argumente>`
   (`MAC_HELFER` in `src/aktualisierung.js`; alle Pfade als Argumente, nichts im Skripttext). Das Skript wartet, bis die
   App beendet ist (höchstens 120 s), schiebt das alte Bundle in den Arbeitsordner, setzt das neue ein – klappt das nicht,
   kommt das alte zurück –, löscht den Arbeitsordner und startet bei Neustart mit `open`. Protokoll:
   `~/Library/Application Support/Agora/aktualisierung.log`.
6. Beim nächsten Start wertet die App `aktualisierung.json` im Profil aus: läuft die neue Version, ist alles gut; läuft
   noch die alte, gibt es eine Benachrichtigung „Update nicht installiert“ mit Link, und diese Version wird nicht noch
   einmal automatisch versucht (nur Hinweis). Das gilt für alle Systeme. Liegengebliebene Arbeitsordner (älter als 10 min)
   räumt die App beim Start weg.

Nach einem Update fragt macOS ggf. erneut nach Kamera/Mikrofon/Bedienungshilfen (die Freigaben hängen an der Signatur,
und die ad-hoc-Signatur ändert sich mit jeder Version) und einmal nach dem Schlüsselbund-Eintrag **„Agora Safe
Storage“** (Chromium verschlüsselt damit Cookies; die Zugriffsliste nennt nur das Bundle, das ihn angelegt hat) –
„Immer erlauben“ wählen. Bleibt dieser Dialog unbeantwortet, kann die App beim Beenden hängen (im Workflow gesehen:
dort löscht der Update-E2E-Schritt den Eintrag der Start-Probe vorher). Mit einer echten Signatur entfällt das.

**Datenschutz:** Kontakt nur zu GitHub – `api.github.com` (Release-Liste), `github.com` (Atom-Rückfall, Downloads) und
die Download-Weiterleitungen auf `*.githubusercontent.com` (heute `release-assets.githubusercontent.com`). Erzwungen in
eigenen, cookie-freien Netz-Sitzungen (`agora-aktualisierung`, `electron-updater`): andere Adressen und http werden
blockiert, auch als Ziel einer Weiterleitung. Mitgeschickt wird nichts Eigenes: kein Cookie, keine Kennung –
electron-updater würde sonst eine zufällige, dauerhafte ID (`<userData>/.updaterId`) als `x-user-staging-id` senden; die
App schaltet das ab (geprüft im E2E-Test). GitHub sieht wie bei jedem Download die IP-Adresse und den User-Agent
(`Agora-Desktop` bzw. `electron-builder`). Die Agora-Instanz erfährt nichts von der Update-Suche. Ganz aus: Haken
„Automatisch aktualisieren“ entfernen (dann fragt die App nur noch, wenn man „Nach Updates suchen…“ wählt).

**Release-Metadaten:** `build.publish` in `desktop/package.json` ist ein generischer Feed – nur damit electron-builder
die Update-Dateien schreibt (auch mit `--publish never`; hochgeladen wird nichts). Die App setzt den echten Feed zur
Laufzeit und liest `resources/app-update.yml` nicht (feste Konfiguration im Code, Cache-Ordner
`agora-desktop-updater`). Pro System entstehen:

| Datei | von | Inhalt |
|---|---|---|
| `latest.yml` | Windows | Installer `Agora-X.Y.Z-win.exe` (beide Architekturen) und `…-win-x64.exe`, `…-win-arm64.exe` mit sha512 und Größe; electron-updater wählt den mit `process.arch` im Namen |
| `latest-mac.yml` | macOS | zip und dmg für arm64 und x64 (der Updater nimmt die zip) |
| `latest-linux.yml`, `latest-linux-arm64.yml` | Linux | AppImage (mit `blockMapSize`) und deb |
| `*.exe.blockmap`, `*.zip.blockmap` (`*.dmg.blockmap`) | Windows, macOS | Blockmaps für differentielle Downloads (Windows nutzt sie; die alte liegt im Release der alten Version, der Pfad ergibt sich aus der Versionsnummer im Tag) |

Der Workflow prüft je System, dass die yml-Dateien da sind, die Version stimmt und jede genannte Datei existiert, und
lädt sie mit den Paketen hoch; der Job `release` prüft das noch einmal für alle vier yml-Dateien, legt alles ins
Release und markiert es als „Latest“ (`--latest`). `SHA256SUMS` enthält nur die Pakete (die yml-Dateien tragen selbst
die sha512 der Pakete, Blockmaps sind Updater-Daten).

**Tests:**
- `npm test` (node:test, auf allen drei Runnern): Release-Auswahl (fremde Tags, Entwürfe, Vorabversionen, fehlende
  Metadaten, numerischer Vergleich), Atom-Rückfall, yml-Prüfung (Pfade, Prüfsummen, Größen, Versionen, YAML-Typen),
  Dateiwahl je Architektur, sha512, erlaubte Adressen, Art je System, macOS-Entscheidungen und Bundle-Prüfung,
  Meeting-Erkennung, Start-Auswertung, Einstellung lesen/schreiben – und das macOS-Hilfsskript selbst mit `/bin/sh`
  (Warten auf das Ende, Austausch, Neustart, fehlendes Bundle, Wiederherstellen bei Fehler, Sonderzeichen in Pfaden
  ohne Einschleusung; unter Windows übersprungen).
- **Update-E2E** (`test/e2e/aktualisierung-e2e.js`, im Workflow nach dem Bauen auf jedem Runner): baut eine alte
  Version `0.0.1` (`-c.extraMetadata.version=0.0.1`, gleiche Quelle), startet sie mit dem Test-Haken
  (`AGORA_DESKTOP_TEST=1`, `AGORA_DESKTOP_UPDATE_TEST=neustart|beenden`, `AGORA_DESKTOP_UPDATE_FEED=http://127.0.0.1:…/`
  – der Feed-Override gilt nur im Testlauf, http nur für 127.0.0.1/localhost) gegen einen lokalen Feed (`test/e2e/feed.js`,
  mit Range-Anfragen) mit den frisch gebauten Paketen und Metadaten aus `dist/`:
  - macOS (arm64): manipulierte sha512 → abgelehnt, Bundle unverändert, keine Reste; schreibgeschützter Ordner → nur
    Hinweis, nichts geladen; Update beim Beenden → Bundle hat die neue Version, Signatur gültig, keine App läuft;
    Update mit Neustart → neue Version startet (über `open`) und meldet beim Start den Erfolg in `aktualisierung.json`.
    Vorher entfernt der Schritt Profil und Schlüsselbund-Eintrag „Agora Safe Storage“ der Start-Probe (sonst
    Schlüsselbund-Dialog, den niemand beantwortet → die alte App hängt beim Beenden). Endet eine App nicht, zeigt der
    Test Prozesse und `sample` des Hauptprozesses.
  - Windows (x64): zip-Fassung → nur Hinweis; alte Version still installieren (`/S`), Update mit Neustart → geladen
    wird nur `-win-x64.exe`, `Agora.exe` hat danach die neue Version, die neue Version startet und meldet den Erfolg.
  - Linux (x64, `xvfb-run`, AppImage ohne FUSE über `APPIMAGE_EXTRACT_AND_RUN=1`): entpackte App (wie deb) → nur
    Hinweis; AppImage-Update mit Neustart → neue Datei, alte weg, neue Version meldet Erfolg.
  - Überall: keine Anfrage trägt `x-user-staging-id`. Ergebnis als Tabelle in der Zusammenfassung des Laufs.
  - Lokal (Linux, Architektur des Rechners): `sh desktop/scripts/docker-update-e2e.sh`.

## Bauen

```sh
sh desktop/scripts/docker-bauen.sh     # in Docker: npm ci, Tests, AppImage + deb für arm64 und x64 → desktop/dist/
rm -rf desktop/node_modules desktop/.cache desktop/dist   # danach aufräumen (~1 GB)
```

GitHub Actions (`.github/workflows/desktop.yml`) baut bei einem Tag `desktop-v<version>` (muss zur Version in
`desktop/package.json` passen) Pakete für Linux (AppImage, deb; x64 + arm64), Windows (NSIS-Installer, zip; x64 +
arm64) und macOS (dmg, zip; arm64 und x64 getrennt) samt Update-Metadaten (`latest*.yml`, `.blockmap`), führt je
System den Update-E2E-Test aus und legt alles als Artefakte des Laufs ab (30 Tage). Sind alle drei Systeme gebaut und
getestet, erstellt der Job `release` (`contents: write`) das **GitHub-Release** „Agora Desktop <version>“ (als
„Latest“) mit allen `.exe`, `.dmg`, `.zip`, `.AppImage`, `.deb`, `latest*.yml`, `.blockmap` und `SHA256SUMS`. Die Notizen (DE + EN: was die App ist, Downloads,
Warnungen beim ersten Start, Prüfsummen) stehen in `desktop/RELEASE-NOTES.md`; der Job ersetzt `{{VERSION}}` und
hängt die Prüfsummen an. Ein erneuter Lauf („Re-run failed jobs“) ersetzt Dateien und Notizen des bestehenden
Releases. „Run workflow“ von Hand baut nur (kein Release).

Neue Version: `version` in `desktop/package.json` und `desktop/package-lock.json` heben, committen, dann
`git tag desktop-v1.1.1 && git push github desktop-v1.1.1`. Sobald das Release veröffentlicht ist, holen sich die
installierten Apps (ab 1.1.0) die neue Version innerhalb von 6 Stunden bzw. beim nächsten Start.

### Signatur

Ohne gekaufte Zertifikate (Entscheidung von Florian):

- **Windows:** unsigniert. SmartScreen warnt („Der Computer wurde durch Windows geschützt“) → **Weitere
  Informationen** → **Trotzdem ausführen**.
- **macOS:** **ad-hoc signiert** (`mac.identity: "-"` in `desktop/package.json`; electron-builder 26.18.0 →
  `@electron/osx-sign` → `codesign --sign -`), mit Hardened Runtime, **nicht notarisiert**. Ganz ohne Signatur
  (vorher `identity: null`) startet die arm64-App auf Apple-Chips gar nicht: electron-builder verändert das
  Electron-Bundle (Name, Info.plist, Ressourcen), damit ist Electrons eigene Signatur ungültig, und arm64-Code braucht
  eine gültige Signatur. Ad-hoc ist keine Identität und kein Zertifikat – nur Prüfsummen des Codes.
  - Ad-hoc hat keine Team-ID. Mit Hardened Runtime lehnt die Library-Validation dann das Electron Framework und das
    robotjs-Modul ab („mapped file has no Team ID“) – deshalb steht `com.apple.security.cs.disable-library-validation`
    in `build/entitlements.mac.plist`. electron-builder warnt beim Bauen trotzdem („ad-hoc signing with
    hardenedRuntime enabled requires …“) – erwartet.
  - Getrennte Pakete für arm64 und x64 statt `universal`: robotjs bringt schon ein universelles Prebuild mit, das
    `@electron/universal` beim Zusammenführen nur mit Sonderregeln (`x64ArchFiles`) annimmt – zwei Pakete sind der
    robustere Weg.
  - Der Workflow prüft auf dem Mac-Runner je App `codesign --verify --deep --strict`, `Signature=adhoc`, die Hardened
    Runtime und das Entitlement und startet die App für die Runner-Architektur (macos-15: arm64) 20 s lang
    (Start-Probe; beendet sie sich vorher, schlägt der Lauf fehl).
  - Heruntergeladene Apps blockiert Gatekeeper trotzdem (Quarantäne, nicht notarisiert): bis macOS 14 Rechtsklick →
    Öffnen; ab macOS 15 einmal starten, dann Systemeinstellungen → Datenschutz & Sicherheit → „Dennoch öffnen“; immer:
    `xattr -dr com.apple.quarantine /Applications/Agora.app`. Freigaben (Bedienungshilfen für die Fernsteuerung,
    Kamera/Mikrofon) hängen an der Signatur und sind nach einem Update ggf. neu zu erteilen.
- **Echt signieren** (später): Code-Signing-Zertifikat (Windows) bzw. Apple-Developer-Konto + Notarisierung (macOS)
  als Secrets (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`). Dann
  `mac.identity` entfernen (oder den Zertifikatsnamen eintragen), `CSC_IDENTITY_AUTO_DISCOVERY` im Workflow streichen,
  `disable-library-validation` aus den Entitlements nehmen und die Prüfung auf `Signature=adhoc` im Workflow anpassen.
  Mit einer Developer-ID-Signatur ginge auf macOS auch electron-updaters `MacUpdater` (Squirrel.Mac); der eigene
  Updater funktioniert aber weiter (er prüft nur `codesign --verify`, nicht die Identität). Unter Windows könnte dann
  `publisherName` die Signatur der Updates prüfen (in `loadUpdateConfig` in `src/aktualisierer.js` eintragen).

## Smoke-Test

```sh
# Testinstanz + Raum: siehe tests/e2e/docker-compose.test.yml; dann
ADRESSE=http://127.0.0.1:8221/r/<code> sh desktop/scripts/docker-smoke.sh
```

Startet die gebaute App (`dist/linux-arm64-unpacked/agora`) unter xvfb in Docker (`--no-sandbox` nur dort, weil im
Container der Sandbox-Helfer fehlt) und prüft mit dem Test-Haken: Brücke klein und ohne Node, Beitritt als Gast,
Kürzel Mikro/Kamera/Hand schalten die Knöpfe um und zurück, unbekannte Aktionen werden verworfen, Navigation nach
außen gesperrt (an den Standardbrowser übergeben), Benachrichtigungen/Standort abgelehnt, Bildschirmfreigabe über
`desktopCapturer`. Der Test-Haken löst die Kürzel so aus, wie es `globalShortcut` täte; den echten Tastendruck auf
Systemebene prüft er nicht (unter xvfb ohne Fenstermanager nicht verlässlich).

### Ergebnis 26.11.2026 (Linux arm64, Docker, xvfb)

| Prüfung | Ergebnis |
|---|---|
| Bau (`docker-bauen.sh`, ~3 min) | `Agora-1.0.0-linux-arm64.AppImage` 121 MB, `…-arm64.deb` 91 MB, `…-x86_64.AppImage` 120 MB, `…-amd64.deb` 96 MB |
| Kürzel registriert (globalShortcut) | Mikro, Kamera, Hand: ja |
| Brücke | nur `beiKuerzel`, `desktop`; `require`/`process`/`module` in der Seite undefiniert |
| Beitritt als Gast | ok |
| Kürzel Mikro / Kamera / Hand | Knopf schaltet um und wieder zurück (je ok) |
| unbekannte Aktion (`verlassen`) | vom Hauptprozess und von der Brücke verworfen |
| Bildschirmfreigabe | `desktopCapturer`-Quelle `screen:…` geteilt, eigene Kachel erscheint |
| Navigation nach außen | gesperrt, an den Standardbrowser übergeben (`location.href` und `window.open`) |
| Rechte | Benachrichtigungen `denied`, Standort `denied` |

Windows- und macOS-Pakete sind nur im Workflow gebaut (hier nicht ausgeführt: kein Windows/Mac, Workflow nicht
ausgelöst). Nach der Umstellung auf die ad-hoc-Signatur (1.12.2026) lief `docker-bauen.sh` erneut grün (13 Tests,
AppImage + deb für arm64 und x64) – electron-builder prüft dabei die ganze Konfiguration, also auch `mac.identity: "-"`.
Signatur und Start der Mac-App prüft erst der Workflow auf dem Mac-Runner.

## Grenzen

- Versucht die Seite selbst, im Fenster nach außen zu navigieren (`location.href = 'https://…'`), verwirft die App
  das – aber `livekit-client` hat beim `beforeunload` das Meeting schon getrennt. In Agora führen solche Links nicht aus
  dem Meeting heraus (Links im Chat öffnen mit `target=_blank` → Standardbrowser, ohne Trennung).
- Fernsteuerung: Grenzen je System siehe oben (Wayland, macOS-Bedienungshilfen, Windows-UAC; nur ganze Bildschirme).
- Linux: Das Tray-Symbol braucht einen Statusbereich (GNOME nur mit AppIndicator-Erweiterung) – ohne Tray gibt es
  auch „Nach Updates suchen…“ und den Haken „Automatisch aktualisieren“ nicht im Menü (dann `automatischAktualisieren`
  in der Datei setzen; automatisch gesucht wird trotzdem).
- Automatische Updates: Windows-zip und deb melden nur neue Versionen; macOS nur aus einem beschreibbaren Ordner
  (nicht aus dem DMG). Sollte macOS (App-Verwaltung, ab macOS 13) das Ersetzen des Bundles verweigern, stellt das
  Hilfsskript die alte Version wieder her und die App meldet beim nächsten Start „Update nicht installiert“ mit Link.
