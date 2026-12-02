// Prüft die Regeln der automatischen Updates (ohne Electron): Release-Auswahl, Metadaten, Dateiwahl, sha512,
// erlaubte Adressen, Entscheidungen je System, Start-Auswertung und das macOS-Hilfsskript (mit /bin/sh, nicht unter Windows).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const A = require('../src/aktualisierung');

const sha = (text) => crypto.createHash('sha512').update(text).digest('base64');
const release = (tag, { draft = false, prerelease = false, assets = ['latest.yml', 'latest-mac.yml'] } = {}) =>
  ({ tag_name: tag, draft, prerelease, assets: assets.map((name) => ({ name })) });

test('Versionen: nur X.Y.Z, numerisch verglichen', () => {
  assert.deepEqual(A.versionLesen('1.10.0'), [1, 10, 0]);
  for (const nein of ['1.0', '1.0.0-beta.1', 'v1.0.0', '01.0.0', '1.0.0 ', '', null, 42]) assert.equal(A.versionLesen(nein), null, String(nein));
  assert.ok(A.versionVergleichen('1.10.0', '1.9.9') > 0);
  assert.ok(A.versionVergleichen('1.1.0', '1.1.1') < 0);
  assert.equal(A.versionVergleichen('2.0.0', '2.0.0'), 0);
  assert.throws(() => A.versionVergleichen('1.0', '1.0.0'));
  assert.equal(A.versionAusTag('desktop-v1.2.3'), '1.2.3');
  for (const nein of ['android-v1.2.3', 'v1.2.3', 'desktop-v1.2.3-beta', 'desktop-1.2.3', 'desktop-v1.2']) assert.equal(A.versionAusTag(nein), null, nein);
});

test('Kanaldatei je System wie electron-builder', () => {
  assert.equal(A.kanalDatei('win32', 'x64'), 'latest.yml');
  assert.equal(A.kanalDatei('win32', 'arm64'), 'latest.yml');
  assert.equal(A.kanalDatei('darwin', 'arm64'), 'latest-mac.yml');
  assert.equal(A.kanalDatei('linux', 'x64'), 'latest-linux.yml');
  assert.equal(A.kanalDatei('linux', 'arm64'), 'latest-linux-arm64.yml');
  assert.equal(A.kanalDatei('freebsd', 'x64'), null);
});

test('Release-Auswahl (API): höchstes desktop-v*, ohne Entwürfe/Vorabversionen/fremde Tags, nur mit Kanaldatei', () => {
  const liste = [
    release('android-v9.0.0'),                                   // Android-Release (evtl. als „Latest“ markiert)
    release('v3.0.0'),                                           // Server-Release
    release('desktop-v1.3.0', { draft: true }),
    release('desktop-v1.2.5', { prerelease: true }),
    release('desktop-v1.2.0-beta.1'),
    release('desktop-v1.10.0', { assets: ['latest.yml'] }),      // hat keine latest-mac.yml
    release('desktop-v1.2.0'),
    release('desktop-v1.1.0'),
    { tag_name: 'desktop-v5.0.0' },                              // ohne draft/prerelease-Felder → nicht vertrauen
    null, 'kaputt',
  ];
  const mac = A.releaseAusApi(liste, 'latest-mac.yml');
  assert.deepEqual(mac, {
    tag: 'desktop-v1.2.0', version: '1.2.0',
    basis: 'https://github.com/slxt47/agora/releases/download/desktop-v1.2.0/',
    seite: 'https://github.com/slxt47/agora/releases/tag/desktop-v1.2.0',
  });
  assert.equal(A.releaseAusApi(liste, 'latest.yml').version, '1.10.0');   // numerisch, nicht als Text
  assert.equal(A.releaseAusApi([release('android-v1.0.0'), release('desktop-v1.0.0', { assets: ['SHA256SUMS'] })], 'latest.yml'), null);
  assert.equal(A.releaseAusApi({ message: 'API rate limit exceeded' }, 'latest.yml'), null);
});

