#!/usr/bin/env python3
# Synthetische Messung häufiger SQLite-Abfragen gegen eine Wegwerf-DB im Temp-Ordner (nie die echte): Zeit + Plan.
#   python3 scripts/db-leistung.py            Schema dieses Arbeitsstands
#   python3 scripts/db-leistung.py <ordner>   Schema eines anderen Stands (z. B. ein git worktree vor einer Änderung)
# Ergebnisse: docs/LEISTUNG.md
import os, random, sys, tempfile, time
sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
os.environ['AGORA_DATEN'] = tempfile.mkdtemp()
from app import db
db.einrichten()
c = db.verbindung()
print('Schema-Version', c.execute('SELECT v FROM schema_version').fetchone()[0])
c.execute('PRAGMA foreign_keys=OFF')
random.seed(1)
N_B, N_R = 5000, 20000
c.execute('BEGIN')
c.executemany("INSERT INTO benutzer (id, name, email, passwort_hash, farbe, erstellt) VALUES (?,?,?,?,?,?)",
              [(i, f'n{i}', f'u{i}@x.de', 'x', '#fff', 0) for i in range(1, N_B + 1)])
pflicht = [r for r in c.execute('PRAGMA table_info(raeume)') if r[3] and r[4] is None and r[1] != 'id']
for i in range(1, N_R + 1):
    werte = {r[1]: (f'c{i}' if r[1] == 'code' else 0 if r[2].upper().startswith('INT') else '') for r in pflicht}
    werte['id'] = i
    c.execute(f"INSERT INTO raeume ({','.join(werte)}) VALUES ({','.join('?' * len(werte))})", list(werte.values()))
c.executemany("INSERT INTO anfragen VALUES (?,?,?,?,?,?,?,?,?)",
              [(f'a{i}', 'h', random.randint(1, N_R), 1, 'n', None, 'ip', random.choice(['wartet', 'zugelassen', 'beendet']), i) for i in range(200000)])
c.executemany("INSERT INTO sperren VALUES (?,?,?,?)", [(random.randint(1, N_R), 1, 'ip', f'ip{i}') for i in range(50000)])
c.executemany("INSERT INTO sitzungen VALUES (?,?,?,?)", [(f's{i}', random.randint(1, N_B), 0, 9e9) for i in range(100000)])
c.executemany("INSERT INTO token VALUES (?,?,?,?)", [(f't{i}', random.randint(1, N_B), 'passwort', 9e9) for i in range(50000)])
c.executemany("INSERT INTO protokoll VALUES (?,?,?,?)", [(i, random.randint(1, N_B), None, 'anmeldung') for i in range(500000)])
c.executemany("INSERT INTO webinar_panel (raum_id, name, salz, token_hash, erstellt) VALUES (?,?,?,?,?)",
              [(random.randint(1, N_R), 'p', 's', f'h{i}', 0) for i in range(20000)])
c.execute('COMMIT')
c.execute('ANALYZE')
ABFRAGEN = [
    ('Warteraum: wartende Anfragen (alle 2 s je Gast)', "SELECT * FROM anfragen WHERE raum_id = ? AND sitzung = ? AND status = 'wartet' ORDER BY erstellt", (77, 1)),
    ('Beitritt: Sperre prüfen', "SELECT 1 FROM sperren WHERE raum_id = ? AND sitzung = ? AND art = 'ip' AND wert = ?", (77, 1, 'ip5')),
    ('Mail-Link: Token eines Kontos', "SELECT * FROM token WHERE benutzer_id = ? AND art = 'passwort'", (42,)),
    ('Überall abmelden: Sitzungen eines Kontos', "SELECT * FROM sitzungen WHERE benutzer_id = ?", (42,)),
    ('Konto: Sicherheitsereignisse', "SELECT zeit, ereignis FROM protokoll WHERE benutzer_id = ? ORDER BY zeit DESC, rowid DESC LIMIT 50", (42,)),
    ('Webinar: Panel-Links', "SELECT * FROM webinar_panel WHERE raum_id = ? ORDER BY id", (77,)),
    ('Konto löschen (FK-Kaskaden)', "DELETE FROM benutzer WHERE id = ?", None),
]
print('Daten: 5000 Konten, 20000 Räume, 200000 Anfragen, 50000 Sperren, 100000 Sitzungen, 50000 Token, 500000 Protokollzeilen')
c.execute('PRAGMA foreign_keys=ON')
for name, sql, p in ABFRAGEN:
    if p is None:          # Löschen: je Lauf ein anderes Konto, in einer Transaktion, die zurückgerollt wird
        plan = 'FK-Kaskade'
        n = 10; t = time.perf_counter()
        for i in range(n):
            c.execute('BEGIN'); c.execute(sql, (100 + i,)); c.execute('ROLLBACK')
    else:
        plan = ' / '.join(r[3] for r in c.execute('EXPLAIN QUERY PLAN ' + sql, p))
        n = 50; t = time.perf_counter()
        for _ in range(n): c.execute(sql, p).fetchall()
    ms = (time.perf_counter() - t) / n * 1000
    print(f'| {name} | {ms:.3f} ms | {plan} |')
