# Leistungsmessung gegen eine Wegwerf-Testinstanz (nie gegen Produktion): Ergebnisse in docs/LEISTUNG.md.
#   MESSUNG=seiten   Ladezeit-Kennzahlen (LCP, TBT, CLS, FCP, übertragene Bytes) für Start- und Beitrittsseite,
#                    Handy-Profil: CPU 4× gedrosselt, Netz „schnelles 4G“ (9 Mbit/s, 60 ms) – je 3 Läufe, Median
#   MESSUNG=speicher Speicher im Meeting: Host + 3 Gäste (Kamera-/Mikro-Attrappen) MINUTEN lang (Standard 10), JS-Heap
#                    des Hosts per CDP nach erzwungener Speicherbereinigung am Anfang und am Ende; dazu die Zahl der
#                    Ereignis-Listener (DOMDebugger) und DOM-Knoten. Danach 3 Breakout-artige Raumwechsel per
#                    Verlassen/Neubeitritt geprüft über die Listener-Zahl.
# Lauf: sh tests/e2e/leistung.sh [seiten|speicher]
import json, os, re, statistics, sys, time
from playwright.sync_api import sync_playwright

B = os.environ.get('BASIS', 'http://127.0.0.1:8111')
OUT = os.environ.get('AUSGABE', '/tmp/')
MESSUNG = os.environ.get('MESSUNG', 'seiten')
MINUTEN = float(os.environ.get('MINUTEN', '10'))
MEDIEN = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
          '--enable-precise-memory-info', '--js-flags=--expose-gc']

# Beobachter für LCP/CLS/Long Tasks – über CDP vor jedem Dokument eingehängt (Page.addScriptToEvaluateOnNewDocument
# läuft auch unter der strengen CSP, weil es kein Inline-Skript der Seite ist)
BEOBACHTER = """
window.__m = {lcp: 0, cls: 0, lang: [], fcp: 0};
new PerformanceObserver(l => { for (const e of l.getEntries()) __m.lcp = e.startTime; }).observe({type: 'largest-contentful-paint', buffered: true});
new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) __m.cls += e.value; }).observe({type: 'layout-shift', buffered: true});
new PerformanceObserver(l => { for (const e of l.getEntries()) __m.lang.push([e.startTime, e.duration]); }).observe({type: 'longtask', buffered: true});
new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') __m.fcp = e.startTime; }).observe({type: 'paint', buffered: true});
"""


def seite_messen(br, url, warten_auf):
    ctx = br.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, locale='de-DE',
                         permissions=['camera', 'microphone'], service_workers='block')
    p = ctx.new_page()
    cdp = ctx.new_cdp_session(p)
    cdp.send('Page.enable')
    cdp.send('Page.addScriptToEvaluateOnNewDocument', {'source': BEOBACHTER})
    cdp.send('Network.enable')
    cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 60, 'downloadThroughput': 9e6 / 8, 'uploadThroughput': 3e6 / 8})
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
    t0 = time.time()
    p.goto(url, wait_until='load')
    p.wait_for_selector(warten_auf, timeout=30000)
    time.sleep(3)                                 # Nachzügler (Long Tasks, späte Layout-Verschiebungen)
    m = p.evaluate("""() => { const n = performance.getEntriesByType('navigation')[0];
        const res = performance.getEntriesByType('resource');
        return {...__m, dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd,
          bytes: n.transferSize + res.reduce((s, r) => s + (r.transferSize || 0), 0),
          js: res.filter(r => r.name.endsWith('.js')).reduce((s, r) => s + (r.transferSize || 0), 0),
          dateien: res.map(r => r.name.replace(location.origin, '') + ' ' + r.transferSize)}; }""")
    # TBT wie Lighthouse: Summe der Long-Task-Anteile über 50 ms zwischen FCP und Ende der Messung
    m['tbt'] = sum(max(0, d - 50) for s, d in m['lang'] if s + d > m['fcp'])
    m['bereit_s'] = time.time() - t0
    ctx.close()
    return m


