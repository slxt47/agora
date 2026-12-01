# Barrierefreiheit (WCAG 2.1 AA) automatisch: axe-core in Playwright über alle wichtigen Ansichten, je hell UND dunkel,
# Desktop (1440 px) und Handy (390 px), Deutsch und Englisch (längere Texte → Überlauf). Lauf: tests/e2e/barriere.sh
# axe-core kommt als feste npm-Version aus tests/e2e/axe/ (nie aus einem CDN) und wird nur hier per evaluate() in die
# Seite gegeben – die App selbst liefert es nie aus, die CSP bleibt unverändert.
# Ergebnis: bilder/barriere.json (alle Verstöße) + bilder/barriere-<lauf>-<ansicht>-<modus>.png. Exit 1 bei
# serious/critical, Ablauffehlern, waagrechtem Überlauf oder „null“/„undefined“ als Text. NUR_BERICHT=1: nie abbrechen.
import json, os, re, sys, time
from playwright.sync_api import sync_playwright

B = os.environ.get('BASIS', 'http://127.0.0.1:8111')
OUT = os.environ.get('AUSGABE', '/tmp/')
AXE = open(os.environ.get('AXE_JS', '/axe/axe.min.js'), encoding='utf-8').read()
BILDER = os.environ.get('BILDER', '1') == '1'
NUR_BERICHT = os.environ.get('NUR_BERICHT') == '1'
TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
SCHWER = ('serious', 'critical')
MEDIEN = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required']
LAEUFE = [   # (Name, Breite, Höhe, Handy?, Sprache)
    ('desktop-de', 1440, 900, False, 'de-DE'),
    ('mobil-de', 390, 844, True, 'de-DE'),
    ('mobil-en', 390, 844, True, 'en-US'),
    ('desktop-en', 1440, 900, False, 'en-US'),
]
befunde = []            # alle Verstöße: {lauf, ansicht, modus, id, impact, help, ziele}
fehler = []             # Ablauffehler (Seite kaputt, Selektor fehlt …)
ueberlauf = []          # Texte/Elemente, die waagrecht aus dem Bild ragen


def warten_js(seite, ausdruck, sekunden=10):
    """wait_for_function wertet per eval aus – die CSP verbietet das; daher evaluate in einer Schleife."""
    ende = time.time() + sekunden
    while time.time() < ende:
        try:
            if seite.evaluate(ausdruck):
                return
        except Exception:      # noqa: BLE001 – Seite lädt gerade
            pass
        time.sleep(0.2)
    raise AssertionError(f'Zeitüberschreitung: {ausdruck}')


def pruefen(seite, lauf, ansicht, voll=False):
    """axe in beiden Modi; dazu Bildschirmfoto und Überlauf-Suche (Seite breiter als das Fenster)."""
    for modus in ('dunkel', 'hell'):
        seite.evaluate(f"window.slxtModus && window.slxtModus.setzen('{modus}')")
        time.sleep(0.45)                          # Übergänge (Farben) fertig
        if not seite.evaluate("typeof axe !== 'undefined'"):
            seite.evaluate(AXE)
        erg = seite.evaluate("""(tags) => axe.run(document, {runOnly: {type: 'tag', values: tags}, resultTypes: ['violations']})
            .then(r => r.violations.map(v => ({id: v.id, impact: v.impact, help: v.help,
                ziele: v.nodes.slice(0, 6).map(n => n.target.join(' ') + (n.any[0] ? ' – ' + n.any[0].message : '') + ' | ' + n.html.slice(0, 160))})))""", TAGS)
        for v in erg:
            befunde.append({'lauf': lauf, 'ansicht': ansicht, 'modus': modus, **v})
        breit = seite.evaluate("""() => { const w = document.documentElement.clientWidth; const r = [];
            const rollt = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
              if (getComputedStyle(a).overflowX !== 'visible') return true; } return false; };
            const name = (el) => (el.id ? '#' + el.id : '.' + String(el.className || el.tagName).split(' ')[0]);
            if (document.documentElement.scrollWidth > w + 1) r.push('Seite ' + document.documentElement.scrollWidth + ' > ' + w);
            for (const el of document.querySelectorAll('button, a, label, h1, h2, h3, p, li, .btn, .marker, .name, small')) {
              if (!el.offsetParent || el.closest('[hidden]')) continue;
              const b = el.getBoundingClientRect(), st = getComputedStyle(el);
              if (b.width <= 1 || b.height <= 1 || st.clipPath !== 'none' || st.clip !== 'auto') continue;     // nur für Screenreader
              if (b.width && (b.right > w + 1 || b.left < -1) && st.position !== 'fixed' && !rollt(el)) r.push(name(el) + ' ' + Math.round(b.left) + '…' + Math.round(b.right));
              else if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && !/auto|scroll/.test(st.overflowX))
                r.push((st.textOverflow === 'ellipsis' ? 'gekürzt: ' : 'ragt heraus: ') + name(el) + ' „' + el.textContent.trim().slice(0, 40) + '“');
            }
            // „null“/„undefined“ als sichtbarer Text = vergessener Platzhalter (z. B. append(null))
            const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n; (n = tw.nextNode());) if (/^(null|undefined|NaN)$/.test(n.data.trim()) && n.parentElement?.offsetParent) r.push('Platzhalter-Text „' + n.data.trim() + '“ in ' + name(n.parentElement));
            return [...new Set(r)].slice(0, 15); }""")
        if breit:
            ueberlauf.append({'lauf': lauf, 'ansicht': ansicht, 'modus': modus, 'stellen': breit})
        if BILDER:
            seite.screenshot(path=f'{OUT}barriere-{lauf}-{ansicht}-{modus}.png', full_page=voll)
        schwer = [v['id'] for v in erg if v['impact'] in SCHWER]
        print(f'  {lauf:10} {ansicht:22} {modus:6} Verstöße {len(erg):2}' + (f'  schwer: {", ".join(schwer)}' if schwer else ''))
    seite.evaluate("window.slxtModus && window.slxtModus.setzen('dunkel')")


