# Leistung

Stand 30.11.2026 · alle Messungen gegen eine **Wegwerf-Testinstanz** (App + LiveKit wie im Browser-E2E), nie gegen
agora.slxt.dev.

```sh
sh tests/e2e/leistung.sh seiten      # LCP/TBT/CLS für Start- und Beitrittsseite (Handy-Profil), ca. 2 min
sh tests/e2e/leistung.sh speicher    # JS-Heap, DOM-Knoten, Listener im Meeting mit 3 Gästen, MINUTEN=10, ca. 13 min
python3 scripts/db-leistung.py       # SQLite: Zeit + Abfrageplan häufiger Abfragen auf einer Wegwerf-DB
```

## Zusammenfassung

| Bereich | vorher | nachher |
|---|---|---|
| Beitrittsseite (Lobby): übertragen | 766 KB (JS 699 KB) | **199 KB** (JS 167 KB) |
| Startseite: übertragen | 182 KB (JS 137 KB) | **71 KB** (JS 42 KB) |
| Beitrittsseite: DCL / load (Handy-Profil) | 979 / 984 ms | **552 / 557 ms** |
| livekit-client über die Leitung | 547 KB | **118 KB** (Brotli) |
| MediaPipe-WASM (Video-Effekte) | 9,4 MB | **2,3 MB** (Brotli) |
| Warteraum-Abfrage (synthetisch) | 12,3 ms | **0,03 ms** |
| Audio-Elemente nach 3 Abgängen (3 Gäste da) | 6 (Leck) | **3** |
| DOM-Knoten nach 3 Abgängen/Neubeitritten | +396 | **±0** |

## Bundle

`npm run build` (Vite 8.3.8). Die Aufteilung war schon gut und blieb unverändert:

| Chunk | roh | gzip | Brotli | geladen auf |
|---|---|---|---|---|
| `livekit-client.esm` | 547 KB | 143 KB | 118 KB | nur `/r/…` (Lobby) |
| `hls.light` | 362 KB | 114 KB | 96 KB | nur `/h/…` (Zuschauer), dynamisch |
| `meeting` | 178 KB | 51 KB | 44 KB | dynamisch beim Beitritt |
| `effekte-verarbeitung` | 162 KB | 48 KB | 41 KB | dynamisch bei der ersten Effekt-Wahl |
| `konto` | 121 KB | 34 KB | 28 KB | `/konto` |
| `texte-de` / `texte-en` | 96 / 90 KB | 29 / 29 KB | 26 KB | dynamisch, nur die eigene Sprache |
| `common` + `helfer` | 31 KB | 13 KB | 11 KB | überall |
| `lobby` / `raum` / `index` | 23 / 13 / 6 KB | 8 / 5 / 2 KB | 8 / 5 / 2 KB | |
| **JS gesamt** (alle Seiten) | 1,78 MB | – | 0,45 MB | |

**livekit-client** wird nur auf der Raum-Seite geladen, nicht auf Start, Konto, Admin oder Status. Dort aber schon
in der Lobby: die Vorschau erzeugt ihre Kamera-/Mikrofonspuren mit `createLocalVideoTrack`/`createLocalAudioTrack`,
damit sie beim Beitritt ohne zweite Berechtigungsabfrage veröffentlicht werden (dazu `supportsAudioOutputSelection`,
`isE2EESupported`). Ein dynamischer Import erst beim Beitritt hieße, die Lobby auf rohes `getUserMedia` umzubauen und
die Spuren beim Beitritt umzuwandeln – kein risikoloser Schnitt, daher **bewusst nicht** geändert. Der Rest des
Meetings (`meeting.js` mit Chat, Whiteboard, Breakout …) kommt schon heute erst beim Beitritt.

## Ladezeit (Playwright, Chromium, Handy 390 × 844, CPU 4× gedrosselt, 9 Mbit/s, 60 ms)

Median aus 3 Läufen, ohne Service Worker (erster Besuch). LCP/CLS/Long Tasks per `PerformanceObserver`, TBT wie
Lighthouse (Long-Task-Anteile über 50 ms nach FCP).

