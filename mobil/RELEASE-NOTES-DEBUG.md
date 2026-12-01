**Agora Android {{VERSION}}** – die Android-App für [Agora](https://agora.slxt.dev), Videokonferenzen im Browser.
*English below.*

Die App öffnet agora.slxt.dev im Vollbild über Chrome (Trusted Web Activity). Meetings, Kamera, Mikrofon,
Bildschirmfreigabe und Ende-zu-Ende-Verschlüsselung laufen wie in Chrome; Neuerungen der Seite kommen ohne neue App.

> **Test-Build:** Diese APK ist **nicht mit einem Release-Schlüssel signiert**, sondern mit dem Debug-Schlüssel, den
> der Build-Lauf selbst erzeugt hat. Sie ist zum Ausprobieren gedacht und kommt nicht aus dem Play Store.

### Installieren

1. `agora-{{VERSION}}.apk` auf dem Telefon herunterladen und antippen (Android 7 oder neuer, Chrome installiert).
2. Android fragt nach **„Unbekannte Apps installieren“** für den Browser bzw. Dateimanager → **Zulassen**, zurück,
   **Installieren**. Warnt Google Play Protect vor einer unbekannten App → **Trotzdem installieren**.
3. Agora öffnen – die App lädt agora.slxt.dev.

### Was bei diesem Test-Build anders ist

- **Oben steht eine kleine Adressleiste** (agora.slxt.dev): Ohne Release-Signatur kann Android die Verknüpfung mit
  der Domain nicht bestätigen. Sonst funktioniert alles gleich.
- Einladungslinks öffnen sich in Chrome, nicht automatisch in der App (derselbe Grund).
- **Updates:** Jeder Test-Build hat einen eigenen Schlüssel. Eine neuere Version lässt sich deshalb nicht über diese
  installieren („App nicht installiert“, „Konflikt mit vorhandenem Paket“) → Agora deinstallieren, neue Version
  installieren. Dasselbe gilt für den späteren Wechsel auf eine signierte Version oder den Play Store. Anmeldung und
  Einstellungen liegen in Chrome und bleiben dabei erhalten.

### Prüfen

- Datei: SHA-256 in `SHA256SUMS` (unten), z. B. `sha256sum -c SHA256SUMS`.
- Signaturzertifikat dieses Builds (SHA-256): `{{SHA256}}` –
  prüfen mit `apksigner verify --print-certs agora-{{VERSION}}.apk`.

---

**Agora Android {{VERSION}}** – the Android app for [Agora](https://agora.slxt.dev), video meetings in the browser.

The app opens agora.slxt.dev full screen via Chrome (Trusted Web Activity). Meetings, camera, microphone, screen
sharing and end-to-end encryption work as in Chrome; updates to the site arrive without a new app.

> **Test build:** This APK is **not signed with a release key** but with the debug key the build run generated
> itself. It is meant for trying Agora out and does not come from the Play Store.

### Install

1. Download `agora-{{VERSION}}.apk` on your phone and tap it (Android 7 or later, Chrome installed).
2. Android asks to allow **“Install unknown apps”** for your browser or file manager → **Allow**, go back,
   **Install**. If Google Play Protect warns about an unknown app → **Install anyway**.
3. Open Agora – the app loads agora.slxt.dev.

### What is different in this test build

- **A small address bar is shown at the top** (agora.slxt.dev): without a release signature Android cannot verify the
  link to the domain. Everything else works the same.
- Invitation links open in Chrome, not automatically in the app (same reason).
- **Updates:** Every test build has its own key, so a newer version cannot be installed over this one (“App not
  installed”, “conflicts with an existing package”) → uninstall Agora, install the new version. The same applies when
  switching to a signed version or the Play Store later. Your sign-in and settings live in Chrome and are kept.

### Verify

- File: SHA-256 in `SHA256SUMS` (below), e.g. `sha256sum -c SHA256SUMS`.
- Signing certificate of this build (SHA-256): `{{SHA256}}` –
  check with `apksigner verify --print-certs agora-{{VERSION}}.apk`.

License: Elastic License 2.0 · Docs: [docs/MOBIL.md](https://github.com/slxt47/agora/blob/main/docs/MOBIL.md)
