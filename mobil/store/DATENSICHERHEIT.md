# Play Console: Datensicherheit, Inhaltsbewertung, App-Inhalte

Antworten für die Formulare unter **Play Console → Richtlinien → App-Inhalte**, abgeleitet aus dem Code (Stand
30.11.2026). Die Android-App ist eine Trusted Web Activity: Sie selbst erhebt nichts; alles läuft über die Web-App
`agora.slxt.dev` in Chrome. Google verlangt trotzdem die Angaben für die Web-App, die die App anzeigt.

**Selbst-Update (ab 1.1.0, nur die APK aus den GitHub-Releases):** Die App fragt etwa alle 12 h die öffentliche
Release-Liste bei `api.github.com` ab und lädt neue Versionen von `github.com` bzw. GitHubs Download-Servern – ohne
Konto, Geräte-ID, Cookies oder Gerätemodell (User-Agent fest `Agora-Android-Update`); GitHub sieht nur die IP-Adresse.
Gespeichert wird nur auf dem Gerät (Zeitpunkte, gefundene Version, „Später“). Dafür stehen im Manifest `INTERNET`,
`ACCESS_NETWORK_STATE` und `REQUEST_INSTALL_PACKAGES` (`update/`, docs/MOBIL.md „Auto-Update“). Für **Google Play**
gilt das nicht: Bei Play-Installationen prüft die App nie selbst (Play erlaubt kein Selbst-Update), und vor einem
Play-Upload muss `REQUEST_INSTALL_PACKAGES` aus dem Manifest – sonst verlangt die Play Console eine Begründung für das
Recht, und Selbst-Updates sind keine. Im Formular ändert das Selbst-Update nichts (keine Nutzerdaten erhoben oder
geteilt).

Wenn sich am Server etwas ändert (z. B. KI-Zusammenfassung, Server-Aufnahme, Anmeldung mit Google/Microsoft/GitHub
eingeschaltet), diese Datei und das Formular nachziehen.

**Stand agora.slxt.dev (30.11.2026):** Server-Aufnahme/Livestream/HLS (`AGORA_EGRESS=1`, `AGORA_HLS=1`) **an**;
KI-Zusammenfassung (`AGORA_KI_URL`) **aus**; Anmeldung mit Google/Microsoft/GitHub und Firmen-Login **aus**.

## 1. Übersicht (erste Seite des Formulars)

| Frage | Antwort |
|---|---|
| Erhebt oder teilt deine App Nutzerdaten der erforderlichen Typen? | **Ja** |
| Werden alle erhobenen Nutzerdaten bei der Übertragung verschlüsselt? | **Ja** – nur HTTPS (Cloudflare-Tunnel, `docker-compose.yml` Dienst `cloudflared`), Medien per WebRTC (DTLS-SRTP, LiveKit); Cookie mit `Secure` (`AGORA_COOKIE_SECURE`, `app/kern.py`) |
| Bietet ihr Nutzern eine Möglichkeit, das Löschen ihrer Daten anzufordern? | **Ja** – im Konto selbst löschen: `DELETE /api/konto` (`app/konto.py`, `konto_loeschen`/`konto_entfernen`: Räume, Aufnahmen, Sitzungen, Protokoll). Gäste haben kein Konto; ihre Meeting-Daten verschwinden mit dem Meeting-Ende (siehe unten) |
| URL zum Löschen des Kontos (Pflichtfeld „Delete account URL“) | `https://agora.slxt.dev/konto` (Reiter Profil → „Konto löschen“); Datenschutz: https://slxt.org/datenschutz |
| Unabhängige Sicherheitsprüfung (MASA) | Nein |

**Keine Weitergabe** im Sinne von Google: keine Werbung, kein Tracking, keine Analyse-SDKs, kein Verkauf. Dienste, die im
Auftrag laufen (Cloudflare als Tunnel/Proxy, SMTP-Versand der Mails), gelten nach Googles Definition nicht als
„Weitergabe“ (Dienstleister). Ausnahmen, die die Person selbst auslöst, siehe Abschnitt 4.

## 2. Datentypen: „Erhoben“ (alle: **nicht geteilt**, **verschlüsselt übertragen**, **löschbar**)

Zweck jeweils: **App-Funktionalität**; bei IP/Fehlern zusätzlich **Betrugsprävention, Sicherheit, Compliance** bzw.
**Analyse** (nur Fehler-/Qualitätsstatistik, siehe unten). Nie: Werbung, Personalisierung.

