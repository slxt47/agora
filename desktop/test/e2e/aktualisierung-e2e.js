// Update-E2E-Test der gebauten App (CI: .github/workflows/desktop.yml, gleich nach dem Bauen).
// Eine eigens gebaute ältere Version (0.0.1) startet mit dem Test-Haken (AGORA_DESKTOP_TEST=1 + AGORA_DESKTOP_UPDATE_*)
// gegen einen lokalen Feed (test/e2e/feed.js) mit den frisch gebauten Paketen aus dist/ (latest*.yml, zip/exe/AppImage)
// und muss sich selbst auf die neue Version bringen – genau so, wie sie es später mit dem GitHub-Release tut.
// Aufruf: node test/e2e/aktualisierung-e2e.js --alt-ordner <Ausgabeordner der alten Version> [--dist dist]
// (oder --alt <Paket>; ohne --alt sucht das Skript im Ordner mac*/Agora.app, Agora-*.exe bzw. Agora-*.AppImage)
//   macOS:   alte Agora.app (electron-builder --mac dir)
//            Szenarien: manipulierte Prüfsumme (abgelehnt), schreibgeschützter Ordner (nur Hinweis), Update beim
//            Beenden, Update mit Neustart (neues Bundle startet und meldet den Erfolg)
//   Windows: alter Installer (--win nsis) samt win-unpacked
//            zip-Fassung (win-unpacked: nur Hinweis), dann still installieren, Update mit Neustart
//   Linux:   altes AppImage, unter xvfb-run
//            entpackt (wie deb: nur Hinweis), dann AppImage-Update mit Neustart (ohne FUSE: APPIMAGE_EXTRACT_AND_RUN)
// Ergebnis: Tabelle auf stdout (und in $GITHUB_STEP_SUMMARY), Exit 0/1.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const yaml = require('js-yaml');
const { feedStarten } = require('./feed');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const DIST = path.resolve(args.dist || 'dist');
const ALT_ORDNER = args['alt-ordner'] ? path.resolve(args['alt-ordner']) : null;
const ALT = args.alt ? path.resolve(args.alt) : altFinden();
const NEU = require('../../package.json').version;
const T = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'agora-update-e2e-'));
const ZEILEN = [];

function altFinden() {
  if (!ALT_ORDNER || !fs.existsSync(ALT_ORDNER)) return null;
  const namen = fs.readdirSync(ALT_ORDNER);
  if (process.platform === 'darwin') {
    const d = namen.find((n) => n.startsWith('mac') && fs.existsSync(path.join(ALT_ORDNER, n, 'Agora.app')));
    return d ? path.join(ALT_ORDNER, d, 'Agora.app') : null;
  }
  const endung = process.platform === 'win32' ? '.exe' : '.AppImage';
  const n = namen.find((x) => /^Agora-\d+\.\d+\.\d+-/.test(x) && x.endsWith(endung));
  return n ? path.join(ALT_ORDNER, n) : null;
}

