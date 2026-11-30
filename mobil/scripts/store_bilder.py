# Play-Store-Bilder aus einer Wegwerf-Testinstanz (Aufruf über mobil/scripts/store-bilder.sh, läuft im Playwright-Image).
# Telefon: 405×720 CSS-px mit Faktor 8/3 → 1080×1920 PNG (9:16, etwa Pixel-Breite), Android-Chrome-Kennung, Touch.
# Kamera-Attrappe: je Person ein eigenes Y4M-Standbild (Hintergrund + Umriss), damit nicht viermal das Chrome-Testmuster
# zu sehen ist. Ausgabe: /mobil/store/metadata/android/<sprache>/images/{phoneScreenshots/*.png, featureGraphic.png, icon.png}
import base64, os, re, time
from playwright.sync_api import sync_playwright

B = os.environ.get('BASIS', 'http://127.0.0.1:8341')
TEILE = os.environ.get('TEILE', 'de-DE en-US grafik').split()
ZIEL = '/mobil/store/metadata/android'
TMP = '/tmp/store-bilder'
os.makedirs(TMP, exist_ok=True)
UA = ('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) '
      'Chrome/140.0.0.0 Mobile Safari/537.36')
TEXTE = {
    'de-DE': {
        'host': 'Lena Berger', 'gaeste': ['Jonas Weber', 'Mira Hoffmann', 'Can Yilmaz'], 'titel': 'Team-Runde',
        'chat': [(1, 'Guten Morgen zusammen!'), (2, 'Ich teile gleich die Folien.'),
                 (0, 'Super, dann fangen wir an.'), (3, 'Bin dabei 👍')],
        'grafik': ('Videokonferenzen im Browser', 'Ende-zu-Ende-Verschlüsselung · ohne Werbung · ohne Tracking'),
    },
    'en-US': {
        'host': 'Lena Berger', 'gaeste': ['Jonas Weber', 'Mira Hoffmann', 'Can Yilmaz'], 'titel': 'Team check-in',
        'chat': [(1, 'Good morning, everyone!'), (2, "I'll share the slides in a minute."),
                 (0, "Great, let's get started."), (3, 'Ready 👍')],
        'grafik': ('Video meetings in your browser', 'End-to-end encryption · no ads · no tracking'),
    },
}
fehler = []


# ---------------------------------------------------------------- Kamera-Attrappe (Y4M, 4:2:0, ein Bild)
def rgb_yuv(r, g, b):
    y = 0.299 * r + 0.587 * g + 0.114 * b
    return int(y), int(128 + (b - y) * 0.564), int(128 + (r - y) * 0.713)


