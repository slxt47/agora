"""SQLite-Datenbank für Agora. WAL-Modus, eine Verbindung pro Thread, Schema per Version."""
import fcntl
import os
import sqlite3
import threading
import time

DATEN = os.environ.get('AGORA_DATEN', '/daten')
DB = os.path.join(DATEN, 'agora.sqlite3')
_lokal = threading.local()

SCHEMA = [
    # Version 1
    """
    CREATE TABLE benutzer (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      passwort_hash TEXT NOT NULL,     -- argon2
      bestaetigt INTEGER NOT NULL DEFAULT 0,
      zeitzone TEXT NOT NULL DEFAULT 'Europe/Berlin',
      sprache TEXT NOT NULL DEFAULT 'de',
      farbe TEXT NOT NULL,             -- Avatar-Farbe #rrggbb
      erstellt INTEGER NOT NULL,
      letzte_anmeldung INTEGER
    );
    CREATE TABLE token (                -- Links aus Mails (Bestätigung, Passwort), nur als Hash gespeichert
      token_hash TEXT PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      art TEXT NOT NULL,               -- bestaetigen | passwort
      gueltig_bis INTEGER NOT NULL
    );
    CREATE TABLE sitzungen (
      token_hash TEXT PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      erstellt INTEGER NOT NULL,
      gueltig_bis INTEGER NOT NULL
    );
    CREATE TABLE raeume (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,       -- abc-defg-hij
      besitzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      art TEXT NOT NULL,               -- sofort | geplant | persoenlich
      titel TEXT NOT NULL,
      passcode_hash TEXT,              -- argon2 oder NULL
      warteraum INTEGER NOT NULL DEFAULT 0,
      chat_speichern INTEGER NOT NULL DEFAULT 0,
      start INTEGER,                   -- geplant: Unix-Zeit (UTC)
      dauer_min INTEGER,
      zeitzone TEXT,
      beschreibung TEXT,
      wiederholung TEXT NOT NULL DEFAULT 'keine',
      bis INTEGER,
      rechte TEXT NOT NULL,            -- JSON
      gesperrt INTEGER NOT NULL DEFAULT 0,
      aktiv INTEGER NOT NULL DEFAULT 0,
      sitzung INTEGER NOT NULL DEFAULT 0,   -- laufende Nummer des Meetings in diesem Raum
      gestartet INTEGER,
      leer_seit INTEGER,
      beendet INTEGER NOT NULL DEFAULT 0,   -- Sofort-Meeting endgültig beendet
      aufnahme_von TEXT,               -- Name, wenn gerade aufgezeichnet wird
      erstellt INTEGER NOT NULL,
      letzte_aktivitaet INTEGER NOT NULL
    );
    CREATE INDEX raeume_besitzer ON raeume(besitzer_id);
    CREATE TABLE teilnahmen (
      geheim_hash TEXT PRIMARY KEY,    -- Geheimnis für X-Teilnahme
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      rolle TEXT NOT NULL,             -- host | cohost | teilnehmer | gast
      benutzer_id INTEGER,
      ip TEXT NOT NULL,
      farbe TEXT NOT NULL,
      erstellt INTEGER NOT NULL
    );
    CREATE INDEX teilnahmen_raum ON teilnahmen(raum_id, sitzung);
    CREATE TABLE anfragen (            -- Warteraum
      id TEXT PRIMARY KEY,
      geheim_hash TEXT NOT NULL,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      name TEXT NOT NULL,
      benutzer_id INTEGER,
      ip TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'wartet',   -- wartet | zugelassen | abgelehnt | beendet
      erstellt INTEGER NOT NULL
    );
    CREATE TABLE sperren (             -- entfernte Teilnehmer, je Meeting
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      art TEXT NOT NULL,               -- identity | benutzer | ip
      wert TEXT NOT NULL
    );
    CREATE TABLE nachrichten (
      id INTEGER PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      von TEXT NOT NULL, von_name TEXT NOT NULL, von_benutzer INTEGER,
      an TEXT, an_name TEXT, an_benutzer INTEGER,
      text TEXT NOT NULL,
      zeit INTEGER NOT NULL
    );
    CREATE INDEX nachrichten_raum ON nachrichten(raum_id, sitzung);
    CREATE TABLE aufnahmen (
      id TEXT PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      titel TEXT NOT NULL,
      raum_code TEXT,
      groesse INTEGER NOT NULL,
      typ TEXT NOT NULL,
      dauer INTEGER,                   -- Sekunden (vom Browser gemeldet) oder NULL
      erstellt INTEGER NOT NULL,
      ablauf INTEGER NOT NULL,
      freigabe_token TEXT UNIQUE,
      freigabe_bis INTEGER,
      freigabe_passwort TEXT           -- argon2 oder NULL
    );
    CREATE INDEX aufnahmen_benutzer ON aufnahmen(benutzer_id);
    CREATE TABLE protokoll (            -- Host-Aktionen und Anmeldungen ohne Inhalte, 30 Tage
      zeit INTEGER NOT NULL, benutzer_id INTEGER, raum_code TEXT, ereignis TEXT NOT NULL
    );
    """,
    # Version 2: Umfragen (je Meeting; mit dem Meeting gelöscht, außer der Raum hat chat_speichern)
    """
    CREATE TABLE umfragen (
      id INTEGER PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      frage TEXT NOT NULL,
      optionen TEXT NOT NULL,          -- JSON-Liste der Antworttexte (2–10)
      mehrfach INTEGER NOT NULL DEFAULT 0,
      anonym INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'entwurf',   -- entwurf | laeuft | beendet
      geteilt INTEGER NOT NULL DEFAULT 0,       -- Ergebnis für alle sichtbar
      von TEXT NOT NULL, von_name TEXT NOT NULL,
      erstellt INTEGER NOT NULL, gestartet INTEGER, beendet INTEGER
    );
    CREATE INDEX umfragen_raum ON umfragen(raum_id, sitzung);
    CREATE TABLE stimmen (             -- genau eine Stimme je Teilnahme (identity)
      umfrage_id INTEGER NOT NULL REFERENCES umfragen(id) ON DELETE CASCADE,
      identity TEXT NOT NULL,
      name TEXT NOT NULL,
      auswahl TEXT NOT NULL,           -- JSON-Liste der gewählten Indizes
      zeit INTEGER NOT NULL,
      PRIMARY KEY (umfrage_id, identity)
    );
    """,
    # Version 3: Breakout-Räume (je Meeting eine Runde; wird beim Meeting-Ende gelöscht)
    """
    CREATE TABLE breakout (
      raum_id INTEGER PRIMARY KEY REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      anzahl INTEGER NOT NULL,         -- 2–50 Räume, LiveKit-Name <code>__b<nr>
      status TEXT NOT NULL DEFAULT 'entwurf',   -- entwurf | offen | schliesst | geschlossen
      runde INTEGER NOT NULL DEFAULT 0,         -- zählt jedes Öffnen hoch
      dauer_min INTEGER,               -- Timer (NULL = ohne)
      rueckkehr INTEGER NOT NULL DEFAULT 1,     -- Teilnehmende dürfen selbst in den Hauptraum zurück
      geoeffnet INTEGER, endet INTEGER, schliesst_um INTEGER
    );
    CREATE TABLE breakout_teilnehmer (
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      identity TEXT NOT NULL,
      nr INTEGER NOT NULL DEFAULT 0,   -- zugeteilter Breakout-Raum (0 = keiner)
      ort INTEGER NOT NULL DEFAULT 0,  -- wo die Person gerade ist (0 = Hauptraum)
      PRIMARY KEY (raum_id, identity)
    );
    """,
    # ==== Version 4 (Kalender-Abo) – eigener Block, beim Zusammenführen ggf. umnummerieren ====
    # Geheimer iCal-Feed je Konto (nur nach Einschalten). Das Token wird aus AGORA_GEHEIM + salz abgeleitet
    # (HMAC) und nur als Hash gespeichert; neues salz = neues Token (alter Link ungültig).
    """
    CREATE TABLE kalender_abo (
      benutzer_id INTEGER PRIMARY KEY REFERENCES benutzer(id) ON DELETE CASCADE,
      salz TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      erstellt INTEGER NOT NULL,
      abgerufen INTEGER                -- letzter Abruf (Anzeige im Profil), keine IP
    );
    """,
    # ==== Version 5 (Meeting-Vorlagen) – eigener Block, beim Zusammenführen ggf. umnummerieren ====
    """
    CREATE TABLE vorlagen (
      id INTEGER PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      einstellungen TEXT NOT NULL,     -- JSON: titel, dauer_min, passcode (an/aus), warteraum, chat_speichern, beschreibung, rechte, stumm_beitritt
      erstellt INTEGER NOT NULL,
      geaendert INTEGER NOT NULL
    );
    CREATE INDEX vorlagen_benutzer ON vorlagen(benutzer_id);
    ALTER TABLE raeume ADD COLUMN rechte_standard TEXT;                        -- JSON; beim Meeting-Ende rechte := rechte_standard
    ALTER TABLE raeume ADD COLUMN stumm_beitritt INTEGER NOT NULL DEFAULT 0;   -- alle außer Host treten stumm bei
    """,
    # ==== Version 6 (Erinnerungen) – eigener Block, beim Zusammenführen ggf. umnummerieren ====
    """
    CREATE TABLE erinnerung_konto (    -- opt-in im Profil: Erinnerung vor eigenen geplanten Meetings
      benutzer_id INTEGER PRIMARY KEY REFERENCES benutzer(id) ON DELETE CASCADE,
      minuten INTEGER NOT NULL         -- 10 | 15 | 30 | 60
    );
    CREATE TABLE erinnerung_gaeste (   -- nur wenn der Host „Erinnerung schicken“ ankreuzt; nach dem Termin gelöscht
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      email TEXT NOT NULL COLLATE NOCASE,
      minuten INTEGER NOT NULL,
      termin INTEGER,                  -- Vorkommen, zu dem eingeladen wurde (bei Wiederholung maßgeblich)
      erstellt INTEGER NOT NULL,
      PRIMARY KEY (raum_id, email)
    );
    CREATE TABLE erinnerungen_gesendet (   -- Hash(Raum, Termin, Empfänger) → höchstens eine Mail je Termin; 2 Tage
      schluessel TEXT PRIMARY KEY,
      zeit INTEGER NOT NULL
    );
    """,
    # ==== Version 7 (Meeting-Verlauf) – eigener Block, beim Zusammenführen ggf. umnummerieren ====
    """
    CREATE TABLE meeting_verlauf (     -- je Meeting (Raum + Sitzung): Zeiten und Zahlen, keine Namen; 90 Tage
      id INTEGER PRIMARY KEY,
      raum_id INTEGER REFERENCES raeume(id) ON DELETE SET NULL,
      sitzung INTEGER NOT NULL,
      besitzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      titel TEXT NOT NULL,
      start INTEGER NOT NULL,
      ende INTEGER,
      spitze INTEGER NOT NULL DEFAULT 0,       -- höchste Zahl gleichzeitig Verbundener (minütlich gemessen)
      teilnahmen INTEGER NOT NULL DEFAULT 0,   -- ausgegebene Zugänge (Beitritte)
      chat INTEGER NOT NULL DEFAULT 0,         -- Chat/Umfragen dieser Sitzung gespeichert
      UNIQUE (raum_id, sitzung)
    );
    CREATE INDEX meeting_verlauf_besitzer ON meeting_verlauf(besitzer_id, start);
    """,
    # ==== Version 8 (Dauer-Chat im persönlichen Raum) – eigener Block, beim Zusammenführen ggf. umnummerieren ====
    """
    ALTER TABLE raeume ADD COLUMN dauer_chat INTEGER NOT NULL DEFAULT 0;      -- nur persönlicher Raum, Besitzer schaltet
    ALTER TABLE nachrichten ADD COLUMN dauer INTEGER NOT NULL DEFAULT 0;      -- 1 = gehört zum Dauer-Chat (bleibt nach dem Meeting)
    """,
    # ======== Block „Zwei-Faktor-Anmeldung (TOTP)“ (beim Zusammenführen ggf. neu nummerieren) ========
    # Version 9: TOTP-Geheimnis (verschlüsselt mit einem aus AGORA_GEHEIM abgeleiteten Schlüssel), letzter benutzter
    # Zeitschritt (Schutz gegen Wiederverwendung), Wiederherstellungscodes (nur Hash), zweiter Anmeldeschritt
    """
    ALTER TABLE benutzer ADD COLUMN totp_geheim TEXT;            -- verschlüsselt (zwei_faktor.verschluesseln) oder NULL
    ALTER TABLE benutzer ADD COLUMN totp_an INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE benutzer ADD COLUMN totp_schritt INTEGER NOT NULL DEFAULT 0;   -- zuletzt angenommener 30-s-Schritt
    CREATE TABLE wiederherstellung (    -- Wiederherstellungscodes, je einmal nutzbar, nur als HMAC gespeichert
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      PRIMARY KEY (benutzer_id, code_hash)
    );
    CREATE TABLE anmeldeschritte (      -- Passwort war richtig, Code fehlt noch (5 min, höchstens 5 Versuche)
      token_hash TEXT PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      gueltig_bis INTEGER NOT NULL,
      versuche INTEGER NOT NULL DEFAULT 0
    );
    """,
    # ======== Ende Block „Zwei-Faktor-Anmeldung“ ========
    # ======== Block „Melden und Blockieren“ (beim Zusammenführen ggf. neu nummerieren) ========
    # Version 10: Meldungen aus Meetings (an die Admins, 365 Tage nach Erledigung gelöscht) und blockierte Konten
    """
    CREATE TABLE meldungen (
      id INTEGER PRIMARY KEY,
      zeit INTEGER NOT NULL,
      raum_code TEXT NOT NULL, raum_titel TEXT NOT NULL DEFAULT '', sitzung INTEGER NOT NULL,
      von_name TEXT NOT NULL, von_identity TEXT NOT NULL, von_benutzer INTEGER,      -- ohne Fremdschlüssel: Meldung bleibt,
      ziel_name TEXT NOT NULL, ziel_identity TEXT NOT NULL, ziel_benutzer INTEGER,   -- auch wenn ein Konto gelöscht wird
      grund TEXT NOT NULL,             -- belaestigung | hass | unangemessen | stoerung | spam | sonstiges
      text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'offen',     -- offen | erledigt
      notiz TEXT, bearbeitet_von INTEGER, bearbeitet INTEGER
    );
    CREATE INDEX meldungen_status ON meldungen(status, zeit);
    CREATE TABLE blockiert (
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,    -- wer blockiert
      blockiert_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,   -- wen
      name TEXT NOT NULL,              -- Anzeigename beim Blockieren
      zeit INTEGER NOT NULL,
      PRIMARY KEY (benutzer_id, blockiert_id)
    );
    """,
    # ======== Ende Block „Melden und Blockieren“ ========
    # ======== Block „Admin-Bereich“ (beim Zusammenführen ggf. neu nummerieren) ========
    # Version 11: Konten sperren (gesperrt = keine Anmeldung, Sitzungen werden beim Sperren gelöscht)
    """
    ALTER TABLE benutzer ADD COLUMN gesperrt INTEGER NOT NULL DEFAULT 0;
    """,
    # ======== Ende Block „Admin-Bereich“ ========
    # ==== Block Verbindungsqualität (app/qualitaet.py) – eigene Version, bei Bedarf neu nummerieren ====
    # Version 12: Verbindungsqualität je Meeting (aggregiert, ohne IPs) + letzte Werte je Teilnahme für den Host
    """
    CREATE TABLE qualitaet (           -- Summen über alle Zusammenfassungen eines Meetings (raum_id + sitzung)
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      proben INTEGER NOT NULL DEFAULT 0,        -- Zahl der Zusammenfassungen
      teilnehmer INTEGER NOT NULL DEFAULT 0,    -- verschiedene Teilnahmen, die gemeldet haben
      rtt_summe REAL NOT NULL DEFAULT 0, verlust_summe REAL NOT NULL DEFAULT 0, jitter_summe REAL NOT NULL DEFAULT 0,
      ein_summe REAL NOT NULL DEFAULT 0, aus_summe REAL NOT NULL DEFAULT 0,      -- kbit/s
      rtt_max REAL NOT NULL DEFAULT 0, verlust_max REAL NOT NULL DEFAULT 0,
      schlecht INTEGER NOT NULL DEFAULT 0, mittel INTEGER NOT NULL DEFAULT 0,   -- Proben mit dieser Bewertung
      udp INTEGER NOT NULL DEFAULT 0, tcp INTEGER NOT NULL DEFAULT 0, relay INTEGER NOT NULL DEFAULT 0,
      beginn INTEGER NOT NULL, aktualisiert INTEGER NOT NULL,
      PRIMARY KEY (raum_id, sitzung)
    );
    CREATE TABLE qualitaet_person (    -- letzte Werte je Teilnahme (Host-Ansicht); wird beim Meeting-Ende gelöscht
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL,
      zeit INTEGER NOT NULL,
      werte TEXT NOT NULL,             -- JSON {rtt, verlust, jitter, ein, aus, kandidat, aufloesung, fps, bewertung}
      PRIMARY KEY (raum_id, identity)
    );
    """,
    # Version 13: Rückmeldung nach dem Meeting (Sterne, Probleme, Text) – je Teilnahme einmal, mit eigenem Statistik-Schnitt
    """
    CREATE TABLE feedback (
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL,          -- nur, damit jede Teilnahme einmal bewertet (wird nie angezeigt)
      sterne INTEGER NOT NULL,         -- 1–5
      probleme TEXT NOT NULL,          -- JSON-Liste (ton, echo, video, verbindung, bildschirm, bedienung)
      text TEXT NOT NULL DEFAULT '',
      statistik TEXT,                  -- JSON: Schnitt der eigenen Verbindungswerte oder NULL
      zeit INTEGER NOT NULL,
      PRIMARY KEY (raum_id, sitzung, identity)
    );
    """,
    # ==== Ende Block Verbindungsqualität ====
    # ======== Block „Zusammenarbeit“ (Whiteboard, Notizen, Q&A, Dateien) – beim Zusammenführen ggf. neu nummerieren ========
    # Version 14: Gemeinsames Whiteboard – Operations-Log je Meeting (raum_id + sitzung), Sperre/Zähler je Raum.
    # Mit dem Meeting gelöscht, außer der Raum hat chat_speichern (dann sieht der Besitzer das Bild im Meeting-Verlauf).
    """
    CREATE TABLE whiteboard (          -- je Raum: laufende Nummer der Operationen und Sperre (nur Moderation zeichnet)
      raum_id INTEGER PRIMARY KEY REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      seq INTEGER NOT NULL DEFAULT 0,
      gesperrt INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE whiteboard_ops (      -- {art: neu|aendern|loeschen, ...} als JSON, in Reihenfolge von id
      id INTEGER PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      identity TEXT NOT NULL,
      op TEXT NOT NULL,
      zeit INTEGER NOT NULL
    );
    CREATE INDEX whiteboard_ops_raum ON whiteboard_ops(raum_id, sitzung, id);
    """,
    # Version 15: Gemeinsame Notizen – ein Text je Meeting, Version für die optimistische Sperre (letzter Schreiber gewinnt,
    # Konflikt → 409). Mit dem Meeting gelöscht, außer chat_speichern.
    """
    CREATE TABLE notizen (
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      text TEXT NOT NULL,
      version INTEGER NOT NULL,
      geaendert INTEGER NOT NULL,
      von_name TEXT NOT NULL,          -- wer zuletzt gespeichert hat (Anzeige „zuletzt geändert von“)
      PRIMARY KEY (raum_id, sitzung)
    );
    """,
    # Version 16: Q&A – Fragen je Meeting (anonym nur gegenüber anderen Teilnehmenden; identity/Name/Konto speichert der
    # Server immer) und Stimmen (eine je Teilnahme). Mit dem Meeting gelöscht, außer chat_speichern.
    """
    CREATE TABLE fragen (
      id INTEGER PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL, name TEXT NOT NULL, benutzer_id INTEGER,
      anonym INTEGER NOT NULL DEFAULT 0,
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'offen',      -- offen | beantwortet | verworfen
      hervorgehoben INTEGER NOT NULL DEFAULT 0,
      antwort TEXT, antwort_von TEXT,
      erstellt INTEGER NOT NULL, beantwortet INTEGER
    );
    CREATE INDEX fragen_raum ON fragen(raum_id, sitzung);
    CREATE TABLE fragen_stimmen (
      frage_id INTEGER NOT NULL REFERENCES fragen(id) ON DELETE CASCADE,
      identity TEXT NOT NULL,
      PRIMARY KEY (frage_id, identity)
    );
    """,
    # Version 17: Dateien im Meeting (Inhalt unter DATEN/dateien/<id>). ablauf NULL = läuft noch; beim Ende gelöscht oder
    # (chat_speichern) ablauf = Ende + 30 Tage.
    """
    CREATE TABLE dateien (
      id TEXT PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL, von_name TEXT NOT NULL,
      name TEXT NOT NULL,              -- gesäuberter Dateiname
      endung TEXT NOT NULL,
      typ TEXT NOT NULL,               -- aus der Endung abgeleitet
      groesse INTEGER NOT NULL,
      geprueft INTEGER NOT NULL DEFAULT 0,      -- 1 = clamd hat geprüft
      erstellt INTEGER NOT NULL,
      ablauf INTEGER
    );
    CREATE INDEX dateien_raum ON dateien(raum_id, sitzung);
    """,
    # ======== Block „Webinar + Registrierung“ (app/webinar.py) – Version 18 ========
    # (Die Version ergibt sich aus der Position in dieser Liste.)
    """
    ALTER TABLE raeume ADD COLUMN webinar INTEGER NOT NULL DEFAULT 0;    -- 1 = Webinar: nur Panel sendet, Zuschauer sehen zu
    ALTER TABLE raeume ADD COLUMN webinar_einst TEXT;                     -- JSON: chat, fragen_an, registrierung, kapazitaet, fragen
    CREATE TABLE webinar_panel (       -- Einladungslinks für Panelisten (Token = HMAC aus AGORA_GEHEIM + salz, nur Hash gespeichert)
      id INTEGER PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      name TEXT NOT NULL,              -- Bezeichnung für den Besitzer (z. B. „Referentin“)
      salz TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      erstellt INTEGER NOT NULL
    );
    CREATE TABLE webinar_anmeldungen ( -- Registrierungen; gelöscht 30 Tage nach dem Webinar (loeschen_ab)
      id INTEGER PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE,
      antworten TEXT NOT NULL DEFAULT '[]',   -- JSON-Liste der Antworten auf die Zusatzfragen
      token_hash TEXT NOT NULL UNIQUE,         -- persönlicher Beitrittslink (nur Hash)
      erstellt INTEGER NOT NULL,
      beigetreten INTEGER,                     -- erster Beitritt mit dem Link
      loeschen_ab INTEGER NOT NULL,
      UNIQUE (raum_id, email)
    );
    CREATE INDEX webinar_anmeldungen_ablauf ON webinar_anmeldungen(loeschen_ab);
    """,
    # ======== Ende Block „Webinar + Registrierung“ ========
    # ======== Block „Server-Aufnahme + Livestream (Egress)“ (app/egress.py) – Version 19 ========
    """
    CREATE TABLE egress_laeufe (       -- laufende und abgeschlossene Egress-Aufträge (fertige: 7 Tage, dann gelöscht)
      egress_id TEXT PRIMARY KEY,
      raum_id INTEGER REFERENCES raeume(id) ON DELETE SET NULL,
      sitzung INTEGER NOT NULL,
      art TEXT NOT NULL,               -- aufnahme | stream
      benutzer_id INTEGER REFERENCES benutzer(id) ON DELETE CASCADE,   -- Besitzer (Bibliothek)
      von_name TEXT NOT NULL,
      titel TEXT NOT NULL DEFAULT '',
      raum_code TEXT NOT NULL,
      layout TEXT NOT NULL,
      datei TEXT,                      -- Dateiname im Ausgabeordner (nur aufnahme)
      ziel_verschluesselt TEXT,        -- nur stream, nur solange er läuft: RTMP-URL mit Schlüssel (zwei_faktor.verschluesseln)
      status TEXT NOT NULL DEFAULT 'startet',   -- startet | laeuft | endet | fertig | fehler
      fehler TEXT,
      aufnahme_id TEXT,                -- Eintrag in der Bibliothek nach dem Abschluss
      gestartet INTEGER NOT NULL,
      beendet INTEGER
    );
    CREATE INDEX egress_laeufe_raum ON egress_laeufe(raum_id, status);
    """,
    # ======== Ende Block „Server-Aufnahme + Livestream (Egress)“ ========
    # ======== Block „Live-Untertitel + Transkript“ (app/untertitel.py) – Version 20 ========
    """
    ALTER TABLE raeume ADD COLUMN transkript_speichern INTEGER NOT NULL DEFAULT 0;   -- Besitzer: Untertitel als Transkript speichern
    CREATE TABLE transkript (          -- fertige Untertitel-Abschnitte (nur mit transkript_speichern), 90 Tage
      id INTEGER PRIMARY KEY,
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      beginn_ms INTEGER NOT NULL, ende_ms INTEGER NOT NULL,   -- Unix-Zeit in ms (Server-Uhr, Beginn = Ende − gemeldete Dauer)
      zeit INTEGER NOT NULL
    );
    CREATE INDEX transkript_raum ON transkript(raum_id, sitzung);
    CREATE TABLE aufnahme_transkript ( -- Whisper-Job je Aufnahme; Ergebnis als Datei <aufnahme>.vtt daneben
      aufnahme_id TEXT PRIMARY KEY REFERENCES aufnahmen(id) ON DELETE CASCADE,
      status TEXT NOT NULL,            -- laeuft | fertig | fehler
      fehler TEXT,
      erstellt INTEGER NOT NULL,
      fertig INTEGER
    );
    """,
    # ======== Ende Block „Live-Untertitel + Transkript“ ========
    # ======== Block „E2EE“ (Ende-zu-Ende-Verschlüsselung, app/e2ee.py) – Version 21 ========
    # Version 21: E2EE je Raum: Schalter + Prüfwert (HKDF aus dem Geheimnis im Link-Fragment); der Schlüssel selbst nie
    """
    ALTER TABLE raeume ADD COLUMN e2ee INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE raeume ADD COLUMN e2ee_pruef TEXT;      -- 32 Hex-Zeichen oder NULL
    """,
    # ======== Ende Block „E2EE“ ========
    # ======== Block „Anmerkungen“ (app/anmerkungen.py) – Version 22 ========
    # Version 22: Recht „Anmerkungen auf geteilten Bildschirmen erlaubt“ je laufendem Meeting (beim Ende wieder 1)
    """
    ALTER TABLE raeume ADD COLUMN anmerkungen INTEGER NOT NULL DEFAULT 1;
    """,
    # ======== Ende Block „Anmerkungen“ ========
    # ======== Block „Öffentliche API“ (app/api_schluessel.py, app/api_v1.py) – Version 23 ========
    # Persönliche API-Schlüssel: nur der SHA-256 des Schlüssels wird gespeichert (der Schlüssel hat 256 Bit Zufall,
    # ein langsamer Hash bringt da nichts), dazu ein kurzer Anfang zum Wiedererkennen. Widerrufen = Zeile löschen.
    """
    CREATE TABLE api_schluessel (
      id INTEGER PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      anfang TEXT NOT NULL,            -- z. B. „agora_Ab12Cd“ (Anzeige, kein Geheimnis)
      schluessel_hash TEXT NOT NULL UNIQUE,
      rechte TEXT NOT NULL,            -- JSON-Liste: meetings:lesen, meetings:schreiben, aufnahmen:lesen, webhooks
      erstellt INTEGER NOT NULL,
      gueltig_bis INTEGER,             -- NULL = ohne Ablauf
      benutzt INTEGER                  -- letzte Nutzung (höchstens minütlich aktualisiert), keine IP
    );
    CREATE INDEX api_schluessel_benutzer ON api_schluessel(benutzer_id);
    """,
    # ======== Ende Block „Öffentliche API“ ========
    # ======== Block „Webhooks“ (app/webhooks.py) – Version 24 ========
    """
    CREATE TABLE webhooks (            -- höchstens 5 je Konto
      id INTEGER PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      url TEXT NOT NULL,               -- https://, öffentliche IP (bei jeder Zustellung neu geprüft)
      ereignisse TEXT NOT NULL,        -- JSON-Liste
      geheim TEXT NOT NULL,            -- Signier-Geheimnis, verschlüsselt (zwei_faktor.verschluesseln)
      aktiv INTEGER NOT NULL DEFAULT 1,
      fehler_folge INTEGER NOT NULL DEFAULT 0,  -- endgültig fehlgeschlagene Zustellungen in Folge
      deaktiviert_grund TEXT,
      erstellt INTEGER NOT NULL,
      letzter_erfolg INTEGER
    );
    CREATE INDEX webhooks_benutzer ON webhooks(benutzer_id);
    CREATE TABLE webhook_zustellungen (   -- Warteschlange (offene Versuche); höchstens 2 Tage
      id TEXT PRIMARY KEY,
      webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
      ereignis TEXT NOT NULL,
      nutzlast TEXT NOT NULL,
      versuch INTEGER NOT NULL DEFAULT 0,
      naechster INTEGER NOT NULL,
      erstellt INTEGER NOT NULL
    );
    CREATE INDEX webhook_zustellungen_faellig ON webhook_zustellungen(naechster);
    CREATE TABLE webhook_log (         -- je Versuch: Status, Dauer, Fehler (keine Antwort-Inhalte); letzte 50 je Webhook, 14 Tage
      id INTEGER PRIMARY KEY,
      webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
      zustellung TEXT NOT NULL,
      ereignis TEXT NOT NULL,
      zeit INTEGER NOT NULL,
      versuch INTEGER NOT NULL,
      status INTEGER,
      ok INTEGER NOT NULL,
      dauer_ms INTEGER NOT NULL,
      fehler TEXT
    );
    CREATE INDEX webhook_log_webhook ON webhook_log(webhook_id, id);
    CREATE TABLE webhook_anwesend (    -- für teilnehmer.gegangen: wer einen Zugang bekam; nur bis zum Ende des Meetings
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL,
      name TEXT NOT NULL,
      rolle TEXT NOT NULL,
      verbunden INTEGER NOT NULL DEFAULT 0,     -- 1 = schon einmal bei LiveKit gesehen
      zeit INTEGER NOT NULL,
      PRIMARY KEY (raum_id, identity)
    );
    """,
    # ======== Ende Block „Webhooks“ ========
    # ======== Block „Einbetten“ (app/einbetten.py) – Version 25 ========
    """
    ALTER TABLE raeume ADD COLUMN einbetten INTEGER NOT NULL DEFAULT 0;   -- /e/<code> erlaubt
    ALTER TABLE raeume ADD COLUMN einbetten_herkunft TEXT;                -- JSON-Liste geprüfter Origins (frame-ancestors)
    """,
    # ======== Ende Block „Einbetten“ ========
    # ======== Block „Teams / Organisationen“ (app/orgs.py) – Version 26 (beim Zusammenführen ggf. neu nummerieren) ========
    # Organisationen mit Rollen owner | admin | mitglied. Räume, Vorlagen, Aufnahmen und API-Schlüssel bekommen eine
    # optionale org_id: gesetzt = gehört der Organisation (benutzer_id/besitzer_id = wer es angelegt hat; geht beim
    # Austritt an einen owner über). Löschen der Organisation löscht ihre Räume/Vorlagen/Aufnahmen/Schlüssel (CASCADE).
    """
    CREATE TABLE orgs (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- Kurzname in Adressen (/api/orgs/<slug>)
      farbe TEXT NOT NULL,                         -- Logo-Farbe #rrggbb
      einstellungen TEXT NOT NULL DEFAULT '{}',    -- JSON: rechte (Standard-Rechte neuer Räume), warteraum_extern, domain
      kontingent INTEGER NOT NULL,                 -- Bytes für die Aufnahmen-Bibliothek
      erstellt INTEGER NOT NULL
    );
    CREATE TABLE org_mitglieder (
      org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      rolle TEXT NOT NULL,                         -- owner | admin | mitglied
      seit INTEGER NOT NULL,
      PRIMARY KEY (org_id, benutzer_id)
    );
    CREATE INDEX org_mitglieder_benutzer ON org_mitglieder(benutzer_id);
    CREATE TABLE org_einladungen (                 -- offene Einladungen (7 Tage), Link-Token nur als Hash
      id INTEGER PRIMARY KEY,
      org_id INTEGER NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
      email TEXT NOT NULL COLLATE NOCASE,
      rolle TEXT NOT NULL,                         -- admin | mitglied
      token_hash TEXT NOT NULL UNIQUE,
      von_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
      erstellt INTEGER NOT NULL,
      gueltig_bis INTEGER NOT NULL,
      UNIQUE (org_id, email)
    );
    CREATE INDEX org_einladungen_email ON org_einladungen(email);
    ALTER TABLE raeume ADD COLUMN org_id INTEGER REFERENCES orgs(id) ON DELETE CASCADE;
    ALTER TABLE vorlagen ADD COLUMN org_id INTEGER REFERENCES orgs(id) ON DELETE CASCADE;
    ALTER TABLE aufnahmen ADD COLUMN org_id INTEGER REFERENCES orgs(id) ON DELETE CASCADE;
    ALTER TABLE api_schluessel ADD COLUMN org_id INTEGER REFERENCES orgs(id) ON DELETE CASCADE;
    CREATE INDEX raeume_org ON raeume(org_id);
    CREATE INDEX vorlagen_org ON vorlagen(org_id);
    CREATE INDEX aufnahmen_org ON aufnahmen(org_id);
    """,
    # ======== Ende Block „Teams / Organisationen“ ========
    # ======== Block „Status-Seite“ (app/status.py) – Version 27 (beim Zusammenführen ggf. neu nummerieren) ========
    # Ergebnisse der minütlichen Prüfungen je Dienst, zusammengefasst in 5-Minuten-Fenstern (90 Tage), und Meldungen der
    # Admins zu Störungen/Wartungen (365 Tage nach dem Ende).
    """
    CREATE TABLE status_proben (
      dienst TEXT NOT NULL,              -- app | medien | mail
      fenster INTEGER NOT NULL,          -- Beginn des 5-Minuten-Fensters (Unix-Zeit, UTC)
      proben INTEGER NOT NULL DEFAULT 0,
      ok INTEGER NOT NULL DEFAULT 0,
      ms_summe REAL NOT NULL DEFAULT 0,  -- Antwortzeiten der erfolgreichen Proben
      ms_max REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (dienst, fenster)
    ) WITHOUT ROWID;
    CREATE TABLE status_meldungen (
      id INTEGER PRIMARY KEY,
      art TEXT NOT NULL,                 -- stoerung | wartung | hinweis
      titel TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      zustand TEXT NOT NULL,             -- stoerung: untersuchung|erkannt|beobachtung|behoben; wartung: geplant|laeuft|abgeschlossen; hinweis: aktiv|abgeschlossen
      dienste TEXT NOT NULL DEFAULT '[]',  -- JSON-Liste betroffener Dienste
      beginn INTEGER NOT NULL,
      ende INTEGER,
      erstellt INTEGER NOT NULL,
      geaendert INTEGER NOT NULL,
      von_id INTEGER REFERENCES benutzer(id) ON DELETE SET NULL
    );
    CREATE INDEX status_meldungen_beginn ON status_meldungen(beginn);
    """,
    # ======== Ende Block „Status-Seite“ ========
    # ======== Block „Push-Benachrichtigungen“ (app/push.py, app/webpush.py) – Version 28 ========
    # Je Gerät eine Subscription (Adresse beim Push-Dienst + Schlüssel des Browsers). Nur nach ausdrücklichem Einschalten,
    # weg beim Ausschalten, wenn der Dienst 404/410 meldet, nach 10 Fehlschlägen in Folge und mit dem Konto.
    """
    CREATE TABLE push_abos (
      id INTEGER PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      endpunkt TEXT NOT NULL UNIQUE,   -- https-Adresse beim Push-Dienst (Fähigkeits-URL)
      p256dh TEXT NOT NULL,            -- öffentlicher Schlüssel des Browsers (Base64url)
      auth TEXT NOT NULL,              -- Auth-Geheimnis des Browsers (Base64url)
      geraet TEXT NOT NULL DEFAULT '', -- Bezeichnung, z. B. „Chrome · Android“
      erstellt INTEGER NOT NULL,
      benutzt INTEGER,                 -- letzte erfolgreiche Zustellung
      fehler_folge INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX push_abos_benutzer ON push_abos(benutzer_id);
    CREATE TABLE push_einstellung (    -- welche Ereignisse (JSON-Liste); fehlt die Zeile, gelten alle
      benutzer_id INTEGER PRIMARY KEY REFERENCES benutzer(id) ON DELETE CASCADE,
      ereignisse TEXT NOT NULL
    );
    """,
    # ======== Ende Block „Push-Benachrichtigungen“ ========
    # ======== Block „Dolmetscher-Kanäle“ (app/dolmetsch.py) – Version 29 ========
    # Sprachliste am Raum (bleibt); Zuweisungen nur für das laufende Meeting (beim Ende gelöscht).
    """
    ALTER TABLE raeume ADD COLUMN dolmetsch_sprachen TEXT;   -- JSON-Liste von ISO-639-Codes, höchstens 8
    CREATE TABLE dolmetscher (
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL,
      name TEXT NOT NULL,
      sprache_a TEXT NOT NULL, sprache_b TEXT NOT NULL,   -- Sprachpaar
      sprache TEXT NOT NULL,           -- aktuelle Zielsprache (a oder b) = Kanal
      aktiv INTEGER NOT NULL DEFAULT 0, -- 1 = auf Sendung (je Paar höchstens eine Person)
      seit INTEGER NOT NULL,           -- ms, Reihenfolge
      PRIMARY KEY (raum_id, identity)
    );
    """,
    # ======== Ende Block „Dolmetscher-Kanäle“ ========
    # ======== Block „Zusammenfassung + Kapitel“ (app/zusammenfassung.py) – Version 30 ========
    # Eine Zusammenfassung je Quelle: Transkript eines Meetings (raum_id + sitzung) oder Whisper-Transkript einer Aufnahme.
    # Weg mit der Aufnahme (CASCADE), mit dem Raum (CASCADE) und – über aufraeumen() – mit dem Transkript (90 Tage).
    """
    CREATE TABLE zusammenfassungen (
      id INTEGER PRIMARY KEY,
      raum_id INTEGER REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER,
      aufnahme_id TEXT REFERENCES aufnahmen(id) ON DELETE CASCADE,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,   -- wer es ausgelöst hat
      art TEXT NOT NULL,               -- ki | stichwort
      status TEXT NOT NULL,            -- laeuft | fertig | fehler
      fehler TEXT,
      ergebnis TEXT,                   -- JSON {zusammenfassung, kapitel:[{start_ms, titel, sprecher?}], aufgaben:[{text, wer}], teile?}
      modell TEXT,
      erstellt INTEGER NOT NULL,
      fertig INTEGER,
      UNIQUE (raum_id, sitzung),
      UNIQUE (aufnahme_id)
    );
    """,
    # ======== Ende Block „Zusammenfassung + Kapitel“ ========
    # ======== Block „Fehler-Monitoring“ (app/fehlerbericht.py) – Version 31 ========
    # Gruppen gleicher Fehler (Browser + Server). Keine Namen, E-Mail-Adressen, IPs, User-Agents; Query/Fragment entfernt.
    # 30 Tage nach dem letzten Auftreten gelöscht (aufraeumen).
    """
    CREATE TABLE fehler_gruppen (
      id INTEGER PRIMARY KEY,
      fingerabdruck TEXT NOT NULL UNIQUE,  -- sha256(Quelle, Art, Nachricht, oberster Frame)
      quelle TEXT NOT NULL,            -- browser | server
      art TEXT NOT NULL,               -- fehler | promise | livekit | api | ausnahme
      nachricht TEXT NOT NULL,         -- gesäubert, höchstens 500 Zeichen
      ort TEXT NOT NULL DEFAULT '',    -- oberster Frame
      stapel TEXT NOT NULL DEFAULT '', -- letzter Stack (gesäubert, 20 Zeilen / 4000 Zeichen)
      seite TEXT NOT NULL DEFAULT '',  -- Pfad (Codes ersetzt) bzw. Route des Servers
      anzahl INTEGER NOT NULL,
      erstmals INTEGER NOT NULL,
      zuletzt INTEGER NOT NULL,
      version TEXT NOT NULL DEFAULT '',-- Version beim letzten Auftreten
      versionen TEXT NOT NULL DEFAULT '{}',   -- JSON {version: anzahl}
      browser TEXT NOT NULL DEFAULT '{}',     -- JSON {familie: anzahl}
      erledigt INTEGER,                -- Zeit, NULL = offen (neues Auftreten öffnet wieder)
      gemeldet INTEGER                 -- letzter Alarm (Mail/ntfy), höchstens 1 je Tag
    );
    CREATE INDEX fehler_gruppen_zuletzt ON fehler_gruppen(zuletzt);
    """,
    # ======== Ende Block „Fehler-Monitoring“ ========
    # ======== Block „Öffentliche Übertragung (HLS)“ (app/hls.py) – Version 32 ========
    # Eine Zeile je Übertragung; Dateien unter hls/<raum_code>/<kennung>/ bis loeschen_ab (Ende + 1 h), Zeile 7 Tage.
    """
    CREATE TABLE hls_laeufe (
      id INTEGER PRIMARY KEY,
      raum_id INTEGER REFERENCES raeume(id) ON DELETE SET NULL,
      sitzung INTEGER NOT NULL,
      raum_code TEXT NOT NULL,
      kennung TEXT NOT NULL UNIQUE,    -- zufällig (128 bit), Teil der Adresse /hls/<code>/<kennung>/
      egress TEXT NOT NULL,            -- JSON {stufe: egress_id}
      stufen TEXT NOT NULL,            -- JSON ["720p", "360p"]
      zugang TEXT NOT NULL,            -- oeffentlich | anmeldung
      layout TEXT NOT NULL,
      von_name TEXT NOT NULL,
      status TEXT NOT NULL,            -- startet | laeuft | beendet | fehler
      fehler TEXT,
      gestartet INTEGER NOT NULL,
      beendet INTEGER,
      loeschen_ab INTEGER,             -- Dateien ab dann löschen (Nachlauf 1 h)
      geloescht INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX hls_laeufe_raum ON hls_laeufe(raum_id, status);
    CREATE INDEX hls_laeufe_code ON hls_laeufe(raum_code);
    """,
    # ======== Ende Block „Öffentliche Übertragung (HLS)“ ========
    # ======== Block „Fernsteuerung“ (app/fernsteuerung.py) – Version 33 ========
    # Nur für das laufende Meeting (beim Ende gelöscht): wer Fernsteuerung anbietet (Desktop-App, teilt Bildschirm)
    # und wem sie gerade erteilt ist. Die Kennung stammt aus dem Dialog der Desktop-App.
    """
    CREATE TABLE fernsteuerung (
      raum_id INTEGER NOT NULL REFERENCES raeume(id) ON DELETE CASCADE,
      sitzung INTEGER NOT NULL,
      identity TEXT NOT NULL,          -- teilende Person
      seit INTEGER NOT NULL,
      an TEXT,                         -- steuernde Person (identity) oder NULL
      an_name TEXT,
      kennung TEXT,                    -- Kennung der Zustimmung in der Desktop-App
      erteilt INTEGER,
      PRIMARY KEY (raum_id, identity)
    );
    """,
    # ======== Ende Block „Fernsteuerung“ ========
    # ======== Block „Anmeldung mit Google/Microsoft/GitHub (OAuth/OIDC)“ (app/anmeldung.py) – Version 34 ========
    # Verknüpfte externe Anmeldungen (Schlüssel: Aussteller + sub), laufende Vorgänge (state nur als Hash, 10 min,
    # an ein Browser-Cookie gebunden) und Anmeldungen, die auf die Bestätigung mit dem Agora-Passwort warten (15 min).
    # org_id: nur beim Firmen-Login (Identity-Provider einer Organisation, app/firmen_login.py).
    """
    CREATE TABLE anmelde_konten (
      id INTEGER PRIMARY KEY,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      anbieter TEXT NOT NULL,          -- google | microsoft | github | firma
      org_id INTEGER REFERENCES orgs(id) ON DELETE CASCADE,
      aussteller TEXT NOT NULL,        -- iss des id_token (GitHub: https://github.com)
      sub TEXT NOT NULL,               -- Kennung beim Anbieter
      email TEXT NOT NULL,             -- Adresse beim Anbieter (nur Anzeige)
      erstellt INTEGER NOT NULL,
      zuletzt INTEGER,
      UNIQUE (aussteller, sub)
    );
    CREATE INDEX anmelde_konten_benutzer ON anmelde_konten(benutzer_id);
    CREATE TABLE anmelde_vorgaenge (
      state_hash TEXT PRIMARY KEY,
      bindung_hash TEXT NOT NULL,      -- Hash des Browser-Cookies
      anbieter TEXT NOT NULL,
      org_id INTEGER,
      verifier TEXT NOT NULL,          -- PKCE code_verifier
      nonce TEXT NOT NULL,
      weiter TEXT NOT NULL DEFAULT '',
      benutzer_id INTEGER,             -- nur beim Verknüpfen aus dem Profil
      gueltig_bis INTEGER NOT NULL
    );
    CREATE TABLE anmelde_offen (
      token_hash TEXT PRIMARY KEY,
      bindung_hash TEXT NOT NULL,
      benutzer_id INTEGER NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
      anbieter TEXT NOT NULL,
      org_id INTEGER,
      aussteller TEXT NOT NULL,
      sub TEXT NOT NULL,
      email TEXT NOT NULL,
      weiter TEXT NOT NULL DEFAULT '',
      versuche INTEGER NOT NULL DEFAULT 0,
      gueltig_bis INTEGER NOT NULL
    );
    """,
    # ======== Ende Block „Anmeldung (OAuth/OIDC)“ ========
    # ======== Block „Firmen-Login“ (app/firmen_login.py) – Version 35 ========
    # OIDC-Identity-Provider je Organisation. Das Client-Geheimnis liegt verschlüsselt (AES-256-GCM, Schlüssel aus
    # AGORA_GEHEIM, an org_id gebunden). Jede Domain gehört höchstens einer Organisation.
    """
    CREATE TABLE org_sso (
      org_id INTEGER PRIMARY KEY REFERENCES orgs(id) ON DELETE CASCADE,
      issuer TEXT NOT NULL,            -- Aussteller-URL (https), Discovery unter /.well-known/openid-configuration
      client_id TEXT NOT NULL,
      geheim TEXT NOT NULL,            -- g1.<base64(nonce + AES-GCM)>
      domain TEXT NOT NULL UNIQUE,     -- E-Mail-Domain (klein)
      auto_beitritt INTEGER NOT NULL DEFAULT 1,
      erzwingen INTEGER NOT NULL DEFAULT 0,
      aktiv INTEGER NOT NULL DEFAULT 1,
      geaendert INTEGER NOT NULL,
      von_id INTEGER
    );
    """,
    # ======== Ende Block „Firmen-Login“ ========
    # ======== Version 36: Indizes für häufige Abfragen (docs/LEISTUNG.md, EXPLAIN QUERY PLAN zeigte SCAN) ========
    # Warteraum-Abfrage (alle 2 s je wartendem Gast), Sperren beim Beitritt, Token/Sitzungen je Konto (auch die
    # FK-Kaskade beim Löschen eines Kontos), Sicherheitsereignisse im Konto, Webinar-Panel-Links und FK-Kaskade bei Räumen.
    """
    CREATE INDEX anfragen_raum ON anfragen(raum_id, sitzung, status);
    CREATE INDEX sperren_raum ON sperren(raum_id, sitzung);
    CREATE INDEX token_benutzer ON token(benutzer_id, art);
    CREATE INDEX sitzungen_benutzer ON sitzungen(benutzer_id);
    CREATE INDEX protokoll_benutzer ON protokoll(benutzer_id, zeit);
    CREATE INDEX webinar_panel_raum ON webinar_panel(raum_id);
    """,
]