test('Release-Auswahl (Atom-Rückfall)', () => {
  const eintrag = (tag) => `<entry><id>tag:github.com,2008:Repository/1/${tag}</id>
    <link rel="alternate" type="text/html" href="https://github.com/slxt47/agora/releases/tag/${tag}"/><title>${tag}</title></entry>`;
  const xml = `<?xml version="1.0"?><feed><link type="text/html" rel="alternate" href="https://github.com/slxt47/agora/releases"/>
    ${['v1.0.0', 'android-v2.0.0', 'desktop-v1.9.0', 'desktop-v1.10.0-rc1', 'desktop-v1.10.0', 'desktop-v1.2.0'].map(eintrag).join('\n')}
    <link href="https://github.com/andere/agora/releases/tag/desktop-v9.9.9"/></feed>`;
  const r = A.releaseAusAtom(xml);
  assert.equal(r.tag, 'desktop-v1.10.0');
  assert.equal(r.basis, 'https://github.com/slxt47/agora/releases/download/desktop-v1.10.0/');
  assert.equal(A.releaseAusAtom('<feed></feed>'), null);
  assert.equal(A.releaseAusAtom(null), null);
});

test('Erlaubte Adressen: nur https zu GitHub, lokal nur im Test', () => {
  for (const ok of ['https://api.github.com/repos/slxt47/agora/releases', 'https://github.com/slxt47/agora/releases/download/desktop-v1.0.0/latest.yml',
    'https://release-assets.githubusercontent.com/github-production-release-asset/1/2?x=1', 'https://objects.githubusercontent.com/a']) assert.ok(A.adresseErlaubt(ok), ok);
  for (const nein of ['http://github.com/x', 'https://github.com.evil.example/x', 'https://evilgithubusercontent.com/x', 'https://user:pw@github.com/x',
    'https://github.com:8443/x', 'file:///etc/passwd', 'http://127.0.0.1:8431/latest.yml', 'kein url']) assert.ok(!A.adresseErlaubt(nein), nein);
  assert.ok(A.adresseErlaubt('http://127.0.0.1:8431/latest.yml', { test: true }));
  assert.ok(A.adresseErlaubt('http://localhost:8431/x', { test: true }));
  assert.ok(!A.adresseErlaubt('http://192.168.1.2:8431/x', { test: true }));
  assert.equal(A.testFeedPruefen('http://127.0.0.1:8431/feed?x=1'), 'http://127.0.0.1:8431/feed/');
  assert.equal(A.testFeedPruefen('http://10.0.0.1/'), null);
  assert.equal(A.testFeedPruefen(''), null);
});

const YML = `version: 1.2.0
files:
  - url: Agora-1.2.0-mac-x64.zip
    sha512: ${sha('x64')}
    size: 123652557
    blockMapSize: 130000
  - url: Agora-1.2.0-mac-arm64.zip
    sha512: ${sha('arm64')}
    size: 117833832
  - url: Agora-1.2.0-mac-x64.dmg
    sha512: ${sha('dmg')}
    size: 127167809
path: Agora-1.2.0-mac-x64.zip
sha512: ${sha('x64')}
releaseDate: '2026-12-02T10:00:00.000Z'
`;

test('Update-Metadaten lesen und zip je Architektur wählen', () => {
  const info = A.updateInfoLesen(YML);
  assert.equal(info.version, '1.2.0');
  assert.equal(info.dateien.length, 3);
  assert.deepEqual(A.macDateiWaehlen(info, 'arm64'), { url: 'Agora-1.2.0-mac-arm64.zip', sha512: sha('arm64'), size: 117833832 });
  assert.equal(A.macDateiWaehlen(info, 'x64').url, 'Agora-1.2.0-mac-x64.zip');
  assert.throws(() => A.macDateiWaehlen(info, 'ia32'));
  assert.throws(() => A.macDateiWaehlen({ version: '1.2.0', dateien: info.dateien.filter((d) => !d.url.includes('arm64')) }, 'arm64'));
  assert.throws(() => A.macDateiWaehlen({ version: '1.2.0', dateien: [{ url: 'Agora-1.2.0-mac-arm64.zip', sha512: sha('a') }] }, 'arm64'), /Größe/);
});

test('Update-Metadaten: Unsinn wird abgelehnt', () => {
  const kaputt = [
    YML.replace('version: 1.2.0', 'version: 1.2'),
    YML.replace('version: 1.2.0', 'version: 1.2.0-beta.1'),
    YML.replace('url: Agora-1.2.0-mac-arm64.zip', 'url: ../../etc/passwd'),
    YML.replace('url: Agora-1.2.0-mac-arm64.zip', 'url: https://evil.example/Agora.zip'),
    YML.replace('url: Agora-1.2.0-mac-arm64.zip', 'url: sub/Agora.zip'),
    YML.replace(`sha512: ${sha('arm64')}`, 'sha512: abc'),
    YML.replace('size: 117833832', 'size: -1'),
    'version: 1.2.0\nfiles: []\n',
    '- a\n- b\n',
    '',
    'version: !!js/function "function(){}"\n',
    'x'.repeat(A.MAX_METADATEN + 1),
  ];
  for (const text of kaputt) assert.throws(() => A.updateInfoLesen(text), undefined, text.slice(0, 80));
});

