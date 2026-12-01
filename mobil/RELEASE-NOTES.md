**Agora Android {{VERSION}}** – die Android-App für [Agora](https://agora.slxt.dev), Videokonferenzen im Browser.
*English below.*

Die App öffnet agora.slxt.dev im Vollbild über Chrome (Trusted Web Activity). Meetings, Kamera, Mikrofon,
Bildschirmfreigabe und Ende-zu-Ende-Verschlüsselung laufen wie in Chrome; Neuerungen der Seite kommen ohne neue App.

### Installieren

1. `agora-{{VERSION}}.apk` auf dem Telefon herunterladen und antippen (Android 7 oder neuer, Chrome installiert).
2. Android fragt nach **„Unbekannte Apps installieren“** für den Browser bzw. Dateimanager → **Zulassen**, zurück,
   **Installieren**. Warnt Google Play Protect vor einer unbekannten App → **Trotzdem installieren**.
3. Agora öffnen – die App lädt agora.slxt.dev.

### Gut zu wissen

- Die APK ist mit dem Agora-Schlüssel signiert: spätere Versionen von hier lassen sich einfach darüber installieren.
- War vorher ein **Test-Build** installiert (anderer Schlüssel), diesen zuerst deinstallieren. Für den Wechsel zur
  Play-Store-Version gilt dasselbe (Google signiert dort selbst). Anmeldung und Einstellungen liegen in Chrome und
  bleiben erhalten.
- Steht oben eine kleine Adressleiste, ist die Domain-Bestätigung für diesen Schlüssel noch nicht hinterlegt –
  sonst funktioniert alles gleich.

### Prüfen

- Datei: SHA-256 in `SHA256SUMS` (unten), z. B. `sha256sum -c SHA256SUMS`.
- Signaturzertifikat (SHA-256): `{{SHA256}}` – prüfen mit `apksigner verify --print-certs agora-{{VERSION}}.apk`.

---

**Agora Android {{VERSION}}** – the Android app for [Agora](https://agora.slxt.dev), video meetings in the browser.

The app opens agora.slxt.dev full screen via Chrome (Trusted Web Activity). Meetings, camera, microphone, screen
sharing and end-to-end encryption work as in Chrome; updates to the site arrive without a new app.

### Install

1. Download `agora-{{VERSION}}.apk` on your phone and tap it (Android 7 or later, Chrome installed).
2. Android asks to allow **“Install unknown apps”** for your browser or file manager → **Allow**, go back,
   **Install**. If Google Play Protect warns about an unknown app → **Install anyway**.
3. Open Agora – the app loads agora.slxt.dev.

### Good to know

- The APK is signed with the Agora key: later versions from here install right over it.
- If a **test build** was installed before (different key), uninstall it first. The same applies when switching to
  the Play Store version (Google signs it with its own key). Your sign-in and settings live in Chrome and are kept.
- If a small address bar shows at the top, the domain verification for this key is not set up yet – everything else
  works the same.

### Verify

- File: SHA-256 in `SHA256SUMS` (below), e.g. `sha256sum -c SHA256SUMS`.
- Signing certificate (SHA-256): `{{SHA256}}` – check with `apksigner verify --print-certs agora-{{VERSION}}.apk`.

License: Elastic License 2.0 · Docs: [docs/MOBIL.md](https://github.com/slxt47/agora/blob/main/docs/MOBIL.md)