def seiten():
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=MEDIEN)
        # Raum anlegen (ohne Warteraum), dessen Lobby als Gast messen
        ctx = br.new_context()
        p = ctx.new_page()
        p.goto(B + '/')
        mail = f'leistung{int(time.time())}@example.com'
        p.request.post(B + '/api/konto/registrieren', headers={'X-Agora': '1'}, data={'name': 'Leistung', 'email': mail, 'passwort': 'geheimespasswort1'})
        posteingang = p.request.get(B + '/api/test/posteingang').json()['mails']
        link = [re.search(r'https?://\S+bestaetigen\?t=[\w\-.]+', m['text']) for m in posteingang if mail in json.dumps(m)][-1].group(0)
        p.goto(link)
        p.wait_for_selector('#angemeldet:not([hidden])')
        code = p.evaluate("""async () => (await (await fetch('/api/raeume', {method: 'POST', headers: {'X-Agora': '1', 'Content-Type': 'application/json'},
            body: JSON.stringify({titel: 'Leistung'})})).json()).raum.code""")
        ctx.close()
        erg = {}
        for name, url, sel in (('Startseite', B + '/', '#abgemeldet:not([hidden])'), ('Beitrittsseite (Lobby)', f'{B}/r/{code}', '#v-lobby:not([hidden])')):
            laeufe = [seite_messen(br, url, sel) for _ in range(3)]
            med = {k: statistics.median(l[k] for l in laeufe) for k in ('lcp', 'tbt', 'cls', 'fcp', 'dcl', 'load', 'bytes', 'js')}
            erg[name] = med
            print(f"{name}: LCP {med['lcp']:.0f} ms · TBT {med['tbt']:.0f} ms · CLS {med['cls']:.3f} · FCP {med['fcp']:.0f} ms · "
                  f"DCL {med['dcl']:.0f} ms · load {med['load']:.0f} ms · übertragen {med['bytes'] / 1024:.0f} KB (JS {med['js'] / 1024:.0f} KB)")
            print('   ', ' | '.join(sorted(laeufe[0]['dateien'], key=lambda x: -int(x.split()[-1]))[:6]))
        json.dump(erg, open(OUT + 'leistung-seiten.json', 'w'), indent=1)
        br.close()