def verbindung():
    c = getattr(_lokal, 'c', None)
    if c is None:
        c = sqlite3.connect(DB, timeout=10, isolation_level=None, check_same_thread=False)
        c.row_factory = sqlite3.Row
        c.execute('PRAGMA journal_mode=WAL')
        c.execute('PRAGMA foreign_keys=ON')
        c.execute('PRAGMA busy_timeout=5000')
        _lokal.c = c
    return c


def einrichten():
    for d in ('aufnahmen', 'tmp', 'sicherung'):
        os.makedirs(os.path.join(DATEN, d), exist_ok=True)
    # Mehrere Worker starten gleichzeitig: Schema nur einer nach dem anderen (sonst „table already exists“)
    with open(os.path.join(DATEN, 'schema.lock'), 'a') as sperre:
        fcntl.flock(sperre, fcntl.LOCK_EX)
        try:
            _schema()
        finally:
            fcntl.flock(sperre, fcntl.LOCK_UN)


def _schema():
    c = verbindung()
    c.execute('CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)')
    v = (c.execute('SELECT v FROM schema_version').fetchone() or [0])[0]
    if v == 0 and not c.execute('SELECT 1 FROM schema_version').fetchone():
        c.execute('INSERT INTO schema_version VALUES (0)')
    for nr, sql in enumerate(SCHEMA, start=1):
        if v < nr:
            c.executescript('BEGIN;' + sql + f'UPDATE schema_version SET v = {nr}; COMMIT;')


def protokollieren(ereignis, benutzer_id=None, raum_code=None):
    verbindung().execute('INSERT INTO protokoll VALUES (?, ?, ?, ?)', (int(time.time()), benutzer_id, raum_code, ereignis[:200]))


def sichern():
    """Konsistente Kopie der Datenbank (für das nächtliche Server-Backup, das den Ordner per tar sichert)."""
    ziel = os.path.join(DATEN, 'sicherung', 'agora.sqlite3')
    tmp = ziel + '.neu'
    b = sqlite3.connect(tmp)
    verbindung().backup(b)
    b.close()
    os.replace(tmp, ziel)