test('sha512: Datei gestreamt, Vergleich nur bei gültigem Format', async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'agora-sha-'));
  try {
    const datei = path.join(ordner, 'paket.zip');
    const inhalt = crypto.randomBytes(300 * 1024);
    fs.writeFileSync(datei, inhalt);
    const ist = await A.sha512Datei(datei);
    assert.equal(ist, crypto.createHash('sha512').update(inhalt).digest('base64'));
    assert.ok(A.sha512Gleich(ist, ist));
    assert.ok(!A.sha512Gleich(sha('anderes'), ist));
    assert.ok(!A.sha512Gleich('', ist));
    assert.ok(!A.sha512Gleich(ist, 'kaputt'));
    await assert.rejects(A.sha512Datei(path.join(ordner, 'fehlt')));
  } finally { fs.rmSync(ordner, { recursive: true, force: true }); }
});

test('Art der Aktualisierung je System und Installation', () => {
  const art = (o) => A.aktualisierungsArt({ verpackt: true, appimage: false, nsisInstalliert: false, ...o });
  assert.equal(art({ plattform: 'win32', nsisInstalliert: true }), 'nsis');
  assert.equal(art({ plattform: 'win32' }), 'hinweis');                     // zip ohne Installer
  assert.equal(art({ plattform: 'linux', appimage: true }), 'appimage');
  assert.equal(art({ plattform: 'linux' }), 'hinweis');                     // deb
  assert.equal(art({ plattform: 'darwin' }), 'mac');
  assert.equal(art({ plattform: 'darwin', verpackt: false }), 'aus');       // npm start
  assert.equal(art({ plattform: 'freebsd' }), 'hinweis');
});

test('macOS: Bundle-Pfad und Selbst-Aktualisierung erlaubt?', () => {
  assert.equal(A.bundleAusExecPath('/Applications/Agora.app/Contents/MacOS/Agora'), '/Applications/Agora.app');
  assert.equal(A.bundleAusExecPath('/Users/a b/Apps/Agora 2.app/Contents/MacOS/Agora'), '/Users/a b/Apps/Agora 2.app');
  for (const nein of ['/usr/bin/agora', 'Agora.app/Contents/MacOS/Agora', '/Applications/Agora/Contents/MacOS/Agora', '', null])
    assert.equal(A.bundleAusExecPath(nein), null, String(nein));
  const ok = { ordnerBeschreibbar: true, bundleBeschreibbar: true };
  assert.deepEqual(A.macSelbstAktualisierbar({ bundle: '/Applications/Agora.app', ...ok }), { ok: true });
  assert.deepEqual(A.macSelbstAktualisierbar({ bundle: '/Users/x/Downloads/Agora.app', ...ok }), { ok: true });
  assert.equal(A.macSelbstAktualisierbar({ bundle: '/private/var/folders/ab/T/AppTranslocation/1234/d/Agora.app', ...ok }).grund, 'translocation');
  assert.equal(A.macSelbstAktualisierbar({ bundle: '/Volumes/Agora 1.1.0-arm64/Agora.app', ...ok }).grund, 'dmg');
  assert.equal(A.macSelbstAktualisierbar({ bundle: '/Applications/Agora.app', ordnerBeschreibbar: false, bundleBeschreibbar: true }).grund, 'schreibschutz');
  assert.equal(A.macSelbstAktualisierbar({ bundle: '/Applications/Agora.app', ordnerBeschreibbar: true, bundleBeschreibbar: false }).grund, 'schreibschutz');
  assert.equal(A.macSelbstAktualisierbar({ bundle: null, ...ok }).grund, 'kein-bundle');
});

