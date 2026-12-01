"""Verwaltung von der Kommandozeile – für den Befehl `agora` des Installers (github.com/slxt47/agora-server).

  python -m app.verwaltung sichern            konsistente Kopie der Datenbank nach daten/sicherung/agora.sqlite3
  python -m app.verwaltung bestaetigen MAIL   Konto ohne Bestätigungsmail freischalten (Server ohne SMTP, erster Admin)
  python -m app.verwaltung lizenz [--pruefen] Lizenzstatus als JSON (nur mit AGORA_LIZENZ)

Läuft im App-Container (`docker compose exec app python -m app.verwaltung …`). Gibt nie Geheimnisse aus.
"""
import json
import sys

from . import db, lizenz


def main(argv):
    if not argv:
        print(__doc__.strip())
        return 2
    befehl = argv[0]
    if befehl == 'sichern':
        db.einrichten()
        db.sichern()
        print('ok')
        return 0
    if befehl == 'bestaetigen' and len(argv) == 2:
        db.einrichten()
        mail = argv[1].strip()
        c = db.verbindung()
        b = c.execute('SELECT id, bestaetigt FROM benutzer WHERE email = ?', (mail,)).fetchone()
        if not b:
            print('Kein Konto mit dieser Adresse – erst registrieren. / No account with this address – sign up first.', file=sys.stderr)
            return 1
        if not b['bestaetigt']:
            c.execute('UPDATE benutzer SET bestaetigt = 1 WHERE id = ?', (b['id'],))
            db.protokollieren('Konto von der Kommandozeile bestätigt', b['id'])
        print('ok')
        return 0
    if befehl == 'lizenz':
        s = lizenz.pruefen() if '--pruefen' in argv[1:] else lizenz.status()
        print(json.dumps(s, ensure_ascii=False))
        return 0 if s.get('gueltig') or not s.get('aktiv') else 1
    print(__doc__.strip(), file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
