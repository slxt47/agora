"""Lizenzprüfung für selbst installierte Agora-Server (Installer: github.com/slxt47/agora-server, Elastic License 2.0).

Nur aktiv, wenn `AGORA_LIZENZ` gesetzt ist (schreibt der Installer in app.env). Ohne die Variable – wie auf
agora.slxt.dev – passiert hier nichts: kein Thread, keine Verbindung nach außen.

Einmal am Tag: POST https://lizenz.slxt.dev/api/v1/pruefen mit genau vier Feldern
  {schluessel, produkt: "agora", server: anonyme Kennung, version}
Die Kennung ist sha256("agora:" + /etc/machine-id des Servers)[:32] – dieselbe wie im Installer (der Installer bindet
/etc/machine-id nur lesbar in den Container ein). Keine Nutzungsdaten, keine Konten, keine IPs der Teilnehmenden.

Ergebnis in daten/lizenz.json (0600), angezeigt im Admin-Bereich (Übersicht). Nach Ablauf läuft Agora weiter, es gibt
nur einen Hinweis – Updates sperrt der Installer (`agora update`). Ist der Lizenzserver nicht erreichbar, gilt das letzte
gute Ergebnis noch KULANZ_TAGE lang (Anzeige „nicht erreichbar“), neuer Versuch nach einer Stunde.
"""
import hashlib
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request

from .db import DATEN
from .kern import VERSION, iso

PRODUKT = 'agora'
ANFRAGE = 'https://lizenz.slxt.dev'
TAG_S = 86400
NEUVERSUCH_S = 3600              # nach einem Netzfehler
KULANZ_TAGE = 14
HAND_PAUSE_S = 60                # „Jetzt prüfen“ im Admin-Bereich höchstens einmal je Minute
WARNEN_TAGE = 30                 # ab so wenigen Resttagen zeigt der Admin-Bereich einen Hinweis
_lock = threading.Lock()


def url():
    return os.environ.get('AGORA_LIZENZ_URL', 'https://lizenz.slxt.dev/api/v1/pruefen')


def datei():
    return os.path.join(DATEN, 'lizenz.json')


def schluessel():
    return re.sub(r'\s+', '', os.environ.get('AGORA_LIZENZ', '')).upper()


def aktiv():
    return bool(schluessel())


def server_kennung():
    """Anonyme Kennung des Servers – gleiche Formel wie install.sh/lizenz.py im Installer."""
    wo = os.environ.get('AGORA_MACHINE_ID_DATEI')
    for p in ([wo] if wo else []) + ['/etc/machine-id', '/var/lib/dbus/machine-id']:
        try:
            with open(p, encoding='utf-8') as fh:
                mid = fh.read().strip()
            if mid:
                return hashlib.sha256(f'{PRODUKT}:{mid}'.encode()).hexdigest()[:32]
        except OSError:
            continue
    return hashlib.sha256(f'{PRODUKT}:{os.uname().nodename}'.encode()).hexdigest()[:32]


def lesen():
    try:
        with open(datei(), encoding='utf-8') as fh:
            d = json.load(fh)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def schreiben(d):
    os.makedirs(DATEN, exist_ok=True)
    tmp = datei() + '.tmp'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as fh:
        json.dump(d, fh, indent=1)
    os.replace(tmp, datei())


def anfragen(k, server):
    """Antwort des Lizenzservers (dict) oder None (nicht erreichbar, keine JSON-Antwort, zu viele Anfragen)."""
    body = json.dumps({'schluessel': k, 'produkt': PRODUKT, 'server': server, 'version': VERSION}).encode()
    req = urllib.request.Request(url(), data=body, method='POST',
                                 headers={'Content-Type': 'application/json', 'User-Agent': f'agora/{VERSION}'})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            antwort = json.load(r)
    except urllib.error.HTTPError as e:
        try:
            antwort = json.load(e)
        except ValueError:
            return None
    except Exception:  # noqa: BLE001 – Netz, DNS, TLS, Zeitüberschreitung
        return None
    if not isinstance(antwort, dict) or antwort.get('grund') == 'zu_viele_anfragen':
        return None
    return antwort