| Play-Kategorie → Typ | Erhoben? | Pflicht/optional | Was genau, wo im Code | Aufbewahrung |
|---|---|---|---|---|
| Personenbezogene Daten → **Name** | Ja | Pflicht (Anzeigename im Meeting; frei wählbar) | `benutzer.name`, `teilnahmen.name` (`app/db.py` Version 1) | Konto: bis zur Löschung; Teilnahme: bis Meeting-Ende (`raeume.meeting_beenden`, `DELETE FROM teilnahmen`) |
| Personenbezogene Daten → **E-Mail-Adresse** | Ja | Optional (nur mit Konto, Webinar-Anmeldung, Einladung) | `benutzer.email`; `webinar_anmeldungen`; Einladungen/Erinnerungen an Gäste (`erinnerung_gaeste`) | Konto: bis zur Löschung; Webinar: 30 Tage nach dem Webinar; Gäste-Erinnerung: nach dem Termin |
| Personenbezogene Daten → **Nutzer-IDs** | Ja | Optional (Konto) | interne Konto-ID, Sitzungs-Token nur als Hash (`sitzungen.token_hash`), bei Anmeldung mit Google/Microsoft/GitHub die ID beim Anbieter (`anmelde_konten`, `app/anmeldung.py`) | bis zur Löschung |
| Nachrichten → **Andere In-App-Nachrichten** | Ja | Optional | Chat (`nachrichten`), Fragen/Q&A (`fragen`), Mails, die die App verschickt | Chat: Ende des Meetings gelöscht, außer der Raum hat „Chat speichern“ (`app/raeume.py` `meeting_beenden`); dann bis der Besitzer löscht bzw. Konto gelöscht |
| Fotos und Videos → **Videos** | Ja | Optional | Kamera/Bildschirm laufen über den Medienserver (LiveKit) – **flüchtig verarbeitet**, nicht gespeichert. Gespeichert nur Aufnahmen, die ein Host aktiv hochlädt (`app/aufnahmen.py`) | Aufnahmen 90 Tage (`AUFBEWAHRUNG_S`) oder bis gelöscht |
| Audio → **Sprach- oder Tonaufnahmen** | Ja | Optional | Mikrofon über LiveKit – **flüchtig verarbeitet**; gespeichert nur als Teil einer Aufnahme (s. o.) | wie Aufnahmen |
| Audio → **Andere Audiodateien** | Nein | – | – | – |
| Dateien und Dokumente | Ja | Optional | im Meeting geteilte Dateien (`dateien`, `app/dateien.py`) | Ende des Meetings gelöscht; mit „Chat speichern“ 30 Tage |
| App-Aktivitäten → **Andere nutzergenerierte Inhalte** | Ja | Optional | Notizen (`notizen`), Whiteboard (`whiteboard_ops`), Umfragen/Stimmen, Live-Untertitel-Text, gespeichertes Transkript (`transkript`, nur wenn der Besitzer es einschaltet) | Transkript 90 Tage (`app/untertitel.py`); übrige mit dem Raum/Meeting |
| App-Aktivitäten → **App-Interaktionen** | Nein | – | Es gibt keine Nutzungsanalyse. Der Meeting-Verlauf speichert nur Zeiten und Zahlen ohne Namen (`meeting_verlauf`, 90 Tage) | – |
| App-Infos und Leistung → **Absturzprotokolle** | Ja | automatisch | JS-Fehler/Server-Ausnahmen, gruppiert, **ohne Namen, E-Mail, IP**, Query/Fragment entfernt (`app/fehlerbericht.py`) | 30 Tage nach dem letzten Auftreten |
| App-Infos und Leistung → **Diagnosedaten** | Ja | automatisch | Verbindungswerte (Paketverlust, Jitter, Bitrate) je Meeting als Schnitt, ohne IP und Namen (`app/qualitaet.py`); freiwillige Sterne-Bewertung (`feedback`) | Schnitt je Meeting; Einzelwerte je Person bis Meeting-Ende |
| Geräte- oder andere IDs | Ja (Push) | Optional | Web-Push-Abo: Endpunkt beim Push-Dienst + Schlüssel des Browsers (`push_abos`, `app/push.py`) – nur wenn im Profil eingeschaltet | bis abgemeldet / Konto gelöscht |
| Standort (ungefähr/genau) | **Nein** | – | Keine Standortabfrage. Nur bei mehreren Medienservern wählt der Server die Region über das Land aus der Cloudflare-Kopfzeile `CF-IPCountry` (`app/raeume.py`, `app/livekit_dienst.py`) – flüchtig, nicht gespeichert, nicht aktiv | – |
| Kontakte, Kalender, Finanzen, Gesundheit, Web-Verlauf, SMS, installierte Apps | **Nein** | – | Kein Zugriff auf Geräte-Kontakte/-Kalender (Kalender nur als Links/.ics-Datei, die die Person selbst öffnet) | – |