def y4m(pfad, oben, unten, person, w=640, h=480):
    """Senkrechter Verlauf oben→unten, darin ein weicher Umriss (Kopf + Schultern) in Farbe `person`."""
    ys = bytearray(w * h)
    us = bytearray((w // 2) * (h // 2))
    vs = bytearray((w // 2) * (h // 2))
    kx, ky, kr = w / 2, h * 0.42, h * 0.17          # Kopf
    sy, sbreite = h * 0.98, w * 0.30                # Schultern (Ellipse unten)
    for y in range(h):
        t = y / (h - 1)
        hg = [oben[i] + (unten[i] - oben[i]) * t for i in range(3)]
        for x in range(w):
            dk = ((x - kx) ** 2 + (y - ky) ** 2) ** 0.5 - kr
            ds = (((x - kx) / sbreite) ** 2 + ((y - sy) / (h * 0.30)) ** 2) ** 0.5 - 1
            a = 1.0 if dk < 0 or ds < 0 else max(0.0, 1 - min(dk, ds * 60) / 2.5)
            c = [hg[i] * (1 - a) + person[i] * a for i in range(3)]
            yy, u, v = rgb_yuv(*c)
            ys[y * w + x] = max(0, min(255, yy))
            if y % 2 == 0 and x % 2 == 0:
                us[(y // 2) * (w // 2) + x // 2] = max(0, min(255, u))
                vs[(y // 2) * (w // 2) + x // 2] = max(0, min(255, v))
    with open(pfad, 'wb') as f:
        f.write(f'YUV4MPEG2 W{w} H{h} F30:1 Ip A1:1 C420jpeg\n'.encode())
        f.write(b'FRAME\n' + bytes(ys) + bytes(us) + bytes(vs))
    return pfad


KAMERAS = [   # (oben, unten, Person) – ruhige Farben, wie ein Raum mit Licht von oben
    ((86, 104, 140), (40, 46, 70), (22, 26, 40)),
    ((170, 150, 128), (92, 78, 66), (48, 40, 36)),
    ((96, 140, 128), (40, 70, 66), (24, 40, 38)),
    ((150, 120, 170), (70, 56, 92), (38, 30, 52)),
]


def browser(p, nr):
    datei = f'{TMP}/kamera-{nr}.y4m'
    if not os.path.exists(datei):
        y4m(datei, *KAMERAS[nr])
    return p.chromium.launch(args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
                                   f'--use-file-for-fake-video-capture={datei}', '--autoplay-policy=no-user-gesture-required'])


def beobachten(page, wer):
    page.on('pageerror', lambda e: fehler.append(f'[{wer}] pageerror: {e}'))


def warten_js(seite, ausdruck, sekunden=20):
    """Wie wait_for_function, aber über evaluate (die CSP verbietet eval)."""
    ende = time.time() + sekunden
    while time.time() < ende:
        try:
            if seite.evaluate(ausdruck):
                return
        except Exception:      # noqa: BLE001 – Seite lädt gerade neu
            pass
        time.sleep(0.25)
    raise AssertionError(f'Zeitüberschreitung: {ausdruck}')


def ruhig(seite):
    """Hinweis-Toasts und Schreibmarke ausblenden, damit das Bild sauber ist (Animationen laufen weiter: Menüs blenden ein)."""
    # CSSOM statt <style>: die CSP der Seite (style-src 'self') bleibt unangetastet
    seite.evaluate("""() => { if (window.__storeRuhig) return; window.__storeRuhig = true;
        const s = new CSSStyleSheet();
        s.replaceSync('* { caret-color: transparent !important; } .toast, .toasts { display: none !important; }');
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; }""")


def geraetenamen(seite, kurz):
    """Gerätenamen der Attrappe („/tmp/…y4m“, „Fake Default Audio Input“) durch neutrale Namen ersetzen – nur die Anzeige."""
    namen = {'de': ['Frontkamera', 'Mikrofon', 'Lautsprecher'], 'en': ['Front camera', 'Microphone', 'Speaker']}[kurz]
    seite.evaluate("""(n) => { for (const o of document.querySelectorAll('option')) {
        const t = o.textContent; if (/\\.y4m$/.test(t)) o.textContent = n[0];
        else if (/^Fake .*Input/.test(t)) o.textContent = n[1]; else if (/^Fake .*Output/.test(t)) o.textContent = n[2]; } }""", namen)


def foto(seite, sprache, name):
    ordner = f'{ZIEL}/{sprache}/images/phoneScreenshots'
    os.makedirs(ordner, exist_ok=True)
    time.sleep(0.8)          # Einblenden von Menüs/Dialogen abwarten
    seite.screenshot(path=f'{ordner}/{name}.png')
    print('  ', sprache, name)


# ---------------------------------------------------------------- Screenshots je Sprache
def screenshots(p, sprache):
    tx = TEXTE[sprache]
    kurz = sprache.split('-')[0]
    bh = browser(p, 0)
    host = bh.new_context(locale=sprache, viewport={'width': 405, 'height': 720}, device_scale_factor=8 / 3, is_mobile=True,
                          has_touch=True, user_agent=UA, permissions=['camera', 'microphone'],
                          extra_http_headers={'Accept-Language': f'{sprache},{kurz};q=0.9'})
    # Wie Chrome auf Android: kein getDisplayMedia → Agora blendet „Bildschirm teilen“ aus, Browser-Aufnahme ist gesperrt
    host.add_init_script('try { delete MediaDevices.prototype.getDisplayMedia; } catch (e) {}')
    hp = host.new_page(); beobachten(hp, 'host')
    # Konto anlegen und bestätigen (Testmodus: Mails im Speicher)
    mail = f'lena.berger@example.{"de" if kurz == "de" else "com"}'      # je Lauf frische Instanz (store-bilder.sh)
    hp.goto(B + '/')
    hp.evaluate("([n, m]) => fetch('/api/konto/registrieren', {method: 'POST', headers: {'X-Agora': '1', 'Content-Type': 'application/json'},"
                " body: JSON.stringify({name: n, email: m, passwort: 'store-bilder-' + crypto.randomUUID()})})", [tx['host'], mail])
    mails = hp.request.get(B + '/api/test/posteingang').json()['mails']
    link = re.search(r'https?://\S+bestaetigen\?t=[\w\-.]+', [m for m in mails if m['an'] == mail][-1]['text']).group(0)
    hp.goto(link)
    hp.wait_for_selector('#angemeldet:not([hidden])')
    ruhig(hp)
    foto(hp, sprache, '1_start')

    # Meeting anlegen, in der Lobby Ende-zu-Ende-Verschlüsselung einschalten
    r = hp.evaluate("async (t) => (await (await fetch('/api/raeume', {method: 'POST', headers: {'X-Agora': '1', 'Content-Type': 'application/json'},"
                    " body: JSON.stringify({titel: t})})).json())", tx['titel'])
    code = r['raum']['code']
    hp.goto(f'{B}/r/{code}')
    hp.wait_for_selector('#feld-e2ee:not([hidden]) input[name=e2ee]')
    hp.click('#feld-e2ee label.schalter')
    hp.wait_for_selector('#merkmal-e2ee')
    elink = hp.url
    hp.wait_for_selector('#v-lobby video', timeout=15000)
    time.sleep(2.5)
    geraetenamen(hp, kurz)
    ruhig(hp)
    hp.evaluate('window.scrollTo(0, 0)')
    foto(hp, sprache, '2_vorschau')
    # Unterer Teil der Lobby: Meeting-Karte mit Name, Ende-zu-Ende-Schalter und „Beitreten“
    hp.evaluate("(document.querySelector('#beitritt-status:not([hidden])') || document.querySelector('#beitreten-knopf'))"
                ".scrollIntoView({block: 'end'}); window.scrollBy(0, 48)")
    foto(hp, sprache, '3_beitreten')
    hp.click('#beitreten-knopf')
    hp.wait_for_selector('#v-meeting:not([hidden])', timeout=20000)

    # Drei Gäste (je eigener Browser mit eigener Kamera-Attrappe) über den Link mit Schlüssel
    gaeste = []
    for i, name in enumerate(tx['gaeste'], start=1):
        bg = browser(p, i)
        ctx = bg.new_context(locale=sprache, viewport={'width': 800, 'height': 600}, permissions=['camera', 'microphone'])
        gp = ctx.new_page(); beobachten(gp, name)
        gp.goto(elink)
        gp.wait_for_selector('#merkmal-e2ee')
        gp.fill('#f-beitritt [name=name]', name)
        gp.click('#beitreten-knopf')
        gp.wait_for_selector('#v-meeting:not([hidden])', timeout=20000)
        gaeste.append((bg, gp))
    warten_js(hp, "document.querySelectorAll('#buehne .kv.mit-video video').length >= 4", 30)
    time.sleep(4)            # Bilder einschwingen lassen (Simulcast, Adaptive Stream)
    ruhig(hp)
    foto(hp, sprache, '4_meeting')

    # Chat
    for wer, text in tx['chat']:
        seite = hp if wer == 0 else gaeste[wer - 1][1]
        if not seite.is_visible('#panel-chat textarea'):
            seite.click('#s-chat')
            seite.wait_for_selector('#panel-chat textarea')
        seite.fill('#panel-chat textarea', text)
        seite.keyboard.press('Enter')
        time.sleep(0.6)
    if not hp.is_visible('#panel-chat textarea'):
        hp.click('#s-chat')
    hp.wait_for_selector('#panel-chat textarea')
    warten_js(hp, f"document.querySelectorAll('#panel-chat .nachricht, #panel-chat li').length >= {len(tx['chat'])}", 10)
    hp.locator('#panel-chat textarea').blur()
    ruhig(hp)
    foto(hp, sprache, '5_chat')
    hp.click('#leiste-zu')
    time.sleep(0.8)

    # Mehr-Menü (Funktionen im Meeting)
    hp.click('#s-mehr')
    time.sleep(0.6)
    ruhig(hp)
    foto(hp, sprache, '6_mehr')
    hp.keyboard.press('Escape')
    time.sleep(0.4)

    # Einstellungen (Geräte, Datensparmodus)
    hp.click('#s-mehr')
    hp.click(f".menue [role=menuitem] >> text={'Einstellungen' if kurz == 'de' else 'Settings'}")
    hp.wait_for_selector('dialog[open]')
    time.sleep(0.6)
    geraetenamen(hp, kurz)
    ruhig(hp)
    foto(hp, sprache, '7_einstellungen')

    for bg, _ in gaeste:
        bg.close()
    bh.close()


# ---------------------------------------------------------------- Feature-Grafik und Symbol
GRAFIK_HTML = """<!doctype html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: 1024px; height: 500px; overflow: hidden; }
body { position: relative; color: #f2f2f7; font-family: Roboto, "Noto Sans", "DejaVu Sans", sans-serif;
  background: radial-gradient(60% 80% at 15% 10%, rgba(124, 92, 255, .32), transparent 70%),
              radial-gradient(55% 70% at 90% 90%, rgba(59, 130, 246, .26), transparent 70%),
              linear-gradient(180deg, #04050d, #0b0e2a 55%, #1a1240); }
.sterne { position: absolute; inset: 0; }
.sterne i { position: absolute; width: 2px; height: 2px; border-radius: 50%; background: #fff; }
.text { position: absolute; left: 80px; top: 0; bottom: 0; width: 580px; display: flex; flex-direction: column; justify-content: center; gap: 18px; }
.marke { display: flex; align-items: center; gap: 22px; }
.marke img { width: 104px; height: 104px; border-radius: 26px; box-shadow: 0 18px 50px rgba(0, 0, 0, .5); }
h1 { margin: 0; font-size: 76px; font-weight: 700; letter-spacing: -1px; }
h2 { margin: 6px 0 0; font-size: 34px; font-weight: 600; line-height: 1.2;
  background: linear-gradient(100deg, #b9a6ff, #7cb4ff); -webkit-background-clip: text; color: transparent; }
p { margin: 0; font-size: 19px; color: #aeb0c8; white-space: nowrap; }
.telefon { position: absolute; right: 92px; top: 40px; width: 236px; height: 420px; border-radius: 30px; padding: 8px;
  background: #15152b; box-shadow: 0 30px 90px rgba(0, 0, 0, .6), 0 0 0 1px rgba(255, 255, 255, .1); transform: rotate(4deg); }
.telefon img { width: 100%; height: 100%; object-fit: cover; object-position: top; border-radius: 23px; display: block; }
</style></head><body><div class="sterne">STERNE</div>
<div class="text"><div class="marke"><img src="SYMBOL" alt=""><h1>Agora</h1></div><h2>ZEILE1</h2><p>ZEILE2</p></div>
TELEFON</body></html>"""


def data_url(roh, typ='image/png'):
    return f'data:{typ};base64,' + base64.b64encode(roh).decode()


def grafiken(p):
    br = p.chromium.launch()
    ctx = br.new_context(viewport={'width': 1024, 'height': 500}, device_scale_factor=1)
    seite = ctx.new_page()
    symbol = seite.request.get(B + '/icons/icon-maskable-512.png')
    if symbol.status != 200:
        raise SystemExit('Symbol fehlt in der Testinstanz')
    symbol = symbol.body()
    rund = seite.request.get(B + '/icons/icon-512.png').body()
    import random
    rnd = random.Random(7)       # feste Sterne → gleiches Bild bei jedem Lauf
    sterne = ''.join(f'<i style="left:{rnd.random() * 100:.2f}%;top:{rnd.random() * 100:.2f}%;opacity:{0.15 + rnd.random() * 0.55:.2f}"></i>'
                     for _ in range(70))
    for sprache in ('de-DE', 'en-US'):
        bilder = f'{ZIEL}/{sprache}/images'
        os.makedirs(bilder, exist_ok=True)
        # Store-Symbol: 512×512, randlos (Google rundet selbst ab) → die „maskable“-Fassung der Web-App
        with open(f'{bilder}/icon.png', 'wb') as f:
            f.write(symbol)
        bildschirm = f'{bilder}/phoneScreenshots/4_meeting.png'
        telefon = ''
        if os.path.exists(bildschirm):
            with open(bildschirm, 'rb') as f:
                telefon = f'<div class="telefon"><img src="{data_url(f.read())}" alt=""></div>'
        z1, z2 = TEXTE[sprache]['grafik']
        html = (GRAFIK_HTML.replace('STERNE', sterne).replace('SYMBOL', data_url(rund)).replace('ZEILE1', z1)
                .replace('ZEILE2', z2).replace('TELEFON', telefon))
        seite.set_content(html)
        seite.wait_for_load_state('load')
        time.sleep(0.3)
        seite.screenshot(path=f'{bilder}/featureGraphic.png')
        print('  ', sprache, 'featureGraphic, icon')
    br.close()


with sync_playwright() as p:
    for teil in TEILE:
        if teil in TEXTE:
            print('Screenshots', teil)
            screenshots(p, teil)
        elif teil == 'grafik':
            print('Grafiken')
            grafiken(p)
        else:
            raise SystemExit(f'unbekannter Teil: {teil}')
if fehler:
    print('Seitenfehler:', *fehler, sep='\n  ')
    raise SystemExit(1)
print('fertig')
