# Oberfläche

Stand 01.12.2026. Agora sieht aus und bewegt sich wie **slxt.dev** (`~/portfolioapplelike`) und **doc.slxt.dev**:
Nachthimmel, Glas, Pillen, Überschriften mit Verlauf, ruhige Animationen. Standard **dunkel**, Hell/Dunkel-Schalter
über `/modus.js` (gemeinsame slxt-Datei, nicht hier ändern). Alles selbst gehostet, CSP-tauglich (keine Inline-Skripte
oder -Stile, keine fremden Schriften).

## Dateien

| Datei | Inhalt |
|---|---|
| `web/src/app.css` | Tokens (Farben hell/dunkel, Radien, Bewegung), Himmel, Glas-Kopfzeile, Knöpfe, Formulare, Startseite, Konto, Aufklapp-Menüs, Bewegung |
| `web/src/himmel.js` | baut den Himmel in `.sky` (jede Seite hat `<div class="sky">`) |
| `web/src/bewegung.js` | Auftauchen beim Scrollen |
| `web/src/ausklapp.js` | Aufklapp-Menü (Menu Button): `ausklappMenue()`, `menuePunkt()`, `mehrKnopf()` |

### Logo und App-Icons (seit 02.12.2026 slxt-Icon-Familie)

Agora nutzt das Zeichen der **slxt-Icon-Familie** (Nachtquadrat mit Verlauf, Komet oben links, weiße Kamera mit
Sprechblasen-Spitze und violettem Punkt, Schatten, Farbpunkt unten rechts) – dasselbe wie die Dashboard-Kachel.
Quelle: `web/scripts/icon.svg` = Kopie von `~/startseite/web/icons/marken/slxt-agora.svg`.

- Favicon, apple-touch-icon und Manifest-Icons (auch maskierbar) liegen fertig in `web/public/icons/` im Repo.
  Neu rendern nach einer Logo-Änderung: `sh web/scripts/icons.sh` (Chromium aus `agora-playwright:1.64.1`, ohne Netz,
  `web/scripts/favicons.py` = Kopie von `~/bin/marken/favicons.py`). Der Build (`node scripts/icons.mjs`) prüft nur,
  dass alle Dateien da sind, die Größen stimmen und das maskierbare Icon in der Safe Zone liegt.
- Das Kopf-Logo (`.marke svg`) und das Warte-Symbol im Raum (`#ag-logo`) sind dasselbe Zeichen inline, mit
  eigenen IDs (`ag-m…`, `ag-l…`), damit sich Verläufe nicht mit anderen SVGs der Seite stören.
- Die **Apps** (Desktop `desktop/src/icon.png`, Android über `twa-manifest.json` → `/icons/icon-512.png` bzw.
  `icon-maskable-512.png`) bekommen das neue Zeichen erst mit dem nächsten App-Release.

## Tokens

- Farben: `--text`, `--sec` (Zweittext), `--accent`, `--on-accent`, `--card` (Glas), `--card-solid`, `--tile`,
  `--leiste` (Glas der Kopfzeile), `--menue` (deckend), `--grad` / `--grad-text` (Verlauf lila → blau).
  Hell: `:root[data-modus="hell"]`. Kontraste gerechnet: Text ≥ 13:1, Zweittext ≥ 5,4:1, Akzent ≥ 5,6:1.
- Form: `--r-card` 28 px, `--r-tile` 18 px, `--r-pill`, `--kopf-h` 60 px (Höhe der Kopfzeile, für klebende Reiter).
- **Bewegung: eine Kurve, drei Dauern** – `--ease: cubic-bezier(.16, 1, .3, 1)`, `--t1` 200 ms (Hover, Farben),
  `--t2` 400 ms (Ansichten, Menüs, Dialoge), `--t3` 700 ms (Auftauchen, Himmel). `--spring`/`--ease-out` zeigen auf
  dieselbe Kurve. Animiert werden nur `transform`/`opacity` (bzw. `translate`/`scale`).

## Himmel (`himmel.js`)

- **Verlauf** am `<html>` über die ganze Seitenhöhe (endet auch auf langen Seiten und in ganzseitigen
  Bildschirmfotos nicht nach einer Bildschirmhöhe).
- **Nebel**: drei weiche Lichtflecken (`.aurora i`), klein gemalt und 4× skaliert, schweben 22–30 s.
- **Sterne in zwei Lagen**: „fern“ = fester Canvas (Fenster × 1,5), wandert beim Scrollen langsam (Parallaxe);
  „nah“ = 640-px-Kachel als Hintergrundmuster (`.sterne-nah`, Blob-URL) über die ganze Seite, scrollt mit.
  Fester Zufall – nach Drehen/Größe ändern springt nichts.
- **Funkeln**: höchstens 34 Elemente, nur `opacity`/`transform`.
- **Sternschnuppen**: alle 5–14 s, Klick in den freien Himmel löst eine aus.
- Hell: keine Sterne (`--stars: 0`), Dämmerungsverlauf, heller Nebel, violette Schnuppen.
- **Im Meeting** (`ruhe(true)`): keine Schnuppen, kein Funkeln, Nebel angehalten, keine Parallaxe, nichts wird neu
  gezeichnet; das Meeting liegt mit 90–94 % deckender Fläche darüber.

