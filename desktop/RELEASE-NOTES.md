**Agora Desktop {{VERSION}}** – die Desktop-App für [Agora](https://agora.slxt.dev), Videokonferenzen im Browser.
*English below.*

Die App öffnet agora.slxt.dev – oder deinen eigenen Agora-Server – in einem eigenen Fenster und ergänzt, was im
Browser nicht geht: systemweite Tastenkürzel für Mikrofon, Kamera und Hand, ein Tray-Symbol, `agora://`-Links, eine
eigene Bildschirmauswahl und die Fernsteuerung beim Bildschirmteilen. Meetings, Ende-zu-Ende-Verschlüsselung,
Whiteboard und Aufnahme sind dieselbe Web-App; Neuerungen der Seite kommen ohne neues Paket an.

### Download

| System | Datei |
|---|---|
| Windows 10/11 | `Agora-{{VERSION}}-win.exe` (Installer für x64 und ARM64) · `…-win-x64.exe` / `…-win-arm64.exe` (nur eine Architektur) · `…-win-x64.zip` / `…-win-arm64.zip` (ohne Installation) |
| macOS mit Apple-Chip (M1 und neuer) | `Agora-{{VERSION}}-mac-arm64.dmg` (oder `.zip`) |
| macOS mit Intel-Chip | `Agora-{{VERSION}}-mac-x64.dmg` (oder `.zip`) |
| Linux x64 | `Agora-{{VERSION}}-linux-x86_64.AppImage` · `…-linux-amd64.deb` |
| Linux ARM64 | `Agora-{{VERSION}}-linux-arm64.AppImage` · `…-linux-arm64.deb` |

Eigener Server: im Tray-Menü „Einstellungen (Datei) öffnen“, `"adresse": "https://dein-server/"` eintragen, App neu
starten.

### Nicht signiert – Warnung beim ersten Start

Die Pakete sind **nicht** mit einem gekauften Zertifikat signiert (kein Windows-Code-Signing-Zertifikat, kein
Apple-Developer-Konto). Deshalb warnt das System beim ersten Start:

- **Windows:** SmartScreen meldet „Der Computer wurde durch Windows geschützt“ → **Weitere Informationen** →
  **Trotzdem ausführen**.
- **macOS:** Die App ist nur **ad-hoc signiert** (ohne Apple-Konto, damit sie auf Apple-Chips überhaupt startet) und
  **nicht notarisiert**. DMG öffnen, Agora in „Programme“ ziehen, dann einmal freigeben:
  - macOS 14 und älter: im Finder **Rechtsklick auf Agora → Öffnen → Öffnen**.
  - macOS 15 und neuer: Agora einmal starten und die Meldung schließen, dann **Systemeinstellungen → Datenschutz &
    Sicherheit → „Dennoch öffnen“**.
  - Oder im Terminal (geht immer, auch wenn macOS „ist beschädigt“ meldet):
    `xattr -dr com.apple.quarantine /Applications/Agora.app`
  - Für die Fernsteuerung braucht Agora die Freigabe **Bedienungshilfen** (Systemeinstellungen → Datenschutz &
    Sicherheit). Nach einem Update ggf. erneut erteilen – die ad-hoc-Signatur ändert sich mit jeder Version.
- **Linux:** AppImage ausführbar machen (`chmod +x Agora-*.AppImage`) oder das deb installieren
  (`sudo apt install ./Agora-*.deb`).

Kein Auto-Update: neue Versionen erscheinen hier.

### Prüfsummen

`SHA256SUMS` (auch unten) enthält den SHA-256 jeder Datei. Prüfen:
Linux `sha256sum -c --ignore-missing SHA256SUMS` · macOS `shasum -a 256 Agora-{{VERSION}}-mac-arm64.dmg` ·
Windows (PowerShell) `Get-FileHash .\Agora-{{VERSION}}-win.exe` – und mit der Zeile in `SHA256SUMS` vergleichen.

---

**Agora Desktop {{VERSION}}** – the desktop app for [Agora](https://agora.slxt.dev), video meetings in the browser.

The app opens agora.slxt.dev – or your own Agora server – in its own window and adds what a browser can't do:
system-wide shortcuts for microphone, camera and raised hand, a tray icon, `agora://` links, its own screen picker
and remote control while sharing your screen. Meetings, end-to-end encryption, whiteboard and recording are the same
web app; updates to the site arrive without a new package.

### Download

| System | File |
|---|---|
| Windows 10/11 | `Agora-{{VERSION}}-win.exe` (installer for x64 and ARM64) · `…-win-x64.exe` / `…-win-arm64.exe` (single architecture) · `…-win-x64.zip` / `…-win-arm64.zip` (no installation) |
| macOS with Apple silicon (M1 and later) | `Agora-{{VERSION}}-mac-arm64.dmg` (or `.zip`) |
| macOS with Intel | `Agora-{{VERSION}}-mac-x64.dmg` (or `.zip`) |
| Linux x64 | `Agora-{{VERSION}}-linux-x86_64.AppImage` · `…-linux-amd64.deb` |
| Linux ARM64 | `Agora-{{VERSION}}-linux-arm64.AppImage` · `…-linux-arm64.deb` |

Own server: tray menu → “Einstellungen (Datei) öffnen” (settings file), set `"adresse": "https://your-server/"`,
restart the app.

### Not signed – warning on first start

The packages are **not** signed with a purchased certificate (no Windows code-signing certificate, no Apple
Developer account), so the system warns on first start:

- **Windows:** SmartScreen says “Windows protected your PC” → **More info** → **Run anyway**.
- **macOS:** The app is only **ad-hoc signed** (no Apple account; required so it starts at all on Apple silicon) and
  **not notarized**. Open the DMG, drag Agora to Applications, then allow it once:
  - macOS 14 and earlier: in Finder **right-click Agora → Open → Open**.
  - macOS 15 and later: start Agora once and dismiss the message, then **System Settings → Privacy & Security →
    “Open Anyway”**.
  - Or in Terminal (always works, also when macOS says the app “is damaged”):
    `xattr -dr com.apple.quarantine /Applications/Agora.app`
  - Remote control needs the **Accessibility** permission (System Settings → Privacy & Security). You may have to grant
    it again after an update – the ad-hoc signature changes with every version.
- **Linux:** make the AppImage executable (`chmod +x Agora-*.AppImage`) or install the deb
  (`sudo apt install ./Agora-*.deb`).

No auto-update: new versions are published here.

### Checksums

`SHA256SUMS` (also below) lists the SHA-256 of every file. Verify:
Linux `sha256sum -c --ignore-missing SHA256SUMS` · macOS `shasum -a 256 Agora-{{VERSION}}-mac-arm64.dmg` ·
Windows (PowerShell) `Get-FileHash .\Agora-{{VERSION}}-win.exe` – and compare with the line in `SHA256SUMS`.

License: Elastic License 2.0 · Docs: [docs/DESKTOP.md](https://github.com/slxt47/agora/blob/main/docs/DESKTOP.md)