| Seite | | LCP | TBT | CLS | FCP | DCL | übertragen |
|---|---|---|---|---|---|---|---|
| Startseite `/` | vorher | 404 ms | 0 ms | 0,052 | 404 ms | 366 ms | 182 KB |
| | nachher | **344 ms** | 0 ms | **0,000** | 344 ms | 338 ms | **71 KB** |
| Beitrittsseite `/r/<code>` | vorher | 400 ms | 88 ms | 0,047 | 400 ms | 979 ms | 766 KB |
| | nachher | **356 ms** | 83 ms | **0,000** | 356 ms | **552 ms** | **199 KB** |

Alle Werte liegen deutlich im grünen Bereich (LCP < 2,5 s, TBT < 200 ms, CLS < 0,1). Die kleine Layout-Verschiebung
(Sprachschalter und Wörterbuch kommen per Skript, die Fußzeile rückt nach) ist mit schnellerem Laden unter die
Messschwelle gefallen; bei 1,6 Mbit/s tritt sie weiter auf (~0,06) – unkritisch, nicht geändert.

## Caching und Kompression

| Pfad | vorher | nachher |
|---|---|---|
| `/assets/*` (Hash im Namen), `/vendor/*` (Version im Pfad) | `public, max-age=31536000, immutable` | gleich |
| `/assets/*` mit 404 (z. B. alter Hash während eines Deploys) | **immutable** (ein Jahr gecacht) | `no-store` |
| HTML-Seiten, `sw.js`, `modus.js`, Manifest, `embed.js` | `no-store` | `no-cache` (Nachfragen mit ETag/304) |
| API, Aufnahme-Freigabe `/a/…`, Kalender-Feed | `no-store` | gleich |
| Kompression | keine in der App (nur Cloudflare am Rand) | **vorkomprimiert** `.br`/`.gz` für `assets/` und `vendor/` |

Der Build legt neben jede Datei ≥ 1 KB eine `.br` (Brotli 11, über 2 MB Stufe 9) und eine `.gz`; die App liefert sie
je nach `Accept-Encoding` mit `Vary: Accept-Encoding` aus (`StatischVorkomprimiert` in `app/main.py`). Keine
Kompression zur Laufzeit, keine CPU je Anfrage; API-Antworten bleiben unkomprimiert (kein BREACH-Risiko für Antworten
mit Geheimnissen und Nutzereingaben). Cloudflare holt beim Ursprung meist gzip – auch das spart jetzt Tunnel-Bandbreite.
Das Image wird dadurch rund 7 MB größer (vor allem die MediaPipe-WASM-Fassungen).

## Datenbank (SQLite)

Alle SQL-Anweisungen der API-Tests (327 Tests) mitgeschnitten und mit `EXPLAIN QUERY PLAN` gegen das Schema geprüft.
Vollständige Scans auf wachsenden Tabellen bekamen in **Schema 36** einen Index; Messung mit
`scripts/db-leistung.py` (5 000 Konten, 20 000 Räume, 200 000 Anfragen, 50 000 Sperren, 100 000 Sitzungen,
50 000 Token, 500 000 Protokollzeilen):

| Abfrage | vorher | nachher | Index |
|---|---|---|---|
| Warteraum: wartende Anfragen (alle 2 s je wartendem Gast) | 12,27 ms, SCAN | 0,03 ms | `anfragen(raum_id, sitzung, status)` |
| Beitritt: Sperre prüfen | 2,14 ms, SCAN | 0,005 ms | `sperren(raum_id, sitzung)` |
| Mail-Link: Token eines Kontos | 2,37 ms, SCAN | 0,02 ms | `token(benutzer_id, art)` |
| Überall abmelden: Sitzungen eines Kontos | 5,55 ms, SCAN | 0,03 ms | `sitzungen(benutzer_id)` |
| Konto: Sicherheitsereignisse | 26,35 ms, SCAN + Sortierung | 0,06 ms | `protokoll(benutzer_id, zeit)` |
| Webinar: Panel-Links | 0,89 ms, SCAN | 0,005 ms | `webinar_panel(raum_id)` |
| Konto löschen (FK-Kaskaden) | 20,85 ms | 2,70 ms | (token, sitzungen) |