def anmelde_dialog(seite):
    """Startseite: Anmelden/Registrieren stehen in einem Dialog – „Anmelden“ oben rechts öffnet ihn."""
    if not seite.is_visible('#anmelde-dialog'):
        seite.click('#kopf-anmelden')
    seite.wait_for_selector('#anmelde-dialog[open]')


def code_aus(url):
    return url.split('/r/')[1].split('?')[0].split('#')[0]


def anmelden(seite, mail, name, neu):
    seite.goto(B + '/')
    if neu and seite.request.post(B + '/api/konto/anmelden', headers={'X-Agora': '1'},
                                  data={'email': mail, 'passwort': 'geheimespasswort1'}).ok:
        neu = False                                   # Konto gibt es schon (Instanz wiederverwendet)
        seite.goto(B + '/')
    if neu:
        anmelde_dialog(seite)
        seite.click('#tab-registrieren')
        seite.fill('#f-registrieren [name=name]', name)
        seite.fill('#f-registrieren [name=email]', mail)
        seite.fill('#f-registrieren [name=passwort]', 'geheimespasswort1')
        seite.click('#f-registrieren button[type=submit]')
        seite.wait_for_selector('#status.ok')
        mails = seite.request.get(B + '/api/test/posteingang').json()['mails']
        link = [re.search(r'https?://\S+bestaetigen\?t=[\w\-.]+', m['text']) for m in mails if mail in json.dumps(m)]
        seite.goto([l for l in link if l][-1].group(0))
    elif seite.is_visible('#kopf-anmelden') or seite.is_visible('#f-anmelden'):
        anmelde_dialog(seite)
        seite.fill('#f-anmelden [name=email]', mail)
        seite.fill('#f-anmelden [name=passwort]', 'geheimespasswort1')
        seite.click('#f-anmelden button[type=submit]')
    seite.wait_for_selector('#angemeldet:not([hidden])')


