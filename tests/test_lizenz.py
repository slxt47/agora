"""Lizenzprüfung selbst installierter Server (app/lizenz.py) gegen einen Fake-Lizenzserver auf 127.0.0.1.

Ohne AGORA_LIZENZ (agora.slxt.dev) darf nichts passieren: keine Anfrage, keine Anzeige. Mit Schlüssel: genau vier
Felder an den Lizenzserver, Ergebnis im Admin-Bereich, nach Ablauf nur ein Hinweis (die App läuft weiter).
"""
import hashlib
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from test_api import konto, neu_client  # noqa: F401
from test_admin import admin  # noqa: F401

from app import lizenz, verwaltung
from app.kern import VERSION

SCHLUESSEL = 'AG-ABCDE-FGHJK-MNPQR-STVWX'


class Fake:
    def __init__(self):
        self.anfragen = []
        self.antwort = {'gueltig': True, 'grund': 'ok', 'name': 'Beispiel GmbH', 'bis': int(time.time()) + 200 * 86400, 'max_server': 1}
        self.status = 200
        fake = self

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                laenge = int(self.headers.get('content-length') or 0)
                fake.anfragen.append((self.path, dict(self.headers), json.loads(self.rfile.read(laenge))))
                body = json.dumps(fake.antwort).encode() if fake.antwort is not None else b'kaputt'
                self.send_response(fake.status)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), H)
        self.url = f'http://127.0.0.1:{self.server.server_address[1]}/api/v1/pruefen'
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def fake(monkeypatch, tmp_path):
    f = Fake()
    mid = tmp_path / 'machine-id'
    mid.write_text('0123456789abcdef0123456789abcdef\n')
    monkeypatch.setenv('AGORA_LIZENZ_URL', f.url)
    monkeypatch.setenv('AGORA_MACHINE_ID_DATEI', str(mid))
    monkeypatch.setattr(lizenz, '_letzte_hand', [0.0])
    try:
        os.remove(lizenz.datei())
    except FileNotFoundError:
        pass
    yield f
    f.stop()


def test_ohne_schluessel_nichts(fake, monkeypatch, admin):  # noqa: F811
    monkeypatch.delenv('AGORA_LIZENZ', raising=False)
    assert not lizenz.aktiv() and not lizenz.faellig()
    lizenz.pruefen_wenn_faellig()
    lizenz.pruefen()
    assert fake.anfragen == [] and not os.path.exists(lizenz.datei())
    a, _e, _p = admin
    assert a.get('/api/admin/uebersicht').json()['lizenz'] is None
    assert a.get('/api/admin/lizenz').json() == {'aktiv': False}
    assert a.post('/api/admin/lizenz/pruefen').status_code == 404
    assert verwaltung.main(['lizenz']) == 0 and fake.anfragen == []


def test_gueltig_genau_vier_felder(fake, monkeypatch, admin):  # noqa: F811
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL.lower())
    assert lizenz.faellig()
    s = lizenz.pruefen()
    pfad, kopf, body = fake.anfragen[0]
    assert pfad == '/api/v1/pruefen'
    kennung = hashlib.sha256(b'agora:0123456789abcdef0123456789abcdef').hexdigest()[:32]
    assert body == {'schluessel': SCHLUESSEL, 'produkt': 'agora', 'server': kennung, 'version': VERSION}
    assert kopf['User-Agent'] == f'agora/{VERSION}' and 'Cookie' not in kopf
    assert s['gueltig'] and s['grund'] == 'ok' and s['name'] == 'Beispiel GmbH' and s['tage_rest'] in (199, 200)
    assert s['schluessel'] == 'AG-ABCDE…STVWX' and SCHLUESSEL not in json.dumps(s) and not s['hinweis']
    assert os.stat(lizenz.datei()).st_mode & 0o777 == 0o600
    # täglich: gleich danach nicht noch einmal
    assert not lizenz.faellig()
    lizenz.pruefen_wenn_faellig()
    assert len(fake.anfragen) == 1
    assert lizenz.faellig(int(time.time()) + 86400 + 5)
    a, _e, _p = admin
    u = a.get('/api/admin/uebersicht').json()['lizenz']
    assert u['aktiv'] and u['gueltig'] and SCHLUESSEL not in json.dumps(u)
    # „Jetzt prüfen“: einmal je Minute
    assert a.post('/api/admin/lizenz/pruefen').status_code == 200
    assert a.post('/api/admin/lizenz/pruefen').status_code == 429
    assert len(fake.anfragen) == 2