def speicher():
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=MEDIEN)
        host = br.new_context(viewport={'width': 1280, 'height': 800}, permissions=['camera', 'microphone'], locale='de-DE')
        hp = host.new_page()
        hp.goto(B + '/')
        mail = f'speicher{int(time.time())}@example.com'
        hp.request.post(B + '/api/konto/registrieren', headers={'X-Agora': '1'}, data={'name': 'Speicher Host', 'email': mail, 'passwort': 'geheimespasswort1'})
        posteingang = hp.request.get(B + '/api/test/posteingang').json()['mails']
        hp.goto([re.search(r'https?://\S+bestaetigen\?t=[\w\-.]+', m['text']) for m in posteingang if mail in json.dumps(m)][-1].group(0))
        hp.wait_for_selector('#angemeldet:not([hidden])')
        code = hp.evaluate("""async () => (await (await fetch('/api/raeume', {method: 'POST', headers: {'X-Agora': '1', 'Content-Type': 'application/json'},
            body: JSON.stringify({titel: 'Speicher'})})).json()).raum.code""")
        hp.goto(f'{B}/r/{code}')
        hp.wait_for_selector('#v-lobby:not([hidden])')
        hp.click('#beitreten-knopf')
        hp.wait_for_selector('#v-meeting:not([hidden])', timeout=20000)
        cdp = host.new_cdp_session(hp)
        cdp.send('HeapProfiler.enable')

        def stand(wann):
            cdp.send('HeapProfiler.collectGarbage'); time.sleep(1); cdp.send('HeapProfiler.collectGarbage')
            heap = cdp.send('Runtime.getHeapUsage')
            dom = cdp.send('Memory.getDOMCounters')
            doc = cdp.send('Runtime.evaluate', {'expression': 'document'})['result']['objectId']
            win = cdp.send('Runtime.evaluate', {'expression': 'window'})['result']['objectId']
            l_doc = len(cdp.send('DOMDebugger.getEventListeners', {'objectId': doc})['listeners'])
            l_win = len(cdp.send('DOMDebugger.getEventListeners', {'objectId': win})['listeners'])
            s = {'wann': wann, 'heap_mb': round(heap['usedSize'] / 2**20, 1), 'knoten': dom['nodes'], 'listener_gesamt': dom['jsEventListeners'],
                 'listener_document': l_doc, 'listener_window': l_win, 'kacheln': hp.locator('#buehne .kv').count(),
                 'im_dokument': hp.evaluate("document.getElementsByTagName('*').length"),
                 'chat': hp.locator('#panel-chat li').count(), 'audio': hp.locator('#audio-ablage > *').count()}
            print(json.dumps(s, ensure_ascii=False), flush=True)
            return s

        gaeste = []
        for i in range(3):
            g = br.new_context(viewport={'width': 640, 'height': 480}, permissions=['camera', 'microphone'], locale='de-DE')
            gp = g.new_page()
            gp.goto(f'{B}/r/{code}')
            gp.wait_for_selector('#v-lobby:not([hidden])')
            gp.fill('#f-beitritt [name=name]', f'Gast {i + 1}')
            gp.click('#beitreten-knopf')
            gp.wait_for_selector('#v-meeting:not([hidden])', timeout=20000)
            gaeste.append((g, gp))
        time.sleep(15)
        werte = [stand('Anfang (3 Gäste da)')]
        ende = time.time() + MINUTEN * 60
        schritt = 0
        while time.time() < ende:
            time.sleep(30)
            schritt += 1
            # Betrieb wie im echten Meeting: Chat, Seitenleiste auf/zu, Reaktionen, Gast schaltet Kamera
            hp.click('#s-chat'); hp.fill('#panel-chat textarea', f'Nachricht {schritt}'); hp.keyboard.press('Enter')
            hp.click('#s-chat')
            gaeste[schritt % 3][1].keyboard.press('v')
            if schritt % 4 == 0:
                werte.append(stand(f'nach {schritt / 2:.0f} min'))
        werte.append(stand(f'Ende ({MINUTEN:.0f} min)'))
        # Gäste gehen und kommen wieder (Kacheln, Listener je Teilnehmer müssen wieder abgebaut werden)
        for runde in range(3):
            g, gp = gaeste[runde]
            gp.close(); g.close()
            time.sleep(5)
            g = br.new_context(viewport={'width': 640, 'height': 480}, permissions=['camera', 'microphone'], locale='de-DE')
            gp = g.new_page(); gp.goto(f'{B}/r/{code}'); gp.wait_for_selector('#v-lobby:not([hidden])')
            gp.fill('#f-beitritt [name=name]', f'Gast {runde + 1} neu'); gp.click('#beitreten-knopf')
            gp.wait_for_selector('#v-meeting:not([hidden])', timeout=20000)
            gaeste[runde] = (g, gp)
        time.sleep(10)
        werte.append(stand('nach 3× Gast verlassen/neu'))
        hp.click('#s-verlassen'); hp.locator('.menue [role=menuitem]').first.click()
        hp.wait_for_selector('#v-ende:not([hidden])', timeout=15000)
        time.sleep(3)
        werte.append(stand('Host hat verlassen (Ende-Ansicht)'))
        json.dump(werte, open(OUT + 'leistung-speicher.json', 'w'), indent=1, ensure_ascii=False)
        br.close()


{'seiten': seiten, 'speicher': speicher}[MESSUNG]()