def lauf(br, name, breite, hoehe, mobil, sprache, erster):
    print(f'== {name}')
    opt = dict(locale=sprache, viewport={'width': breite, 'height': hoehe}, permissions=['camera', 'microphone'],
               has_touch=mobil, is_mobile=mobil, reduced_motion='reduce')
    ctx = br.new_context(**opt)
    hp = ctx.new_page()
    hp.on('pageerror', lambda e: fehler.append(f'[{name}] pageerror: {e}'))
    # 1. Start (abgemeldet): Anmelden, Fehlermeldung, Registrieren
    hp.goto(B + '/')
    hp.wait_for_selector('#abgemeldet:not([hidden])')
    pruefen(hp, name, 'start')
    anmelde_dialog(hp)
    pruefen(hp, name, 'anmelden-dialog')
    hp.fill('#f-anmelden [name=email]', 'niemand@example.com')
    hp.fill('#f-anmelden [name=passwort]', 'falsch-falsch-1')
    hp.click('#f-anmelden button[type=submit]')
    hp.wait_for_selector('#status.err', timeout=10000)
    pruefen(hp, name, 'anmelden-fehler')
    hp.click('#tab-registrieren')
    pruefen(hp, name, 'registrieren')
    anmelden(hp, 'host@example.com', 'Florian Barriere', erster)
    pruefen(hp, name, 'start-angemeldet')
    # 2. Konto: Meetings (leer), Planen-Dialog, Profil/Einstellungen, Teams, Entwickler
    hp.goto(B + '/konto')
    hp.wait_for_selector('#tab-meetings')
    time.sleep(0.6)
    pruefen(hp, name, 'konto-meetings', voll=True)
    hp.click('#persoenlich .mehr-knopf')                    # „⋯“-Menü (Popover) offen prüfen
    hp.wait_for_selector('.ausklapp:popover-open [role=menuitem]')
    pruefen(hp, name, 'konto-mehr-menue')
    hp.keyboard.press('Escape')
    hp.goto(B + '/konto#planen')
    hp.wait_for_selector('dialog.blatt')
    time.sleep(0.4)
    pruefen(hp, name, 'konto-planen')
    hp.keyboard.press('Escape')
    for tab in ('profil', 'teams', 'entwickler', 'aufnahmen'):
        hp.click(f'#tab-{tab}')
        time.sleep(0.6)
        pruefen(hp, name, f'konto-{tab}', voll=True)
    # 3. Beitreten-Vorschau (Lobby) als Host
    hp.goto(B + '/')
    hp.click('#neues-meeting')
    hp.wait_for_selector('#v-lobby:not([hidden])')
    time.sleep(1.5)
    code = code_aus(hp.url)
    pruefen(hp, name, 'lobby-host')
    hp.click('#geraete-klappe summary')          # „Geräte & Ton“ aufgeklappt: Auswahlfelder, Lautsprecher testen
    time.sleep(0.5)
    pruefen(hp, name, 'lobby-geraete')
    hp.click('#geraete-klappe summary')
    # Gast: eigener Kontext ohne Konto (Lobby mit Namensfeld), danach im Meeting für eine zweite Kachel
    gctx = br.new_context(**opt)
    gp = gctx.new_page()
    gp.goto(f'{B}/r/{code}')
    gp.wait_for_selector('#v-lobby:not([hidden])')
    time.sleep(1)
    pruefen(gp, name, 'lobby-gast', voll=True)
    # 4. Meeting
    hp.click('#beitreten-knopf')
    hp.wait_for_selector('#v-meeting:not([hidden])', timeout=20000)
    gp.fill('#f-beitritt [name=name]', 'Anna Gast mit einem recht langen Namen')
    gp.click('#beitreten-knopf')
    gp.wait_for_selector('#v-meeting:not([hidden])', timeout=20000)
    warten_js(hp, "document.querySelectorAll('#buehne .kv').length >= 2", 20)
    time.sleep(2)
    pruefen(hp, name, 'meeting-galerie')
    hp.click('#s-chat')
    hp.wait_for_selector('#panel-chat:not([hidden]) textarea')
    hp.fill('#panel-chat textarea', 'Hallo zusammen – ein Test mit Link https://slxt.org/impressum/')
    hp.keyboard.press('Enter')
    time.sleep(1)
    pruefen(hp, name, 'meeting-chat')
    gp.click('#s-chat')
    gp.wait_for_selector('#panel-chat:not([hidden]) textarea')
    time.sleep(0.8)
    pruefen(gp, name, 'meeting-chat-gast')
    gp.keyboard.press('Escape')
    hp.click('#tab-leute')
    time.sleep(0.6)
    pruefen(hp, name, 'meeting-leute')
    if mobil:
        hp.click('#leiste-zu')
        time.sleep(0.4)
    hp.click('#s-mehr')
    hp.wait_for_selector('.menue [role=menuitem]')
    time.sleep(0.3)
    pruefen(hp, name, 'meeting-mehr-menue')
    hp.keyboard.press('Escape')
    if hp.is_visible('#s-reaktion'):                # Handy: Reaktionen stecken im Mehr-Menü
        hp.click('#s-reaktion')
        hp.wait_for_selector('.menue .emoji-raster')
        pruefen(hp, name, 'meeting-reaktion')
        hp.keyboard.press('Escape')
    hp.click('#s-verlassen')
    hp.wait_for_selector('.menue [role=menuitem]')
    pruefen(hp, name, 'meeting-verlassen-menue')
    hp.keyboard.press('Escape')
    # Einstellungen (Mehr → Einstellungen)
    hp.click('#s-mehr')
    eintrag = hp.locator('.menue [role=menuitem]', has_text=re.compile('Einstellungen|Settings'))
    if eintrag.count():
        eintrag.first.click()
        hp.wait_for_selector('dialog[open]')
        time.sleep(0.5)
        pruefen(hp, name, 'meeting-einstellungen')
        hp.keyboard.press('Escape')
    else:
        hp.keyboard.press('Escape')
        fehler.append(f'[{name}] Einstellungen im Mehr-Menü nicht gefunden')
    # 5. Ende-Ansicht (Host beendet für alle)
    hp.click('#s-verlassen')
    hp.locator('.menue [role=menuitem]', has_text=re.compile('Für alle beenden|End for everyone')).click()
    hp.click('dialog .btn.gefahr')
    gp.wait_for_selector('#v-ende:not([hidden])', timeout=15000)
    hp.wait_for_selector('#v-ende:not([hidden])', timeout=15000)
    time.sleep(1)
    pruefen(gp, name, 'ende-gast', voll=True)
    gctx.close()
    # 6. Admin
    hp.goto(B + '/admin')
    hp.wait_for_selector('#zahlen .admin-kachel')
    time.sleep(0.6)
    pruefen(hp, name, 'admin-uebersicht', voll=True)
    for tab in ('konten', 'meetings', 'protokoll', 'status'):
        hp.click(f'#tab-{tab}')
        time.sleep(0.8)
        pruefen(hp, name, f'admin-{tab}', voll=True)
    # 7. Öffentliche Nebenseiten
    hp.goto(B + '/status')
    time.sleep(1)
    pruefen(hp, name, 'status', voll=True)
    hp.goto(B + '/r/abc-defg-hij')            # unbekannter Raum → Fehleransicht
    hp.wait_for_selector('#v-fehler:not([hidden])', timeout=10000)
    pruefen(hp, name, 'raum-unbekannt')
    ctx.close()


