**Agora Android {{VERSION}}** – die Android-App für [Agora](https://agora.slxt.dev), Videokonferenzen im Browser.
*English below.*

Die App öffnet agora.slxt.dev im Vollbild über Chrome (Trusted Web Activity). Meetings, Kamera, Mikrofon,
Bildschirmfreigabe und Ende-zu-Ende-Verschlüsselung laufen wie in Chrome; Neuerungen der Seite kommen ohne neue App.

### Neu

- **Automatische Updates:** Die App sieht etwa alle 12 Stunden nach, ob es eine neue Version gibt, und bietet sie beim
  Start an – **Jetzt aktualisieren** oder **Später** (24 Stunden Ruhe). Einladungslinks werden dabei nie aufgehalten.
- **Fester Agora-Schlüssel:** Die APK ist mit dem Agora-Schlüssel signiert, den agora.slxt.dev bestätigt – die
  **Adressleiste oben verschwindet**, und Einladungslinks öffnen direkt die App.

### Installieren

1. `agora-{{VERSION}}.apk` auf dem Telefon herunterladen und antippen (Android 7 oder neuer, Chrome installiert).
2. Android fragt nach **„Unbekannte Apps installieren“** für den Browser bzw. Dateimanager → **Zulassen**, zurück,
   **Installieren**. Warnt Google Play Protect vor einer unbekannten App → **Trotzdem installieren**.
3. Agora öffnen – die App lädt agora.slxt.dev.

### Umstieg von der Testversion 1.0.0 (einmalig)

Die 1.0.0 war ein Test-Build mit einem anderen Schlüssel – darüber lässt Android kein Update zu („App nicht
installiert“). Deshalb **einmal Agora deinstallieren** und dann diese Version installieren. Anmeldung und
Einstellungen liegen in Chrome und bleiben erhalten. Ab jetzt kommen Updates direkt in der App.

### Updates

- Gibt es eine neue Version, erscheint beim Start „Agora X.Y.Z ist da“. Beim ersten Update fragt Android einmal nach
  der Erlaubnis **„Unbekannte Apps installieren“** für Agora (nur für eigene Updates), danach bestätigt man mit
  **Aktualisieren**; Agora schließt sich dabei kurz – danach einfach wieder öffnen.
- Vor der Installation prüft die App jede neue APK: Prüfsumme laut `SHA256SUMS` und derselbe Signaturschlüssel wie die
  installierte App.
- Die App fragt dafür nur die öffentliche Release-Liste bei GitHub ab – ohne Konto, Geräte-ID oder andere Kennungen.
- Für die spätere Play-Store-Version gilt: anderer Schlüssel (Google signiert dort selbst), also vorher deinstallieren;
  dort kommen Updates über Google Play.

### Prüfen

- Datei: SHA-256 in `SHA256SUMS` (unten), z. B. `sha256sum -c SHA256SUMS`.
- Signaturzertifikat (SHA-256): `{{SHA256}}` – prüfen mit `apksigner verify --print-certs agora-{{VERSION}}.apk`.

---

**Agora Android {{VERSION}}** – the Android app for [Agora](https://agora.slxt.dev), video meetings in the browser.

The app opens agora.slxt.dev full screen via Chrome (Trusted Web Activity). Meetings, camera, microphone, screen
sharing and end-to-end encryption work as in Chrome; updates to the site arrive without a new app.

### New

- **Automatic updates:** About every 12 hours the app checks for a new version and offers it at launch – **Update
  now** or **Later** (quiet for 24 hours). Invitation links are never held up by this.
- **Fixed Agora key:** The APK is signed with the Agora key that agora.slxt.dev verifies – the **address bar at the
  top is gone**, and invitation links open the app directly.

### Install

1. Download `agora-{{VERSION}}.apk` on your phone and tap it (Android 7 or later, Chrome installed).
2. Android asks to allow **“Install unknown apps”** for your browser or file manager → **Allow**, go back,
   **Install**. If Google Play Protect warns about an unknown app → **Install anyway**.
3. Open Agora – the app loads agora.slxt.dev.

### Switching from the 1.0.0 test build (once)

1.0.0 was a test build signed with a different key, so Android does not allow updating it (“App not installed”).
Please **uninstall Agora once** and then install this version. Your sign-in and settings live in Chrome and are kept.
From now on, updates arrive right in the app.

### Updates

- When a new version is available, “Agora X.Y.Z is here” appears at launch. For the first update Android asks once for
  the permission **“Install unknown apps”** for Agora (used only for its own updates); then confirm with **Update**;
  Agora closes briefly – just open it again afterwards.
- Before installing, the app checks every new APK: checksum from `SHA256SUMS` and the same signing key as the installed
  app.
- For this the app only fetches the public release list from GitHub – no account, device ID or other identifiers.
- The later Play Store version uses a different key (Google signs it), so uninstall first; there, updates come via
  Google Play.

### Verify

- File: SHA-256 in `SHA256SUMS` (below), e.g. `sha256sum -c SHA256SUMS`.
- Signing certificate (SHA-256): `{{SHA256}}` – check with `apksigner verify --print-certs agora-{{VERSION}}.apk`.

License: Elastic License 2.0 · Docs: [docs/MOBIL.md](https://github.com/slxt47/agora/blob/main/docs/MOBIL.md)