test('macOS: neues Bundle prüfen', () => {
  const gut = { signaturOk: true, kennung: 'dev.slxt.agora', version: '1.2.0', archs: 'arm64\n' };
  const soll = { erwartet: '1.2.0', aktuell: '1.1.0', arch: 'arm64' };
  assert.equal(A.bundlePruefen(gut, soll), null);
  assert.equal(A.bundlePruefen({ ...gut, archs: 'x86_64 arm64' }, soll), null);
  assert.equal(A.bundlePruefen({ ...gut, archs: 'x86_64' }, { ...soll, arch: 'x64' }), null);
  assert.match(A.bundlePruefen({ ...gut, signaturOk: false }, soll), /Signatur/);
  assert.match(A.bundlePruefen({ ...gut, kennung: 'com.evil.app' }, soll), /Kennung/);
  assert.match(A.bundlePruefen({ ...gut, version: '1.3.0' }, soll), /Version/);
  assert.match(A.bundlePruefen({ ...gut, version: '' }, soll), /Version/);
  assert.match(A.bundlePruefen({ ...gut, version: '1.1.0' }, { ...soll, erwartet: '1.1.0' }), /nicht neuer/);
  assert.match(A.bundlePruefen({ ...gut, archs: 'x86_64' }, soll), /Architektur/);
  assert.match(A.bundlePruefen({ ...gut, archs: '' }, soll), /Architektur/);
});

test('Meeting erkennen (vor dem Neustart fragen)', () => {
  const h = 'https://agora.slxt.dev';
  assert.ok(A.imMeeting('https://agora.slxt.dev/r/abc-defg-hij', h));
  assert.ok(A.imMeeting('https://agora.slxt.dev/r/abc-defg-hij#k=xyz', h));
  assert.ok(!A.imMeeting('https://agora.slxt.dev/', h));
  assert.ok(!A.imMeeting('https://agora.slxt.dev/konto', h));
  assert.ok(!A.imMeeting('https://andere.example/r/abc-defg-hij', h));
  assert.ok(!A.imMeeting('', h));
});

test('Start-Auswertung: Update geklappt, fehlgeschlagen, nichts anstehend', () => {
  const ausstehend = { von: '1.1.0', auf: '1.2.0', zeit: 'x' };
  let r = A.startAuswerten({ ausstehend }, '1.2.0');
  assert.equal(r.meldung, 'ok');
  assert.deepEqual(r.status, { zuletzt: { version: '1.2.0', ergebnis: 'ok' } });
  r = A.startAuswerten({ ausstehend, fehlgeschlagen: '1.2.0' }, '1.2.0');
  assert.equal(r.status.fehlgeschlagen, undefined);
  r = A.startAuswerten({ ausstehend }, '1.1.0');
  assert.equal(r.meldung, 'fehler');
  assert.equal(r.status.fehlgeschlagen, '1.2.0');
  assert.equal(r.status.ausstehend, undefined);
  r = A.startAuswerten({ zuletzt: { version: '1.1.0', ergebnis: 'ok' } }, '1.2.0');
  assert.equal(r.meldung, null);
  assert.deepEqual(A.startAuswerten(null, '1.2.0'), { status: {}, meldung: null, version: null });
  assert.deepEqual(A.startAuswerten({ ausstehend: { auf: 'kaputt' } }, '1.2.0').meldung, null);
});

test('macOS-Hilfsskript: Argumente nur als absolute Pfade', () => {
  const o = { pid: 4242, ziel: '/Applications/Agora.app', neu: '/Applications/.Agora-Aktualisierung-x/neu/Agora.app', ablage: '/Applications/.Agora-Aktualisierung-x', neustart: true, log: '/tmp/l' };
  const args = A.macHelferArgumente(o);
  assert.deepEqual(args.slice(0, 3), ['-c', A.MAC_HELFER, 'agora-aktualisierung']);
  assert.deepEqual(args.slice(3), ['4242', o.ziel, o.neu, o.ablage, '1', '/tmp/l', '/usr/bin/open']);
  assert.ok(!A.MAC_HELFER.includes('${'), 'keine Werte im Skripttext');
  assert.throws(() => A.macHelferArgumente({ ...o, ziel: 'Agora.app' }));
  assert.throws(() => A.macHelferArgumente({ ...o, neu: '/a\0b' }));
  assert.throws(() => A.macHelferArgumente({ ...o, pid: 1 }));
});

// Das Hilfsskript selbst mit /bin/sh (macOS und Linux; unter Windows übersprungen)
const OHNE_SH = process.platform === 'win32';

