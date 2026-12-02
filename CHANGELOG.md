# Änderungen

## 1.0.0 – noch nicht veröffentlicht

- **Logo in der slxt-Icon-Familie** (02.12.2026): Favicon, apple-touch-icon, Manifest-Icons, Kopf-Logo und
  Warte-Symbol zeigen das Familien-Zeichen (Nachtquadrat, Komet, weiße Kamera, Farbpunkt) statt des blauen
  Quadrats. Icons liegen im Repo, `sh web/scripts/icons.sh` rendert sie neu (siehe docs/OBERFLAECHE.md). Desktop-
  und Android-App folgen mit dem nächsten App-Release.
- **Lizenz: ab dieser Version Elastic License 2.0** (vorher MIT). Alles bis einschließlich Commit `4359ee4` auf `main`
  (1. Dezember 2026) bleibt unter der MIT-Lizenz. Erlaubt: selbst hosten und für eigene Zwecke anpassen. Nicht erlaubt:
  als Dienst für Dritte anbieten, die Lizenzprüfung entfernen oder umgehen.
- Selbst installierbar: Release-Image `ghcr.io/slxt47/agora:<version>` (amd64 + arm64) per Tag, Installer in
  `slxt47/agora-server`; Version aus `VERSION` in `/api/gesund`.
- Lizenzprüfung nur auf selbst installierten Servern (`AGORA_LIZENZ`), täglich, Anzeige im Admin-Bereich; nach Ablauf
  läuft Agora weiter.
- `python -m app.verwaltung`: Datenbank sichern, Konto ohne SMTP freischalten, Lizenzstatus.
- Links zur Hilfe-Seite help-agora.slxt.dev (Sprache der App: deutsch oder `/en/`): Fußzeile, Mehr-Menü und
  Tastenkürzel im Meeting, Kamera-/Mikrofon-Fehler in der Lobby, Konto → Entwickler, Admin-Bereich.
- Apps als GitHub-Releases per Tag: `desktop-v<version>` → „Agora Desktop <version>“ (Windows, macOS, Linux +
  `SHA256SUMS`, Notizen `desktop/RELEASE-NOTES.md`), `android-v<version>` → „Agora Android <version>“
  (`agora-<version>.apk` + `SHA256SUMS`; die CI legt einen Entwurf mit dem unsignierten APK an,
  `mobil/scripts/release-signieren.sh` signiert auf dem Server mit dem Upload-Schlüssel und veröffentlicht).
  Ohne gekaufte Zertifikate; die Mac-App ist jetzt ad-hoc signiert (`mac.identity: "-"`), sonst startet sie auf
  Apple-Chips nicht – der Workflow prüft Signatur und Start auf dem Mac-Runner.
- Desktop-App 1.1.0: **automatische Updates** aus den GitHub-Releases (Prüfung 30 s nach dem Start, dann alle 6 h,
  Download im Hintergrund, Installation beim Beenden oder per „Neu starten“; Windows-Installer und Linux-AppImage über
  electron-updater, macOS mit eigenem Updater wegen der Ad-hoc-Signatur; `.deb` und Windows-Zip nur Hinweis).
  Abschaltbar im Tray-Menü („Automatisch aktualisieren“). Wer 1.0.0 hat, installiert 1.1.0 einmal von Hand.
- Android-App 1.1.0: **automatische Updates** aus den GitHub-Releases (Prüfung etwa alle 12 h, Hinweis beim Start mit
  „Jetzt aktualisieren“/„Später“, Prüfsumme und Signaturschlüssel werden vor der Installation geprüft, ohne Kennungen);
  fest mit dem Upload-Schlüssel signiert, daher ohne Adressleiste. Wer den Test-Build 1.0.0 hat, installiert einmal neu.

# Changes

## 1.0.0 – not released yet

- **License: Elastic License 2.0 from this version on** (previously MIT). Everything up to and including commit
  `4359ee4` on `main` (1 December 2026) remains under the MIT License.
- Self-hostable: release image per tag, installer in `slxt47/agora-server`, daily license check only on self-hosted
  servers (`AGORA_LIZENZ`); Agora keeps running after the license expires.
- Links to the help site help-agora.slxt.dev (in the app's language): footer, meeting “More” menu and shortcuts,
  camera/microphone errors in the lobby, Account → Developer, admin area.
- Apps as GitHub releases per tag: `desktop-v<version>` → “Agora Desktop <version>” (Windows, macOS, Linux +
  `SHA256SUMS`), `android-v<version>` → “Agora Android <version>” (`agora-<version>.apk` + `SHA256SUMS`; CI creates a
  draft with the unsigned APK, `mobil/scripts/release-signieren.sh` signs it on the server and publishes it). No
  purchased certificates; the Mac app is now ad-hoc signed so it starts on Apple silicon – the workflow checks
  signature and launch on the macOS runner.
- Desktop app 1.1.0: **automatic updates** from the GitHub releases (check 30 s after start, then every 6 h, background
  download, installed on quit or via “Restart”; Windows installer and Linux AppImage via electron-updater, macOS with
  its own updater because of the ad-hoc signature; `.deb` and Windows zip only show a notice). Can be switched off in
  the tray menu (“Automatically update”). Users of 1.0.0 install 1.1.0 once by hand.
- Android app 1.1.0: **automatic updates** from the GitHub releases (check about every 12 h, prompt at launch with
  “Update now”/“Later”, checksum and signing key verified before installing, no identifiers sent); signed with the
  fixed upload key, so no address bar. Users of the 1.0.0 test build reinstall once.