const schlafen = (ms) => new Promise((r) => setTimeout(r, ms));
function pruefe(bedingung, text) { if (!bedingung) throw new Error(text); }
async function warten(fn, sekunden, text) {
  const ende = Date.now() + sekunden * 1000;
  while (Date.now() < ende) {
    try { const w = await fn(); if (w) return w; } catch { /* noch nicht */ }
    await schlafen(500);
  }
  throw new Error(`Zeitüberschreitung (${sekunden} s): ${text}`);
}
function protokoll(datei) {
  try {
    return fs.readFileSync(datei, 'utf8').split('\n').filter(Boolean).map((z) => { try { return JSON.parse(z); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}
const ereignisse = (datei) => protokoll(datei).map((e) => `${e.app}:${e.ereignis}${e.grund ? `(${e.grund})` : ''}`).join(' → ');

function umgebung(feed, protokollDatei, modus, extra = {}) {
  const env = { ...process.env, AGORA_DESKTOP_TEST: '1', AGORA_DESKTOP_UPDATE_TEST: modus, AGORA_DESKTOP_UPDATE_FEED: feed.url,
    AGORA_DESKTOP_UPDATE_PROTOKOLL: protokollDatei, AGORA_ADRESSE: feed.url, ...extra };
  delete env.APPIMAGE;
  return env;
}

/** App starten, Ausgabe in eine Datei; → { kind, ende: Promise<Exit-Code> } */
function starten(programm, argumente, env, logDatei) {
  const log = fs.openSync(logDatei, 'a');
  const kind = spawn(programm, argumente, { env, stdio: ['ignore', log, log] });
  const ende = new Promise((fertig) => {
    kind.on('exit', (code, signal) => fertig(code ?? (signal ? 128 : 1)));
    kind.on('error', (e) => { fs.appendFileSync(logDatei, `Startfehler: ${e.message}\n`); fertig(127); });
  });
  return { kind, ende };
}
async function mitZeitlimit(promise, sekunden, text) {
  let t;
  try { return await Promise.race([promise, new Promise((_, f) => { t = setTimeout(() => f(new Error(`Zeitüberschreitung (${sekunden} s): ${text}`)), sekunden * 1000); })]); } finally { clearTimeout(t); }
}

/** Feed-Anfragen: keine Kennung im Kopf (x-user-staging-id), sonst nichts Besonderes. */
function feedPruefen(feed) {
  for (const a of feed.anfragen) pruefe(!('x-user-staging-id' in a.kopf), `Anfrage ${a.pfad} trägt x-user-staging-id`);
  return feed.anfragen.map((a) => `${a.methode} ${a.pfad}${a.range ? ' [Range]' : ''} → ${a.status}`);
}

async function szenario(name, fn) {
  const beginn = Date.now();
  try {
    const notiz = await fn();
    ZEILEN.push(`| ${name} | ok | ${notiz || ''} | ${Math.round((Date.now() - beginn) / 1000)} s |`);
    console.log(`✓ ${name}${notiz ? ` – ${notiz}` : ''}`);
  } catch (e) {
    ZEILEN.push(`| ${name} | **FEHLER** | ${String(e.message).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 300)} | ${Math.round((Date.now() - beginn) / 1000)} s |`);
    console.log(`✗ ${name}: ${e.stack || e}`);
    for (const f of fs.readdirSync(T)) {
      if (/\.(log|jsonl)$/.test(f)) console.log(`--- ${f}\n${fs.readFileSync(path.join(T, f), 'utf8').slice(-6000)}`);
    }
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------- macOS
const MAC_PROFIL = path.join(os.homedir(), 'Library', 'Application Support', 'Agora');
const plistWert = (bundle, schluessel) => execFileSync('/usr/bin/plutil', ['-extract', schluessel, 'raw', '-o', '-', path.join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' }).trim();
function prozesseAus(bundle) {
  const exe = path.join(bundle, 'Contents', 'MacOS') + path.sep;
  return execFileSync('/bin/ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).split('\n')
    .map((z) => /^\s*(\d+)\s+(.*)$/.exec(z)).filter((m) => m && m[2].startsWith(exe)).map((m) => Number(m[1]));
}
const reste = (ordner) => fs.readdirSync(ordner).filter((n) => n.startsWith('.Agora-Aktualisierung-'));

/** Endet eine App nicht: Prozesse und Stapel des Hauptprozesses zeigen (sample), dann alles aus dem Bundle beenden. */
function macHaengerZeigen(bundle, pid) {
  try {
    const ps = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,stat=,etime=,command='], { encoding: 'utf8' });
    console.log(`--- Prozesse (Agora, Schlüsselbund-Dialoge)\n${ps.split('\n').filter((z) => /Agora|SecurityAgent|UserNotificationCenter|coreauthd/.test(z)).join('\n')}`);
    const datei = path.join(T, `sample-${pid}.txt`);
    spawnSync('/usr/bin/sample', [String(pid), '2', '-file', datei], { encoding: 'utf8', timeout: 60000 });
    if (fs.existsSync(datei)) {
      const zeilen = fs.readFileSync(datei, 'utf8').split('\n');
      const treffer = zeilen.filter((z) => /Keychain|SecKeychain|OSCrypt|Cookie|SecurityAgent|Shutdown|Terminate|terminate|WaitableEvent|ConditionVariable/.test(z));
      console.log(`--- sample ${pid}: ${treffer.length} auffällige Zeilen\n${treffer.slice(0, 80).map((z) => z.slice(0, 220)).join('\n')}`);
      console.log(`--- sample ${pid} (Anfang)\n${zeilen.slice(0, 60).map((z) => z.slice(0, 220)).join('\n')}`);
    }
  } catch (e) { console.log(`Diagnose: ${e.message}`); }
  spawnSync('/usr/bin/pkill', ['-9', '-f', path.join(bundle, 'Contents')]);
}

async function mac() {
  const ALT_VERSION = plistWert(ALT, 'CFBundleShortVersionString');
  const arch = process.arch;
  console.log(`macOS ${arch}: ${ALT_VERSION} → ${NEU} (${ALT})`);
  const statusDatei = path.join(MAC_PROFIL, 'aktualisierung.json');
  const helferLog = path.join(MAC_PROFIL, 'aktualisierung.log');

  async function lauf(name, modus, { feedOrdner = [DIST], vorher = null } = {}) {
    const programme = path.join(T, `Programme-${name}`);
    fs.mkdirSync(programme);
    const bundle = path.join(programme, 'Agora.app');
    execFileSync('/usr/bin/ditto', [ALT, bundle]);
    fs.rmSync(statusDatei, { force: true });
    fs.rmSync(helferLog, { force: true });
    const feed = await feedStarten({ ordner: feedOrdner });
    if (vorher) vorher(programme);
    const p = path.join(T, `protokoll-${name}.jsonl`);
    const app = starten(path.join(bundle, 'Contents', 'MacOS', 'Agora'), [], umgebung(feed, p, modus), path.join(T, `app-${name}.log`));
    try {
      const code = await mitZeitlimit(app.ende, 150, `alte App (${name}) endet`);
      return { programme, bundle, feed, p, code };
    } catch (e) {
      macHaengerZeigen(bundle, app.kind.pid);
      await feed.schliessen();
      throw e;
    }
  }

  await szenario('macOS: manipulierte Prüfsumme wird abgelehnt', async () => {
    const yml = yaml.load(fs.readFileSync(path.join(DIST, 'latest-mac.yml'), 'utf8'));
    const ziel = yml.files.find((f) => f.url.endsWith(`-mac-${arch}.zip`));
    pruefe(ziel, `latest-mac.yml nennt keine zip für ${arch}`);
    ziel.sha512 = require('node:crypto').createHash('sha512').update('manipuliert').digest('base64');
    const ordner = path.join(T, 'feed-manipuliert');
    fs.mkdirSync(ordner);
    fs.writeFileSync(path.join(ordner, 'latest-mac.yml'), yaml.dump(yml));
    const r = await lauf('manipuliert', 'neustart', { feedOrdner: [ordner, DIST] });
    await r.feed.schliessen();
    const fehler = protokoll(r.p).find((e) => e.ereignis === 'fehler');
    pruefe(r.code === 2 && fehler && /Prüfsumme/.test(fehler.meldung), `erwartet: Fehler „Prüfsumme“, Exit 2 – war Exit ${r.code}, ${ereignisse(r.p)}`);
    pruefe(plistWert(r.bundle, 'CFBundleShortVersionString') === ALT_VERSION, 'Bundle wurde trotzdem verändert');
    pruefe(reste(r.programme).length === 0, `Reste: ${reste(r.programme)}`);
    feedPruefen(r.feed);
    return ereignisse(r.p);
  });

  await szenario('macOS: schreibgeschützter Ordner → nur Hinweis', async () => {
    const r = await lauf('schreibschutz', 'neustart', { vorher: (ordner) => fs.chmodSync(ordner, 0o555) });
    fs.chmodSync(r.programme, 0o755);
    await r.feed.schliessen();
    const h = protokoll(r.p).find((e) => e.ereignis === 'hinweis');
    pruefe(r.code === 0 && h && h.grund === 'schreibschutz' && h.version === NEU, `erwartet: Hinweis „schreibschutz“ – ${ereignisse(r.p)}`);
    pruefe(!r.feed.anfragen.some((a) => a.pfad.endsWith('.zip')), 'zip wurde trotzdem geladen');
    return ereignisse(r.p);
  });

  await szenario('macOS: Update beim Beenden', async () => {
    const r = await lauf('beenden', 'beenden');
    await r.feed.schliessen();
    pruefe(r.code === 0, `Exit ${r.code} – ${ereignisse(r.p)}`);
    pruefe(protokoll(r.p).some((e) => e.ereignis === 'installation' && e.neustart === false), `keine Installation – ${ereignisse(r.p)}`);
    await warten(() => plistWert(r.bundle, 'CFBundleShortVersionString') === NEU, 90, `Bundle hat Version ${NEU}`);
    await warten(() => reste(r.programme).length === 0, 30, 'Arbeitsordner entfernt');
    pruefe(/ok: neue Version eingesetzt/.test(fs.readFileSync(helferLog, 'utf8')), 'Hilfsskript meldet kein ok');
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', r.bundle]);
    await schlafen(3000);
    pruefe(prozesseAus(r.bundle).length === 0, 'ohne Neustart darf keine App laufen');
    feedPruefen(r.feed);
    return `${ereignisse(r.p)}; Bundle ${NEU}, Signatur ok, kein Neustart`;
  });

  await szenario('macOS: Update mit Neustart', async () => {
    const r = await lauf('neustart', 'neustart');
    await r.feed.schliessen();
    pruefe(r.code === 0, `Exit ${r.code} – ${ereignisse(r.p)}`);
    await warten(() => plistWert(r.bundle, 'CFBundleShortVersionString') === NEU, 90, `Bundle hat Version ${NEU}`);
    // Beweis für den Neustart: die neue Version (über `open` gestartet, Standardprofil) wertet beim Start
    // aktualisierung.json aus und schreibt den Erfolg. Ob sie danach noch läuft, hängt vom Testlauf ab (mit dem
    // Test-Haken prüft sie gegen den geschlossenen Feed und endet) – darum hier nicht geprüft.
    const status = await warten(() => { const s = JSON.parse(fs.readFileSync(statusDatei, 'utf8')); return s.zuletzt?.ergebnis === 'ok' && s.zuletzt.version === NEU && s; }, 90, 'neue App meldet Erfolg');
    const gesehen = prozesseAus(r.bundle).length > 0;
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', r.bundle]);
    pruefe(reste(r.programme).length === 0, `Reste: ${reste(r.programme)}`);
    spawnSync('/usr/bin/pkill', ['-9', '-f', path.join(r.bundle, 'Contents')]);
    feedPruefen(r.feed);
    return `${ereignisse(r.p)}; Bundle ${NEU} gestartet${gesehen ? ' (läuft)' : ''}, Status ${JSON.stringify(status.zuletzt)}`;
  });
}

// ---------------------------------------------------------------- Windows
function exeVersion(exe) {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', '(Get-Item -LiteralPath $env:AGORA_EXE).VersionInfo.ProductVersion'],
    { env: { ...process.env, AGORA_EXE: exe }, encoding: 'utf8' });
  return String(r.stdout || '').trim();
}

async function windows() {
  const ALT_VERSION = /Agora-(\d+\.\d+\.\d+)-/.exec(path.basename(ALT))?.[1];
  console.log(`Windows ${process.arch}: ${ALT_VERSION} → ${NEU} (${ALT})`);
  const altOrdner = ALT_ORDNER || path.dirname(ALT);

  await szenario('Windows: zip-Fassung → nur Hinweis', async () => {
    const exe = path.join(altOrdner, 'win-unpacked', 'Agora.exe');
    pruefe(fs.existsSync(exe), `${exe} fehlt`);
    const feed = await feedStarten({ ordner: [DIST] });
    const p = path.join(T, 'protokoll-zip.jsonl');
    const app = starten(exe, [], umgebung(feed, p, 'neustart', { AGORA_DESKTOP_PROFIL: path.join(T, 'profil-zip') }), path.join(T, 'app-zip.log'));
    const code = await mitZeitlimit(app.ende, 180, 'zip-Fassung endet');
    await feed.schliessen();
    const h = protokoll(p).find((e) => e.ereignis === 'hinweis');
    pruefe(code === 0 && h && h.grund === 'zip' && h.version === NEU, `erwartet: Hinweis „zip“ – Exit ${code}, ${ereignisse(p)}`);
    pruefe(!feed.anfragen.some((a) => a.pfad.endsWith('.exe')), 'Installer wurde trotzdem geladen');
    return ereignisse(p);
  });

  await szenario('Windows: Installer-Update mit Neustart', async () => {
    const r = spawnSync(ALT, ['/S'], { timeout: 300000 });
    pruefe(r.status === 0, `stille Installation der alten Version: Exit ${r.status} ${r.error || ''}`);
    const programme = path.join(process.env.LOCALAPPDATA, 'Programs');
    const exe = await warten(() => fs.readdirSync(programme).map((d) => path.join(programme, d, 'Agora.exe'))
      .find((p) => fs.existsSync(p) && fs.existsSync(path.join(path.dirname(p), 'Uninstall Agora.exe'))), 60, 'installierte Agora.exe');
    pruefe(exeVersion(exe).startsWith(ALT_VERSION), `installiert ist ${exeVersion(exe)}, erwartet ${ALT_VERSION}`);
    const feed = await feedStarten({ ordner: [DIST, altOrdner] });     // altOrdner: alte .blockmap (differentieller Download)
    const p = path.join(T, 'protokoll-nsis.jsonl');
    // Profil: das normale (%APPDATA%\Agora) – der Installer startet die neue Version über die Verknüpfung
    // (ExecShellAsUser), also ohne unsere Umgebung; sie wertet dort aus, ob das Update geklappt hat
    const statusDatei = path.join(process.env.APPDATA, 'Agora', 'aktualisierung.json');
    fs.rmSync(statusDatei, { force: true });
    const app = starten(exe, [], umgebung(feed, p, 'neustart'), path.join(T, 'app-nsis.log'));
    const code = await mitZeitlimit(app.ende, 300, 'alte App endet');
    pruefe(protokoll(p).some((e) => e.ereignis === 'bereit' && e.version === NEU), `nicht bereit – Exit ${code}, ${ereignisse(p)}`);
    await warten(() => exeVersion(exe).startsWith(NEU), 180, `Agora.exe hat Version ${NEU}`);
    const status = await warten(() => {
      const s = JSON.parse(fs.readFileSync(statusDatei, 'utf8'));
      return s.zuletzt?.ergebnis === 'ok' && s.zuletzt.version === NEU && s;
    }, 180, 'neue Version startet und meldet Erfolg');
    // läuft sie (Start über die Verknüpfung) oder hat sie mit geerbter Testumgebung „aktuell“ gemeldet und geendet?
    await schlafen(5000);
    const laeuft = /Agora\.exe/i.test(spawnSync('tasklist', ['/FI', 'IMAGENAME eq Agora.exe'], { encoding: 'utf8' }).stdout || '');
    const geprueft = protokoll(p).some((e) => e.app === NEU && e.ereignis === 'aktuell');
    pruefe(laeuft || geprueft, 'neue Version läuft nicht');
    await feed.schliessen();
    const anfragen = feedPruefen(feed);
    const exeAnfragen = feed.anfragen.filter((a) => a.pfad.endsWith('.exe'));
    pruefe(exeAnfragen.length > 0 && exeAnfragen.every((a) => a.pfad === `/Agora-${NEU}-win-${process.arch}.exe`),
      `geladen werden sollte nur der ${process.arch}-Installer: ${exeAnfragen.map((a) => a.pfad)}`);
    const differentiell = feed.anfragen.some((a) => a.range && a.pfad.endsWith('.exe'));
    spawnSync('taskkill', ['/IM', 'Agora.exe', '/F', '/T']);
    console.log(anfragen.join('\n'));
    return `${ereignisse(p)}; ${exe} → ${NEU}, ${laeuft ? 'läuft' : 'prüfte und endete'}, Status ${JSON.stringify(status.zuletzt)}; ${differentiell ? 'differentiell (Range)' : 'voller Download'}`;
  });
}

// ---------------------------------------------------------------- Linux (AppImage)
async function linux() {
  const ALT_VERSION = /Agora-(\d+\.\d+\.\d+)-/.exec(path.basename(ALT))?.[1];
  console.log(`Linux ${process.arch}: ${ALT_VERSION} → ${NEU} (${ALT})`);
  const programme = path.join(T, 'Programme');
  fs.mkdirSync(programme);
  const altDatei = path.join(programme, path.basename(ALT));
  fs.copyFileSync(ALT, altDatei);
  fs.chmodSync(altDatei, 0o755);
  const extra = { APPIMAGE_EXTRACT_AND_RUN: '1' };              // ohne FUSE (Container, Runner)

  await szenario('Linux: entpackt (wie deb) → nur Hinweis', async () => {
    const r = spawnSync(altDatei, ['--appimage-extract'], { cwd: T, encoding: 'utf8' });
    pruefe(r.status === 0, `--appimage-extract: Exit ${r.status} ${r.stderr}`);
    const feed = await feedStarten({ ordner: [DIST] });
    const p = path.join(T, 'protokoll-entpackt.jsonl');
    const app = starten(path.join(T, 'squashfs-root', 'agora'), ['--no-sandbox'], umgebung(feed, p, 'neustart', { AGORA_DESKTOP_PROFIL: path.join(T, 'profil-entpackt') }), path.join(T, 'app-entpackt.log'));
    const code = await mitZeitlimit(app.ende, 180, 'entpackte App endet');
    await feed.schliessen();
    const h = protokoll(p).find((e) => e.ereignis === 'hinweis');
    pruefe(code === 0 && h && h.grund === 'paket' && h.version === NEU, `erwartet: Hinweis „paket“ – Exit ${code}, ${ereignisse(p)}`);
    fs.rmSync(path.join(T, 'squashfs-root'), { recursive: true, force: true });
    return ereignisse(p);
  });

  await szenario('Linux: AppImage-Update mit Neustart', async () => {
    const feed = await feedStarten({ ordner: [DIST] });
    const p = path.join(T, 'protokoll-appimage.jsonl');
    const profil = path.join(T, 'profil-appimage');
    const app = starten(altDatei, [], umgebung(feed, p, 'neustart', { AGORA_DESKTOP_PROFIL: profil, ...extra }), path.join(T, 'app-appimage.log'));
    const code = await mitZeitlimit(app.ende, 300, 'alte App endet');
    pruefe(protokoll(p).some((e) => e.ereignis === 'bereit' && e.version === NEU), `nicht bereit – Exit ${code}, ${ereignisse(p)}`);
    await warten(() => protokoll(p).some((e) => e.app === NEU && e.ereignis === 'aktuell'), 300, `Version ${NEU} meldet „aktuell“`);
    const dateien = fs.readdirSync(programme);
    pruefe(dateien.length === 1 && dateien[0].includes(`-${NEU}-`) && dateien[0].endsWith('.AppImage'), `im Ordner: ${dateien}`);
    pruefe((fs.statSync(path.join(programme, dateien[0])).mode & 0o111) !== 0, 'neues AppImage ist nicht ausführbar');
    const status = JSON.parse(fs.readFileSync(path.join(profil, 'aktualisierung.json'), 'utf8'));
    pruefe(status.zuletzt?.ergebnis === 'ok' && status.zuletzt.version === NEU, `Status ${JSON.stringify(status)}`);
    await feed.schliessen();
    const anfragen = feedPruefen(feed);
    console.log(anfragen.join('\n'));
    const differentiell = feed.anfragen.some((a) => a.range && a.pfad.endsWith('.AppImage'));
    return `${ereignisse(p)}; ${dateien[0]}; ${differentiell ? 'differentiell (Range)' : 'voller Download'}`;
  });
}

(async () => {
  pruefe(ALT && fs.existsSync(ALT), `alte Version nicht gefunden (--alt oder --alt-ordner ${ALT_ORDNER || ''})`);
  pruefe(fs.existsSync(DIST), `${DIST} fehlt`);
  if (process.platform === 'darwin') await mac();
  else if (process.platform === 'win32') await windows();
  else await linux();
  const tabelle = [`### Update-E2E (${process.platform} ${process.arch}, → ${NEU})`, '', '| Szenario | Ergebnis | Ablauf | Dauer |', '|---|---|---|---|', ...ZEILEN].join('\n');
  console.log(`\n${tabelle}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${tabelle}\n`);
})().catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => process.exit(process.exitCode || 0));     // offene Feeds/Kinder nach einem Fehler halten sonst den Prozess
