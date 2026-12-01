# Barrierefreiheit

Stand 30.11.2026 · Ziel WCAG 2.1 AA · automatisch geprüft mit axe-core 4.14.1 in Playwright 1.64.1 (Chromium) gegen
eine Wegwerf-Testinstanz.

```sh
sh tests/e2e/barriere.sh                               # ca. 5 min, Teil von scripts/veroeffentlichen.sh
APP_PORT=8361 LK_PORT=7970 sh tests/e2e/barriere.sh    # eigene Ports, wenn andere Läufe parallel laufen
LAEUFE=mobil-en sh tests/e2e/barriere.sh               # nur einzelne Läufe: desktop-de, mobil-de, mobil-en, desktop-en
```

axe-core liegt als feste npm-Version in `tests/e2e/axe/` (Lockfile) und wird **nur im Test** per `evaluate` in die
Seite gegeben – die App lädt es nie, die CSP bleibt unverändert. Geprüft werden die Regeln mit den Tags `wcag2a`,
`wcag2aa`, `wcag21a`, `wcag21aa`.

**Ansichten** (je hell und dunkel, 1440 × 900 und 390 × 844 mit Touch, Deutsch und Englisch = 8 Fassungen):
Start (abgemeldet, Anmelde-Dialog, mit Anmelde-Fehlermeldung, Registrieren, angemeldet) · Konto (Meetings, offenes
„⋯“-Menü, Planen-Dialog, Profil,
Teams, Entwickler, Aufnahmen) · Lobby als Host und als Gast · Meeting mit zwei Personen (Galerie, Chat als Host und
Gast, Teilnehmende, Mehr-, Reaktions- und Verlassen-Menü offen, Einstellungen) · Ende-Ansicht · Admin (Übersicht,
Konten, Meetings, Protokoll, Status) · Status-Seite · unbekannter Raum. Menüs und Tastatur: siehe
[OBERFLAECHE.md](OBERFLAECHE.md) (Menu-Button-Muster, Esc gibt den Fokus zurück).

**Abbruch** (Exit 1) bei Verstößen der Stufe serious/critical, bei Ablauffehlern, bei waagrechtem Überlauf (Seite
breiter als das Fenster, Elemente ragen heraus) und bei „null“/„undefined“ als sichtbarem Text. Ergebnis:
`tests/e2e/bilder/barriere.json` und je Ansicht ein Bildschirmfoto `barriere-<lauf>-<ansicht>-<modus>.png`.

## Ergebnis

| | vorher | nachher |
|---|---|---|
| axe-Verstöße (alle serious) über 4 Läufe × 2 Modi | 232 | **0** |
| Regeln betroffen | `color-contrast`, `label-content-name-mismatch`, `listitem` (+ `scrollable-region-focusable` nach Ablauf auch auf dem Handy) | – |
| Überlauf auf 390 px | Konto-Reiter (Seite 425 px breit) | – |
| „null“ als Text | Konto, Teams, Admin | – |

Behoben: Avatar-Schrift weiß oder schwarz je nach Hintergrund (`avatarFaerben` in `helfer.js`), sichtbarer Text im
zugänglichen Namen (Sprachschalter, Mikro/Kamera), Chat-Verlauf bleibt Liste (`aria-live` statt `role=log`),
Startkachel-Untertitel und Auflegen-Hover mit genug Kontrast, rollbare Admin-Tabelle per Tastatur erreichbar.

## Kontraste der Tokens (gerechnet, WCAG 2.1)

Karte = `--card-solid` (die Glaskarten sind halbtransparent über dem Himmel, die Werte gelten für die deckende Fassung),
Himmel = `--sky2`. AA verlangt 4,5:1 für Text, 3:1 für großen Text und Bedienelemente.

