# Änderungen

## 1.0.0 – noch nicht veröffentlicht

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
  (`agora-<version>.apk` + `SHA256SUMS`; ohne Signatur-Secrets das Debug-APK als Test-Build). Ohne gekaufte
  Zertifikate; die Mac-App ist jetzt ad-hoc signiert (`mac.identity: "-"`), sonst startet sie auf Apple-Chips nicht –
  der Workflow prüft Signatur und Start auf dem Mac-Runner.

# Changes

## 1.0.0 – not released yet

- **License: Elastic License 2.0 from this version on** (previously MIT). Everything up to and including commit
  `4359ee4` on `main` (1 December 2026) remains under the MIT License.
- Self-hostable: release image per tag, installer in `slxt47/agora-server`, daily license check only on self-hosted
  servers (`AGORA_LIZENZ`); Agora keeps running after the license expires.
- Links to the help site help-agora.slxt.dev (in the app's language): footer, meeting “More” menu and shortcuts,
  camera/microphone errors in the lobby, Account → Developer, admin area.
- Apps as GitHub releases per tag: `desktop-v<version>` → “Agora Desktop <version>” (Windows, macOS, Linux +
  `SHA256SUMS`), `android-v<version>` → “Agora Android <version>” (`agora-<version>.apk` + `SHA256SUMS`; the debug APK
  as a test build while no signing secrets are set). No purchased certificates; the Mac app is now ad-hoc signed so it
  starts on Apple silicon – the workflow checks signature and launch on the macOS runner.