**IP-Adresse:** wird für Begrenzer und Sperren genutzt (`client_ip` in `app/kern.py`, IPv6 als /64) und in
`teilnahmen.ip`/`anfragen.ip` bis zum Ende des Meetings gehalten (Sperre „entfernen“). Google zählt die IP nicht als
eigenen Datentyp; wer vorsichtig ist, ordnet sie unter „Geräte- oder andere IDs“ mit Zweck „Betrugsprävention,
Sicherheit“ ein.

**Ende-zu-Ende-Verschlüsselung:** Bei Meetings mit E2EE sind Bild/Ton für den Server nicht lesbar (`app/e2ee.py`,
`docs/adr/0005-e2ee.md`). Weil sie optional ist, bleiben Videos/Audio oben trotzdem „erhoben (flüchtig)“.

**Flüchtig verarbeitet** (Häkchen „Daten werden nur vorübergehend verarbeitet“): für Videos und Audio **ja** angeben –
außer dem Teil, der als Aufnahme gespeichert wird. Da Aufnahmen gespeichert werden, im Formular für beide Typen
„nicht ausschließlich flüchtig“ wählen.

## 3. Konto und Löschen

- Konto ist **optional** (Gäste treten ohne Konto bei). Meetings starten/planen geht nur mit Konto.
- Löschen in der App: Konto → Profil → „Konto löschen“ (Passwort bzw. E-Mail-Adresse zur Bestätigung).
- Datenexport (JSON): `GET /api/konto/export` (`app/konto.py`).
- Unbestätigte Konten werden nach 48 h gelöscht, Protokoll nach 30 Tagen (`app/main.py`, `aufraeumen`).

## 4. Was die Person selbst an Dritte schickt (keine „Weitergabe“ durch die App, aber in der Datenschutzerklärung)

- **Live-Untertitel:** Spracherkennung des Browsers (Web Speech API). Chrome schickt den Ton dafür an Google – nur nach
  ausdrücklicher Zustimmung im Meeting (`web/src/raum/untertitel.js`).
- **Anmelden mit Google/Microsoft/GitHub** (nur wenn auf dem Server eingerichtet, `docs/ANMELDUNG.md`): Weiterleitung
  zum Anbieter, den die Person wählt.
- **KI-Zusammenfassung** (nur mit `AGORA_KI_URL`, sonst ohne KI): Der Besitzer schickt sein Transkript nach einem Hinweis an
  das eingerichtete Modell (`app/zusammenfassung.py`). Ist sie auf agora.slxt.dev eingeschaltet, im Formular unter
  „Andere nutzergenerierte Inhalte“ zusätzlich **„geteilt“** angeben (Zweck App-Funktionalität).
- **Livestream zu YouTube/Twitch** (nur mit `AGORA_EGRESS=1`): Der Host sendet aktiv an die Plattform seiner Wahl.

## 5. Inhaltsbewertung (IARC-Fragebogen)

- Kategorie: **„Kommunikation“** bzw. „Soziale Netzwerke, Foren, Kommunikation …“ (nicht „Spiel“).
- Gewalt, Sexualität, Drogen, Glücksspiel, Schimpfwörter im **App-Inhalt**: **Nein** (die App bringt keine eigenen Inhalte mit).
- **Können Nutzer miteinander interagieren / Inhalte austauschen?** **Ja** (Video, Audio, Chat, Dateien).
- Teilt die App den Standort mit anderen? **Nein**.
- Digitale Käufe: **Nein**. Werbung: **Nein**.
- Moderation, die im Fragebogen oder in der Beschreibung genannt werden kann: Melden und Blockieren (`app/melden.py`,
  Meldungen gehen an die Admins), Warteraum, Entfernen mit Sperre, Rechte für Chat/Bildschirm.
- Erwartetes Ergebnis: USK ab 12 / PEGI 12 bzw. „Nutzer interagieren“-Hinweis – je nach IARC-Auswertung.

## 6. Weitere Punkte unter „App-Inhalte“

| Formular | Antwort |
|---|---|
| Datenschutzerklärung | https://slxt.org/datenschutz (Abschnitt Agora: `#agora`) |
| Werbung | Enthält keine Werbung |
| App-Zugriff | „Alle oder einige Funktionen sind eingeschränkt“: Beitreten geht ohne Konto, Meetings starten nur mit Konto. Für die Prüfung ein Testkonto auf agora.slxt.dev anlegen und Zugangsdaten hier eintragen (nicht im Repo ablegen) |
| Zielgruppe | 18+ (bzw. 16+). Nicht für Kinder – sonst gilt das Familienprogramm mit strengeren Regeln |
| Nachrichten-App, Regierungs-App, Finanzfunktionen, Gesundheit | Nein |
| Kategorie im Store | „Business“ oder „Kommunikation“ (Web-Manifest: business, productivity, social) |
| Kontakt-E-Mail | eine Adresse von slxt.org (öffentlich sichtbar) |