| Paar | dunkel | hell |
|---|---|---|
| Text auf Karte (`--text` / `--card-solid`) | 16,0:1 | 16,1:1 |
| Nebentext auf Karte (`--sec` / `--card-solid`) | 8,4:1 | 7,0:1 |
| Text auf Himmel (`--text` / `--sky2`) | 16,9:1 | 13,6:1 |
| Nebentext auf Himmel (`--sec` / `--sky2`) | 8,9:1 | 6,0:1 |
| Akzent (Links) auf Karte (`--accent` / `--card-solid`) | 7,1:1 | 5,9:1 |
| Schrift auf Akzent-Knopf (`--on-accent` / `--accent`) | 7,8:1 | 6,1:1 |
| OK / Warnung / Fehler auf Karte | 9,9 / 10,2 / 6,4:1 | 5,2 / 5,2 / 5,7:1 |
| Meeting: Text auf Fläche (`--m-text` / `--m-flaeche`) | 16,4:1 | 16,8:1 |
| Meeting: Nebentext auf Fläche / Fläche 2 | 9,2 / 8,2:1 | 7,9 / 6,9:1 |
| Meeting: Akzent auf Fläche | 7,2:1 | 6,1:1 |
| Auflegen-Knopf Weiß auf `#d42a3a` / Hover `#bf2232` (vorher `#e23646`) | 5,0 / 6,0:1 (4,3:1) | gleich |
| Startkachel-Untertitel 90 % Weiß auf Akzent (vorher 75 %) | – | 5,3:1 (4,1:1) |

Avatar-Farben (Server vergibt `#a993ff #5b8def #2fb67c #f0a04b #e5677d #41b8c4 #c873d6 #8fb339`, das Profil bietet
zehn dunklere an): Weiß erreichte auf den Server-Farben nur 2,1–3,2:1. Jetzt nimmt `avatarFaerben` die lesbarere
Schrift (Weiß oder `--on-hell` = Schwarz); alle 18 Farben erreichen damit mindestens 4,8:1 (Test in
`web/test/helfer.test.js`).

## Von Hand geprüft

- **Tastatur im Meeting:** Reihenfolge Kopfzeile (Ansicht, Vollbild, Info, Kürzel) → Bühne (Kachel-Menüs) →
  Seitenleiste → Steuerleiste; nach dem Beitritt liegt der Fokus auf „Mikrofon“. Kürzel M/V/H/C/P/S greifen nicht in
  Eingabefeldern und offenen Dialogen – und seit 30.11. auch nicht mehr nach dem Ende des Meetings.
- **Dialoge** (`blatt()` in `common.js`) sind native `<dialog>` mit `showModal()`: Fokus-Falle und Esc kommen vom
  Browser, der Fokus kehrt zum auslösenden Knopf zurück. **Menüs** (`menue.js`, WAI-ARIA menu): Pfeiltasten,
  Pos1/Ende, Esc schließt und gibt den Fokus zurück, Tab schließt. Popover mit eigenem Inhalt (Reaktionen, Effekte)
  sind bewusst nicht modal (Klick daneben/Esc schließt).
- **Fokusring:** global `:focus-visible` 3 px Akzent; Menüeinträge zusätzlich mit innerem Rahmen (vorher nur
  Flächenfarbe). Per Skript fokussierte Überschriften (Ende-Ansicht) zeigen keinen Ring.
- **Icon-Knöpfe:** alle mit `aria-label` (statisch im HTML mit `data-t-aria`, dynamisch gesetzt in
  `steuerKnopf`, `kacheln.js`, `anmerkungen.js`, `umfragen.js`); axe findet keine Knöpfe ohne Namen.
- **Live-Regionen:** Hinweise (`toast`, `role=status`), Chat-Verlauf, Warteraum, Seitenzahl der Galerie, Untertitel,
  Effekt-Status, Datei-Upload, Notizen-Status.
- **Bewegung reduzieren:** `prefers-reduced-motion` schaltet alle Übergänge/Animationen ab (`app.css`), dazu
  Sternschnuppen, Pegel-Puls, Warte-Puls, Umfrage-Balken und den 1,2-s-Übergang beim Hell/Dunkel-Wechsel.

## Bewusst offen

- Mikro/Kamera/Hand sind Umschalter mit `aria-pressed` **und** wechselndem Namen („Mikrofon stummschalten“, gedrückt)
  – Screenreader lesen das doppelt. Ein fester Name mit `aria-pressed` wäre sauberer, ändert aber die Bedienung und die
  Browser-Matrix-Tests; hier nicht angefasst.
- Avatar-Farbwahl im Profil hat als Namen den Hex-Wert (`#6d4aff`); die bei der Registrierung vergebene Farbe gehört
  nicht zur Auswahl im Profil (keine Vorauswahl sichtbar).
- axe prüft keine Bewegtbilder (Video-Kacheln, Whiteboard-Canvas) und keine Bildschirmleser-Ausgabe; ein Durchgang
  mit VoiceOver/NVDA bleibt Handarbeit.
