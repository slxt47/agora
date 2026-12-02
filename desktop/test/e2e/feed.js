// Lokaler Update-Feed für den Update-E2E-Test: liefert Dateien aus einem oder mehreren Ordnern (erster Treffer gewinnt)
// auf 127.0.0.1, mit Range-Anfragen (differentielle Downloads von electron-updater) und Protokoll jeder Anfrage.
// Nur schlichte Dateinamen (/<name>), kein Pfad, kein „..“.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

/** → Promise<{ port, url, anfragen: [{ methode, pfad, status, range, kopf }], schliessen() }> */
function feedStarten({ ordner, port = 0 }) {
  const anfragen = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const name = decodeURIComponent(u.pathname.slice(1));
    const eintrag = { methode: req.method, pfad: u.pathname, suche: u.search, range: req.headers.range || null, kopf: { ...req.headers }, status: 0 };
    anfragen.push(eintrag);
    const antworten = (status, kopf = {}, koerper = null) => {
      eintrag.status = status;
      res.writeHead(status, kopf);
      if (koerper && req.method !== 'HEAD') koerper.pipe ? koerper.pipe(res) : res.end(koerper); else res.end();
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return antworten(405);
    if (!NAME_RE.test(name) || name.includes('..')) return antworten(404, {}, 'nicht gefunden');
    const datei = ordner.map((o) => path.join(o, name)).find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
    if (!datei) return antworten(404, {}, 'nicht gefunden');
    const groesse = fs.statSync(datei).size;
    const typ = name.endsWith('.yml') ? 'text/yaml' : 'application/octet-stream';
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (req.headers.range && !range) return antworten(416, { 'Content-Range': `bytes */${groesse}` });   // nur ein Bereich
    if (range) {
      let start = range[1] === '' ? groesse - Number(range[2]) : Number(range[1]);
      let ende = range[1] === '' || range[2] === '' ? groesse - 1 : Math.min(Number(range[2]), groesse - 1);
      if (start < 0) start = 0;
      if (start > ende || start >= groesse) return antworten(416, { 'Content-Range': `bytes */${groesse}` });
      return antworten(206, {
        'Content-Type': typ, 'Content-Length': ende - start + 1, 'Content-Range': `bytes ${start}-${ende}/${groesse}`, 'Accept-Ranges': 'bytes',
      }, fs.createReadStream(datei, { start, end: ende }));
    }
    return antworten(200, { 'Content-Type': typ, 'Content-Length': groesse, 'Accept-Ranges': 'bytes' }, fs.createReadStream(datei));
  });
  return new Promise((fertig, fehler) => {
    server.once('error', fehler);
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      fertig({ port: p, url: `http://127.0.0.1:${p}/`, anfragen, schliessen: () => new Promise((f) => server.close(f)) });
    });
  });
}

module.exports = { feedStarten };

if (require.main === module) {
  // Von Hand: node test/e2e/feed.js <port> <ordner> [<ordner> …]
  const [port, ...ordner] = process.argv.slice(2);
  feedStarten({ ordner, port: Number(port) || 0 }).then((f) => console.log(`Feed: ${f.url} (${ordner.join(', ')})`));
}