Bewusst ohne Index: Aufräum-Abfragen des Hintergrund-Threads (`… WHERE gueltig_bis < ?`, einmal pro Minute auf kleinen
Tabellen), Admin-Zählungen (`COUNT(*) … WHERE aktiv = 1`) und FK-Kaskaden selten gelöschter Kinder
(`anmelde_offen`, `zusammenfassungen`, `org_einladungen` …) – dort kostet jeder Index beim Schreiben mehr, als er spart.

## Speicher im Meeting

Host (Chromium 1280 × 800) mit 3 Gästen (Kamera-/Mikrofon-Attrappen), 10 min Betrieb: alle 30 s Chat-Nachricht,
Seitenleiste auf/zu, ein Gast schaltet die Kamera. Danach verlassen drei Gäste nacheinander das Meeting und kommen
wieder; zuletzt verlässt der Host. Werte nach erzwungener Speicherbereinigung (CDP `HeapProfiler.collectGarbage`),
Listener per `Memory.getDOMCounters`/`DOMDebugger.getEventListeners`.

| Zeitpunkt | JS-Heap vorher | JS-Heap nachher | DOM-Knoten vorher | nachher | `<audio>` vorher | nachher | Listener gesamt (document/window) |
|---|---|---|---|---|---|---|---|
| Anfang (3 Gäste da) | 5,1 MB | 5,2 MB | 2 110 | 2 110 | 3 | 3 | 207 (15/27) |
| nach 2 min | 5,5 MB | 5,5 MB | 2 162 | 2 162 | 3 | 3 | 199 (13/27) |
| nach 6 min | 5,6 MB | 5,3 MB | 2 242 | 2 242 | 3 | 3 | 207 (15/27) |
| nach 10 min | 5,4 MB | 5,5 MB | 2 322 | 2 322 | 3 | 3 | 199 (13/27) |
| nach 3× Gast verlassen/neu | 5,6 MB | 5,6 MB | **2 718** | **2 322** | **6** | **3** | 207 (15/27) |
| Host hat verlassen (Ende) | 5,6 MB | 5,6 MB | 2 786 | 2 126 | 0 | 0 | 164 (11/22) |

Der Heap bleibt über 10 min flach (5,1 → 5,5 MB, Schwankung im Rauschen). Die DOM-Knoten wachsen nur um die
Chat-Nachrichten (20 Nachrichten ≈ +210 Knoten, gewollt).

**Gefunden und behoben:** Beim Abgang einer Person blieb ihr `<audio>`-Element in `#audio-ablage` liegen –
livekit-client löst die Spur schon vor `TrackUnsubscribed` vom Element, `track.detach()` lieferte dann nichts. Je
Abgang blieben ein Audio-Element und rund 130 DOM-Knoten zurück. Jetzt entfernt `TrackUnsubscribed` das Element über
`data-sid`.

**Ereignis-Listener:** stabil (document 13–15, window 27; die Schwankung sind kurzlebige Menü-Listener). Beim
Raumwechsel (Breakout, Neubeitritt nach Knotenausfall) hängen die `RoomEvent`-Listener am alten `Room`, der nach
`disconnect()` nicht mehr referenziert wird; die Module (`anmerkungen`, `audio-modi`, `e2ee`, `fernsteuerung`)
melden sich einmal am `document` an und verbinden sich bei `agora:raumwechsel` neu, statt Listener nachzulegen.
livekit-client selbst meldet `devicechange` über eine schwache Referenz und `online`/`offline`/`visibilitychange`
beim Trennen ab. Ein Meeting lebt so lange wie die Seite („Erneut beitreten“ lädt neu), deshalb bleiben die
`document`-Listener des Meetings nach dem Ende bestehen – seit 30.11. lösen die Tastenkürzel dort aber nichts mehr aus.