with sync_playwright() as p:
    br = p.chromium.launch(args=MEDIEN)
    nur = os.environ.get('LAEUFE')
    for i, (n, w, hh, m, s) in enumerate(LAEUFE):
        if nur and n not in nur.split(','):
            continue
        try:
            lauf(br, n, w, hh, m, s, erster=(i == 0 or (nur and n == nur.split(',')[0])))
        except Exception as e:     # noqa: BLE001
            fehler.append(f'[{n}] Ablauf abgebrochen: {type(e).__name__}: {str(e)[:300]}')
            print('!!', fehler[-1])
    br.close()

json.dump({'befunde': befunde, 'ueberlauf': ueberlauf, 'fehler': fehler}, open(OUT + 'barriere.json', 'w'), ensure_ascii=False, indent=1)
schwer = [b for b in befunde if b['impact'] in SCHWER]
arten = {}
for b in befunde:
    arten.setdefault((b['impact'], b['id']), set()).add(b['ansicht'])
print('\nVerstöße nach Regel (Ansichten):')
for (imp, rid), ans in sorted(arten.items()):
    print(f'  {imp:9} {rid:28} {len(ans):2} Ansichten: {", ".join(sorted(ans))[:150]}')
for u in ueberlauf:
    print('  Überlauf', u['lauf'], u['ansicht'], u['modus'], '|', '; '.join(u['stellen'])[:300])
for f in fehler:
    print('  FEHLER', f)
ernst_ueberlauf = [u for u in ueberlauf if any(not x.startswith('gekürzt') for x in u['stellen'])]   # „…“ ist gewollt
print(f'\naxe: {len(befunde)} Verstöße gesamt, davon {len(schwer)} serious/critical · Ablauffehler {len(fehler)} · Überlauf/Platzhalter in {len(ernst_ueberlauf)} Ansichten')
if (schwer or fehler or ernst_ueberlauf) and not NUR_BERICHT:
    sys.exit(1)