## Bewegung

- **Erster Aufruf der Startseite**: Hero-Teile tauchen gestaffelt auf (CSS-Animation, kein Flackern, LCP unverändert).
- **Auftauchen beim Scrollen** (`.auftauchen`, `bewegung.js`): nur was beim Laden *unter* dem Bild liegt, wartet
  unsichtbar und taucht gestaffelt (70 ms) auf, sobald es ins Bild kommt. Sicherheitsnetz nach 1,5 s.
- **Ansichtswechsel**: Reiter (`[role=tabpanel]`), Lobby → Warteraum → Ende (`.ansicht-rein`), Formulare im
  Anmelde-Dialog gleiten herein (`ansicht-rein`, 400 ms).
- **Seitenwechsel** (Start ↔ Konto ↔ Admin …): View Transitions zwischen Dokumenten (`@view-transition`), die
  Kopfzeile bleibt stehen (`view-transition-name: kopf`), der Inhalt blendet weich über.
- **Hover**: Kacheln und Funktionskarten heben sich 3–4 px, Knöpfe mit Glanz (`.btn::before`), Drücken skaliert.
- **Hell/Dunkel**: Kreisblende vom Schalter aus (`common.js`), währenddessen pausiert alles (`.modus-wechsel`).
- **„Bewegung reduzieren“**: alle Animationen und Übergänge aus, Himmel steht, keine Schnuppen, kein Auftauchen.

## Menüs (`ausklapp.js`)

WAI-ARIA „Menu Button“ für Einträge, die schon im DOM stehen:

- Knopf: `aria-haspopup="menu"`, `aria-expanded`, `aria-controls`; Enter/Leertaste/↓ öffnet (Fokus auf den ersten
  Eintrag), ↑ öffnet mit Fokus auf den letzten.
- Menü: `role="menu"` als Popover (`popover="manual"`, oberste Ebene – kein Abschneiden durch Glaskarten), Einträge
  `role="menuitem"` / `menuitemradio`. ↑/↓/Pos1/Ende, Buchstabe springt, **Esc schließt und gibt den Fokus an den
  Knopf zurück**, Tab schließt, Klick daneben schließt. Ein Eintrag schließt zuerst das Menü (Fokus → Knopf) und
  führt dann seine Aktion aus – ein Dialog gibt den Fokus danach an den „⋯“-Knopf zurück.
- Verwendet für **„⋯“ je Meeting / Vorlage / persönlichem Raum** im Konto und die **Sprachwahl** („Deutsch ▾“).
- Im Meeting gibt es weiterhin `raum/menue.js` (Popover an einem Anker, Einträge werden erst beim Öffnen gebaut).

## Bereiche

- **Kopfzeile**: Glas, klebt oben, volle Breite. Rechts: (Start) „Anmelden“ bzw. „Mein Konto“ mit Avatar,
  Sprachwahl mit der **aktuellen** Sprache („Deutsch ▾“, am Handy „DE ▾“), Hell/Dunkel.
- **Startseite**: zentrierter Hero „Treffen ohne Umwege.“ mit Verlauf, EIN großes Feld „Code oder Link“ +
  „Beitreten“. Angemeldet zusätzlich groß „Neues Meeting“, darunter Persönlicher Raum / Planen / Aufnahmen als
  kleine Kacheln. Darunter drei Funktions-Glaskacheln. **Anmelden/Registrieren** (inkl. Passwort vergessen,
  Bestätigung erneut, Zwei-Faktor, Konto verknüpfen, Google/Microsoft/GitHub/Firma) stehen im Dialog
  `#anmelde-dialog`; er öffnet sich auch selbst, wenn eine Meldung zur Anmeldung kommt (`?bestaetigt=0`,
  `?abgelaufen=1`, `?anmeldung=fehler`, `#zf=…`, `#verknuepfen=…`, `?aktion=neu` ohne Konto).
- **Konto**: Reiter als Pillen (kleben unter der Kopfzeile). Je Meeting sichtbar nur **Starten** + **Link
  kopieren**, alles andere im „⋯“-Menü. Persönlicher Raum als Link-Karte mit „Kopieren“, „Starten“, „Einladen“, Rest
  im „⋯“. Leerzustände nennen die nächste Aktion (Planen, Neues Meeting).
- **Lobby, Meeting, Sprachwahl**: eigene Abschnitte folgen mit den jeweiligen Änderungen (Lobby „Geräte & Ton“,
  Meeting-Kopfleiste/Steuerleiste, Sprachwahl).

## Prüfen

`sh tests/e2e/barriere.sh` (axe, hell/dunkel, 1440/390 px, DE/EN – auch Anmelde-Dialog und offenes „⋯“-Menü),
`sh tests/e2e/lauf.sh`, `sh tests/e2e/leistung.sh seiten`. Siehe [BARRIEREFREIHEIT.md](BARRIEREFREIHEIT.md),
[LEISTUNG.md](LEISTUNG.md).