def test_abgelaufen_nur_hinweis(fake, monkeypatch, admin):  # noqa: F811
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    fake.antwort = {'gueltig': False, 'grund': 'abgelaufen', 'name': 'X', 'bis': int(time.time()) - 86400, 'max_server': 1}
    s = lizenz.pruefen()
    assert not s['gueltig'] and s['grund'] == 'abgelaufen' and s['hinweis']
    a, _e, _p = admin
    assert a.get('/api/admin/uebersicht').json()['lizenz']['grund'] == 'abgelaufen'
    # Agora läuft weiter: Anmelden, Raum anlegen, Gesundheit
    assert neu_client().get('/api/gesund').status_code == 200
    c, _e2, _p2 = konto()
    assert c.post('/api/raeume', json={'titel': 'Weiter geht’s'}).status_code == 200


def test_bald_ablaufend_hinweis(fake, monkeypatch):
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    fake.antwort = {**fake.antwort, 'bis': int(time.time()) + 10 * 86400}
    s = lizenz.pruefen()
    assert s['gueltig'] and s['hinweis'] and s['tage_rest'] in (9, 10)


def test_abgelaufen_laut_datum_auch_ohne_neue_pruefung(fake, monkeypatch):
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    fake.antwort = {**fake.antwort, 'bis': int(time.time()) + 2}
    assert lizenz.pruefen()['gueltig']
    d = lizenz.lesen()
    d['bis'] = int(time.time()) - 1
    lizenz.schreiben(d)
    assert lizenz.status()['grund'] == 'abgelaufen'


def test_netzfehler_kulanz(fake, monkeypatch):
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    assert lizenz.pruefen()['gueltig']
    fake.antwort, fake.status = None, 502                  # Lizenzserver kaputt
    s = lizenz.pruefen()
    assert s['gueltig'] and s['nicht_erreichbar'] and s['hinweis']
    assert not lizenz.faellig() and lizenz.faellig(int(time.time()) + 3601)       # neuer Versuch nach einer Stunde
    d = lizenz.lesen()
    d['geprueft'] -= 15 * 86400                             # länger als die Kulanz nichts erreicht
    lizenz.schreiben(d)
    s = lizenz.status()
    assert not s['gueltig'] and s['grund'] == 'netz'
    fake.antwort, fake.status = {'gueltig': False, 'grund': 'zu_viele_anfragen'}, 429   # zählt wie nicht erreichbar
    assert lizenz.pruefen()['grund'] == 'netz'


def test_erste_pruefung_scheitert_netz(fake, monkeypatch):
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    monkeypatch.setenv('AGORA_LIZENZ_URL', 'http://127.0.0.1:9/zu')
    s = lizenz.pruefen()
    assert not s['gueltig'] and s['grund'] == 'netz' and s['hinweis']


def test_neuer_schluessel_wird_sofort_geprueft(fake, monkeypatch):
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    lizenz.pruefen()
    assert not lizenz.faellig()
    monkeypatch.setenv('AGORA_LIZENZ', 'AG-22222-33333-44444-55555')
    assert lizenz.faellig()
    assert lizenz.status()['grund'] == 'ausstehend'


@pytest.mark.parametrize('grund', ['unbekannt', 'gesperrt', 'zu_viele_server', 'falsches_produkt'])
def test_ungueltig(fake, monkeypatch, grund):
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    fake.antwort = {'gueltig': False, 'grund': grund, 'meldung': f'Abgelehnt: {grund}', 'message': f'Rejected: {grund}'}
    s = lizenz.pruefen()
    assert not s['gueltig'] and s['grund'] == grund and s['hinweis']
    assert s['meldung'] == f'Abgelehnt: {grund}' and s['message'] == f'Rejected: {grund}'


def test_lizenz_nicht_fuer_andere(fake, monkeypatch):
    monkeypatch.setenv('AGORA_LIZENZ', SCHLUESSEL)
    normal, _e, _p = konto(name='Normal')
    assert normal.get('/api/admin/lizenz').status_code == 404
    assert normal.post('/api/admin/lizenz/pruefen').status_code == 404
    assert fake.anfragen == []


def test_verwaltung_bestaetigen(monkeypatch):
    from app import db
    c = neu_client()
    email = 'ohne-smtp@example.org'
    c.post('/api/konto/registrieren', json={'name': 'Erste', 'email': email, 'passwort': 'passwort-123456'})
    monkeypatch.setenv('AGORA_ADMIN_MAILS', email)
    assert verwaltung.main(['bestaetigen', 'OHNE-SMTP@example.org']) == 0
    assert db.verbindung().execute('SELECT bestaetigt FROM benutzer WHERE email = ?', (email,)).fetchone()[0] == 1
    assert verwaltung.main(['bestaetigen', 'gibt-es-nicht@example.org']) == 1
    assert verwaltung.main(['sichern']) == 0
    assert verwaltung.main([]) == 2