def _zahl(x):
    return x if isinstance(x, int) and not isinstance(x, bool) else None


def pruefen():
    """Eingetragenen Schlüssel jetzt prüfen und das Ergebnis speichern. Gibt status() zurück."""
    if not aktiv():
        return status()
    with _lock:
        k = schluessel()
        alt = lesen()
        if alt.get('schluessel') != k:
            alt = {}                                   # neuer Schlüssel: altes Ergebnis zählt nicht
        t = int(time.time())
        r = anfragen(k, server_kennung())
        if r is None:
            schreiben({**alt, 'schluessel': k, 'versuch': t, 'netz_fehler': True})
            return status()
        schreiben({'schluessel': k, 'gueltig': r.get('gueltig') is True, 'grund': str(r.get('grund') or '')[:40],
                   'name': str(r.get('name') or '')[:200], 'bis': _zahl(r.get('bis')), 'max_server': _zahl(r.get('max_server')),
                   'meldung': str(r.get('meldung') or '')[:300], 'message': str(r.get('message') or '')[:300],
                   'geprueft': t, 'versuch': t, 'netz_fehler': False})
    return status()


def faellig(t=None):
    if not aktiv():
        return False
    t = t or int(time.time())
    d = lesen()
    if d.get('schluessel') != schluessel():
        return True
    if d.get('netz_fehler'):
        return t - (d.get('versuch') or 0) >= NEUVERSUCH_S
    return t - (d.get('geprueft') or 0) >= TAG_S


def pruefen_wenn_faellig():
    if faellig():
        pruefen()


def status():
    """Für den Admin-Bereich. Ohne AGORA_LIZENZ: {'aktiv': False} (agora.slxt.dev)."""
    if not aktiv():
        return {'aktiv': False}
    k = schluessel()
    d = lesen()
    t = int(time.time())
    maske = k[:8] + '…' + k[-5:] if len(k) > 13 else k
    basis = {'aktiv': True, 'schluessel': maske, 'anfrage_url': ANFRAGE, 'produkt': PRODUKT}
    if d.get('schluessel') != k or not d.get('geprueft'):
        grund = 'netz' if d.get('netz_fehler') and d.get('schluessel') == k else 'ausstehend'
        return {**basis, 'gueltig': False, 'grund': grund, 'name': None, 'bis': None, 'tage_rest': None, 'geprueft': None,
                'hinweis': grund == 'netz'}
    gueltig, grund = bool(d.get('gueltig')), d.get('grund') or ''
    bis = d.get('bis')
    if gueltig and bis and bis < t:
        gueltig, grund = False, 'abgelaufen'
    netz = bool(d.get('netz_fehler'))
    if gueltig and d['geprueft'] < t - KULANZ_TAGE * TAG_S:
        gueltig, grund = False, 'netz'
    tage = None if not bis else max(0, (bis - t) // TAG_S)
    return {**basis, 'gueltig': gueltig, 'grund': 'ok' if gueltig else grund, 'name': d.get('name') or None,
            'bis': iso(bis) if bis else None, 'tage_rest': tage, 'geprueft': iso(d['geprueft']), 'nicht_erreichbar': netz,
            'meldung': None if gueltig else (d.get('meldung') or None), 'message': None if gueltig else (d.get('message') or None),
            'hinweis': (not gueltig) or netz or (tage is not None and tage <= WARNEN_TAGE)}


_letzte_hand = [0.0]


def von_hand():
    """„Jetzt prüfen“ im Admin-Bereich. False, wenn es gerade erst versucht wurde."""
    if time.time() - _letzte_hand[0] < HAND_PAUSE_S:
        return False
    _letzte_hand[0] = time.time()
    pruefen()
    return True


def _schleife():
    time.sleep(30)                      # erst nach dem Start (Netz, DNS)
    while True:
        try:
            pruefen_wenn_faellig()
        except Exception as e:  # noqa: BLE001
            print(f'lizenz-fehler {type(e).__name__}', flush=True)
        time.sleep(600)


def starten():
    """Hintergrund-Thread nur mit AGORA_LIZENZ – sonst gar nichts."""
    if aktiv():
        threading.Thread(target=_schleife, daemon=True, name='lizenz').start()