function aufbau() {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'agora-helfer-'));
  const programme = path.join(ordner, 'Programme $(touch boese) `x` ; "q"');   // Sonderzeichen: nichts darf ausgeführt werden
  fs.mkdirSync(programme);
  const ziel = path.join(programme, 'Agora.app');
  fs.mkdirSync(path.join(ziel, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(ziel, 'Contents', 'version'), 'alt');
  const ablage = fs.mkdtempSync(path.join(programme, A.AUSTAUSCH_PRAEFIX));
  const neu = path.join(ablage, 'neu', 'Agora.app');
  fs.mkdirSync(path.join(neu, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(neu, 'Contents', 'version'), 'neu');
  const log = path.join(ordner, 'aktualisierung.log');
  const geoeffnet = path.join(ordner, 'geoeffnet');
  const oeffner = path.join(ordner, 'oeffner.sh');
  fs.writeFileSync(oeffner, `#!/bin/sh\nprintf '%s' "$1" > '${geoeffnet}'\n`, { mode: 0o755 });
  return { ordner, programme, ziel, ablage, neu, log, geoeffnet, oeffner };
}

function helfer(a, { pid, neustart = true } = {}) {
  const r = spawnSync('/bin/sh', A.macHelferArgumente({ pid, ziel: a.ziel, neu: a.neu, ablage: a.ablage, neustart, log: a.log, oeffner: a.oeffner }), { encoding: 'utf8', timeout: 30000 });
  return r.status;
}

test('macOS-Hilfsskript: wartet auf das Ende, tauscht aus, startet neu, räumt auf', { skip: OHNE_SH }, async () => {
  const a = aufbau();
  try {
    // „App“, die sich nach 1 s beendet; das Skript läuft asynchron, damit dieser Prozess das Kind abräumt
    // (sonst bliebe es als Zombie stehen und kill -0 sähe es weiter)
    const app = spawn('sleep', ['1']);
    const beginn = Date.now();
    const skript = spawn('/bin/sh', A.macHelferArgumente({ pid: app.pid, ziel: a.ziel, neu: a.neu, ablage: a.ablage, neustart: true, log: a.log, oeffner: a.oeffner }));
    const code = await new Promise((fertig) => skript.on('exit', fertig));
    assert.equal(code, 0);
    assert.ok(Date.now() - beginn >= 700, 'hat auf das Ende gewartet');
    assert.equal(fs.readFileSync(path.join(a.ziel, 'Contents', 'version'), 'utf8'), 'neu');
    assert.ok(!fs.existsSync(a.ablage), 'Arbeitsordner entfernt');
    assert.equal(fs.readFileSync(a.geoeffnet, 'utf8'), a.ziel);
    assert.match(fs.readFileSync(a.log, 'utf8'), /ok: neue Version eingesetzt/);
    assert.ok(!fs.existsSync(path.join(a.ordner, 'boese')) && !fs.existsSync('boese'), 'keine Einschleusung über Pfade');
  } finally { fs.rmSync(a.ordner, { recursive: true, force: true }); }
});

test('macOS-Hilfsskript: ohne Neustart; fehlt das neue Bundle, bleibt das alte', { skip: OHNE_SH }, () => {
  const a = aufbau();
  try {
    const fertig = spawnSync('true').pid;              // längst beendet
    fs.rmSync(path.dirname(a.neu), { recursive: true });
    assert.equal(helfer(a, { pid: fertig, neustart: false }), 1);
    assert.equal(fs.readFileSync(path.join(a.ziel, 'Contents', 'version'), 'utf8'), 'alt');
    assert.ok(!fs.existsSync(a.ablage));
    assert.ok(!fs.existsSync(a.geoeffnet));
    assert.match(fs.readFileSync(a.log, 'utf8'), /neues Bundle fehlt/);
  } finally { fs.rmSync(a.ordner, { recursive: true, force: true }); }
});

test('macOS-Hilfsskript: scheitert das Einsetzen, kommt das alte Bundle zurück', { skip: OHNE_SH || process.getuid?.() === 0 }, () => {
  const a = aufbau();
  const neuOrdner = path.dirname(a.neu);
  try {
    fs.chmodSync(neuOrdner, 0o555);                    // neues Bundle lässt sich nicht herausbewegen
    assert.equal(helfer(a, { pid: spawnSync('true').pid, neustart: true }), 0);
    assert.equal(fs.readFileSync(path.join(a.ziel, 'Contents', 'version'), 'utf8'), 'alt');
    assert.match(fs.readFileSync(a.log, 'utf8'), /alte Version wird wiederhergestellt/);
  } finally {
    try { fs.chmodSync(neuOrdner, 0o755); } catch { /* schon weg */ }
    fs.rmSync(a.ordner, { recursive: true, force: true });
  }
});
