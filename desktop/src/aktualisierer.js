// Automatische Updates im Hauptprozess (Regeln in aktualisierung.js, Beschreibung in docs/DESKTOP.md).
//   Windows-Installation (NSIS) und Linux-AppImage: electron-updater mit generischem Feed auf das passende Release.
//   macOS: eigener Updater – Squirrel.Mac (MacUpdater) verlangt eine gleichbleibende Signatur, die ad-hoc nicht hat:
//     zip laden, sha512 prüfen, mit ditto neben dem Bundle entpacken, neues Bundle prüfen, beim Beenden per Hilfsskript
//     austauschen (altes bleibt bis zum Erfolg erhalten).
//   deb-Paket, Windows-zip, App im DMG oder ohne Schreibrecht: nur Hinweis „neue Version verfügbar“ mit Link.
// Erste Prüfung 30 s nach dem Start, dann alle 6 h; Laden im Hintergrund; installiert wird beim Beenden oder per
// „Jetzt neu starten“. Hintergrund-Prüfungen zeigen nie Fehlerdialoge (nur Log). Netz nur zu GitHub (api.github.com,
// github.com, *.githubusercontent.com), eigene Sitzung ohne Cookies, keine Kennung.
// Test-Haken (nur mit AGORA_DESKTOP_TEST=1): AGORA_DESKTOP_UPDATE_TEST=neustart|beenden schaltet den Updater im
// Testlauf ein (erste Prüfung nach 1 s, danach automatisch installieren), AGORA_DESKTOP_UPDATE_FEED=<url> statt
// GitHub (http nur 127.0.0.1/localhost), AGORA_DESKTOP_UPDATE_PROTOKOLL=<datei> sammelt die Ereignisse als JSON-Zeilen.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { app, dialog, net, Notification, session, shell } = require('electron');
const A = require('./aktualisierung');
const { einstellungSetzen } = require('./konfig');

const ERSTE_PRUEFUNG_MS = 30 * 1000;
const ABSTAND_MS = 6 * 60 * 60 * 1000;
const LEERLAUF_MS = 60 * 1000;                 // Download abbrechen, wenn so lange nichts kommt
const RESTE_ALTER_MS = 10 * 60 * 1000;         // macOS: liegengebliebene Arbeitsordner erst nach 10 min löschen
const ICON = path.join(__dirname, 'icon.png');

const HINWEISE = {
  paket: 'Diese Installation (z. B. deb-Paket) aktualisiert sich nicht selbst – bitte die neue Version von der Download-Seite installieren.',
  zip: 'Die zip-Fassung aktualisiert sich nicht selbst – bitte die neue Version von der Download-Seite holen. Mit dem Installer (…-win.exe) aktualisiert sich Agora künftig selbst.',
  dmg: 'Agora läuft nicht aus dem Programme-Ordner (z. B. direkt aus dem DMG). Agora in den Programme-Ordner ziehen und von dort starten – dann aktualisiert es sich selbst.',
  schreibschutz: 'Agora darf sich an seinem Ort nicht selbst ersetzen (kein Schreibrecht). Agora in den Programme-Ordner ziehen und von dort starten – oder die neue Version von Hand installieren.',
  fehlgeschlagen: 'Die automatische Installation hat beim letzten Mal nicht geklappt – bitte die neue Version von Hand installieren.',
};
HINWEISE.translocation = HINWEISE.dmg;
HINWEISE['kein-bundle'] = HINWEISE.dmg;

/**
 * @param {object} o
 * @param {object} o.konfig            geladene Einstellungen (automatischAktualisieren, datei, herkunft)
 * @param {() => Electron.BrowserWindow|null} o.hauptfenster
 * @param {() => void} o.beiAenderung   Tray-Menü neu bauen
 * @param {boolean} o.TEST
 */
function einrichten({ konfig, hauptfenster, beiAenderung, TEST }) {
  const updateTest = TEST ? (process.env.AGORA_DESKTOP_UPDATE_TEST || '') : '';
  const testFeed = updateTest ? A.testFeedPruefen(process.env.AGORA_DESKTOP_UPDATE_FEED) : null;
  const protokoll = updateTest ? (process.env.AGORA_DESKTOP_UPDATE_PROTOKOLL || '') : '';
  const aktuell = app.getVersion();
  const kanal = A.kanalDatei(process.platform, process.arch);
  const statusDatei = path.join(app.getPath('userData'), 'aktualisierung.json');
  let art = A.aktualisierungsArt({
    plattform: process.platform,
    verpackt: app.isPackaged,
    appimage: Boolean(process.env.APPIMAGE),
    nsisInstalliert: process.platform === 'win32' && fs.existsSync(path.join(path.dirname(process.execPath), 'Uninstall Agora.exe')),
  });
  if ((TEST && !updateTest) || !kanal) art = 'aus';      // Smoke-Tests: kein Updater, kein Netz

  let z = { art: 'ruhe' };          // ruhe | suche | laedt {version} | verfuegbar {version} | bereit {version} | hinweis {version, seite, grund}
  let pruefungLaeuft = false, timer = null, intervall = null, updater = null, mac = null;
  let neustartGewuenscht = false, installGestartet = false, benachrichtigung = null;
  const hinweisGemeldet = new Set();

  const log = (...t) => console.log('Agora-Update:', ...t);
  function ereignis(name, daten = {}) {
    if (!updateTest) return;
    const zeile = JSON.stringify({ ereignis: name, app: aktuell, art, ...daten });
    console.log('AGORA_UPDATE', zeile);
    if (protokoll) { try { fs.appendFileSync(protokoll, zeile + '\n'); } catch { /* egal */ } }
  }
  // Testlauf: nach einem Endzustand beenden (die nächste Version prüft im Windows-/Linux-Test noch einmal und endet hier)
  const testEnde = (code) => { if (updateTest) setTimeout(() => app.exit(code), 300); };
  const melden = () => { try { beiAenderung(); } catch { /* Tray fehlt */ } };

  // ---------- Zustand zwischen zwei Starts (<userData>/aktualisierung.json) ----------
  function statusLesen() {
    try {
      const s = JSON.parse(fs.readFileSync(statusDatei, 'utf8'));
      return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
    } catch { return {}; }
  }
  function statusSchreiben(s) {
    try {
      fs.mkdirSync(path.dirname(statusDatei), { recursive: true });
      fs.writeFileSync(statusDatei, JSON.stringify(s, null, 2) + '\n');
    } catch (e) { log('Status nicht gespeichert:', e.message); }
  }
  function ausstehendMerken(version) {
    statusSchreiben({ ...statusLesen(), ausstehend: { von: aktuell, auf: version, zeit: new Date().toISOString() } });
  }

  // ---------- Netz: eigene Sitzung ohne Cookies, nur GitHub (im Test der lokale Feed) ----------
  function sitzungAbsichern(ses) {
    ses.webRequest.onBeforeRequest((d, antwort) => {
      const ok = A.adresseErlaubt(d.url, { test: Boolean(testFeed) });
      if (!ok) log(`blockiert: ${d.url}`);
      antwort({ cancel: !ok });
    });
    return ses;
  }
  let eigeneSitzung = null;
  const sitzung = () => (eigeneSitzung ??= sitzungAbsichern(session.fromPartition('agora-aktualisierung', { cache: false })));

  /** GET mit Weiterleitungen (nur erlaubte Adressen), Größengrenze und Leerlauf-Zeitlimit.
   *  Ohne ziel → Buffer; mit ziel (neue Datei) → { groesse, sha512 } (gestreamt, sha512 nebenbei). */
  function holen(url, { max = A.MAX_METADATEN, ziel = null, groesse = 0, kopf = {}, fortschritt = null } = {}) {
    return new Promise((fertig, fehler) => {
      const test = Boolean(testFeed);
      if (!A.adresseErlaubt(url, { test })) { fehler(new Error(`Adresse nicht erlaubt: ${url}`)); return; }
      let erledigt = false, leerlauf = null, datei = null, umleitungen = 0, anzahl = 0;
      const teile = [];
      const hash = ziel ? crypto.createHash('sha512') : null;
      const anfrage = net.request({ url, session: sitzung(), redirect: 'manual', useSessionCookies: false });
      const ende = (e, wert) => {
        if (erledigt) return;
        erledigt = true;
        clearTimeout(leerlauf);
        if (!e) { fertig(wert); return; }
        try { anfrage.abort(); } catch { /* schon zu */ }
        if (datei) { datei.destroy(); fs.rm(ziel, { force: true }, () => fehler(e)); } else fehler(e);
      };
      const wecker = () => { clearTimeout(leerlauf); leerlauf = setTimeout(() => ende(new Error(`Zeitüberschreitung bei ${url}`)), LEERLAUF_MS); };
      for (const [k, v] of Object.entries({ 'User-Agent': 'Agora-Desktop', ...kopf })) anfrage.setHeader(k, v);
      anfrage.on('redirect', (_status, _methode, neu) => {
        if (++umleitungen > 5 || !A.adresseErlaubt(neu, { test })) { ende(new Error(`Weiterleitung nicht erlaubt: ${neu}`)); return; }
        anfrage.followRedirect();
      });
      anfrage.on('response', (antwort) => {
        if (antwort.statusCode !== 200) {
          const e = new Error(`HTTP ${antwort.statusCode} für ${url}`);
          e.status = antwort.statusCode;
          ende(e);
          return;
        }
        const laenge = Number(antwort.headers['content-length'] || 0);
        if (laenge > max || (groesse && laenge && laenge !== groesse)) { ende(new Error(`unerwartete Größe ${laenge} für ${url}`)); return; }
        if (ziel) {
          datei = fs.createWriteStream(ziel, { flags: 'wx', mode: 0o600 });
          datei.on('error', (e) => ende(e));
        }
        antwort.on('data', (stueck) => {
          if (erledigt) return;
          anzahl += stueck.length;
          wecker();
          if (anzahl > max || (groesse && anzahl > groesse)) { ende(new Error(`zu viele Daten von ${url}`)); return; }
          if (!datei) { teile.push(stueck); return; }
          hash.update(stueck);
          if (!datei.write(stueck)) { antwort.pause(); datei.once('drain', () => antwort.resume()); }
          if (fortschritt) fortschritt(anzahl);
        });
        antwort.on('end', () => {
          if (erledigt) return;
          if (!datei) { ende(null, Buffer.concat(teile)); return; }
          datei.end(() => ende(null, { groesse: anzahl, sha512: hash.digest('base64') }));
        });
        antwort.on('aborted', () => ende(new Error(`Verbindung abgebrochen: ${url}`)));
        antwort.on('error', (e) => ende(e));
      });
      anfrage.on('error', (e) => ende(e));
      wecker();
      anfrage.end();
    });
  }

  /** Höchstes veröffentlichtes desktop-vX.Y.Z (GitHub-API, bei Limit/Fehler der Atom-Feed) → { tag, version, basis, seite } */
  async function releaseFinden() {
    if (testFeed) return { tag: null, version: null, basis: testFeed, seite: A.RELEASE_SEITE };
    try {
      const roh = await holen(A.API_RELEASES, { kopf: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      return A.releaseAusApi(JSON.parse(roh.toString('utf8')), kanal);
    } catch (e) {
      log(`GitHub-API nicht nutzbar (${e.message}) – nehme den Atom-Feed`);
      const roh = await holen(A.ATOM_RELEASES, { kopf: { Accept: 'application/atom+xml' } });
      return A.releaseAusAtom(roh.toString('utf8'));
    }
  }

  async function updateInfoHolen(release) {
    const roh = await holen(release.basis + kanal);
    const info = A.updateInfoLesen(roh.toString('utf8'));
    if (release.version && info.version !== release.version) throw new Error(`${kanal} nennt ${info.version}, das Release ist ${release.version}`);
    return info;
  }

  // ---------- Dialoge und Benachrichtigungen ----------
  function sichtbaresFenster() {
    const f = hauptfenster();
    return f && !f.isDestroyed() && f.isVisible() ? f : null;
  }
  async function frage(optionen) {
    if (updateTest) return { response: 0 };
    const f = sichtbaresFenster();
    return f ? dialog.showMessageBox(f, optionen) : dialog.showMessageBox(optionen);
  }
  function info(optionen) {
    if (updateTest) return;
    frage({ type: 'info', buttons: ['OK'], ...optionen }).catch(() => {});
  }
  function benachrichtigen(titel, text, klick) {
    if (updateTest || !Notification.isSupported()) return;
    benachrichtigung = new Notification({ title: titel, body: text, icon: ICON });   // Referenz halten (GC)
    benachrichtigung.on('click', () => { try { klick(); } catch (e) { log(e.message); } });
    benachrichtigung.show();
  }
  function seiteOeffnen(url) {
    if (A.adresseErlaubt(url) && !TEST) shell.openExternal(url);
  }

  // ---------- Ergebnisse ----------
  function istAktuell(manuell) {
    z = { art: 'ruhe' };
    ereignis('aktuell');
    log(`aktuell (${aktuell})`);
    if (manuell) info({ title: 'Agora ist aktuell', message: 'Agora ist aktuell.', detail: `Version ${aktuell}` });
    testEnde(0);
  }

  function hinweisGeben(release, version, grund, manuell) {
    z = { art: 'hinweis', version, seite: release.seite, grund };
    ereignis('hinweis', { version, grund });
    log(`Version ${version} verfügbar – nur Hinweis (${grund})`);
    const text = HINWEISE[grund] || HINWEISE.paket;
    if (manuell) {
      frage({
        type: 'info', buttons: ['Zur Download-Seite', 'Später'], defaultId: 0, cancelId: 1,
        title: 'Update verfügbar', message: `Agora ${version} ist verfügbar.`, detail: text,
      }).then(({ response }) => { if (response === 0) seiteOeffnen(release.seite); }).catch(() => {});
    } else if (!hinweisGemeldet.has(version)) {
      hinweisGemeldet.add(version);
      benachrichtigen(`Agora ${version} ist verfügbar`, `${text} Klicken öffnet die Download-Seite.`, () => seiteOeffnen(release.seite));
    }
    testEnde(0);
  }

  function fehlerMelden(e, manuell) {
    z = { art: 'ruhe' };
    log('Fehler:', e && e.stack ? e.stack : e);
    ereignis('fehler', { meldung: String(e && e.message ? e.message : e).slice(0, 300) });
    if (manuell) {
      info({ type: 'warning', title: 'Update', message: 'Die Suche nach Updates ist fehlgeschlagen.', detail: String(e && e.message ? e.message : e).slice(0, 400) });
    }
    testEnde(2);
  }

  function bereit(version) {
    z = { art: 'bereit', version };
    ereignis('bereit', { version });
    log(`Version ${version} ist bereit – wird beim Beenden installiert`);
    melden();
    if (updateTest === 'neustart') { neuStarten(); return; }
    if (updateTest === 'beenden') { app.quit(); return; }
    benachrichtigen(`Agora ${version} ist bereit`, 'Wird beim Beenden installiert – klicken, um jetzt neu zu starten.', () => neuStartenFragen());
  }

  /** Darf jetzt geladen werden? Automatisch: ja. Sonst nur auf Nachfrage (manuelle Suche). */
  async function ladenErlaubt(version, manuell) {
    if (konfig.automatischAktualisieren || updateTest) return true;
    if (!manuell) return false;
    const { response } = await frage({
      type: 'question', buttons: ['Herunterladen', 'Später'], defaultId: 0, cancelId: 1,
      title: 'Update verfügbar', message: `Agora ${version} ist verfügbar.`,
      detail: 'Jetzt im Hintergrund herunterladen? Installiert wird beim Beenden (oder sofort per Neustart).',
    });
    return response === 0;
  }

  function laedt(version, manuell) {
    z = { art: 'laedt', version };
    ereignis('laedt', { version });
    log(`lade Version ${version}`);
    melden();
    if (manuell) info({ title: 'Update', message: `Agora ${version} wird geladen.`, detail: 'Du bekommst eine Nachricht, sobald das Update bereit ist. Installiert wird beim Beenden.' });
  }

  // ---------- Windows (NSIS) und AppImage: electron-updater ----------
  function updaterHolen() {
    if (updater) return updater;
    sitzungAbsichern(session.fromPartition('electron-updater', { cache: false }));   // Sitzung von electron-updater
    const eu = require('electron-updater');
    const Basis = art === 'nsis' ? eu.NsisUpdater : eu.AppImageUpdater;
    class AgoraUpdater extends Basis {
      // Feste Konfiguration statt resources/app-update.yml (der Feed kommt je Prüfung per setFeedURL); ohne
      // publisherName prüft electron-updater keine Windows-Signatur – die Pakete sind unsigniert, echt sind sie über
      // die sha512 aus latest*.yml, geladen per https von GitHub.
      loadUpdateConfig() { return Promise.resolve({ provider: 'generic', url: A.RELEASE_SEITE, updaterCacheDirName: A.CACHE_ORDNER }); }
      // Keine Kennung: electron-updater legt sonst <userData>/.updaterId an und schickt sie als x-user-staging-id mit.
      getOrCreateStagingUserId() { return Promise.resolve('00000000-0000-0000-0000-000000000000'); }
      computeFinalHeaders(kopf) { const k = super.computeFinalHeaders(kopf); delete k['x-user-staging-id']; return k; }
    }
    updater = new AgoraUpdater();
    updater.logger = { info: (m) => log(m), warn: (m) => log('Warnung:', m), error: (m) => log('Fehler:', m), debug: () => {} };
    updater.autoDownload = false;            // laden entscheidet ladenErlaubt()
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    return updater;
  }

  async function updaterPruefen(release, manuell) {
    const u = updaterHolen();
    u.setFeedURL({ provider: 'generic', url: release.basis, useMultipleRangeRequest: false });
    const erg = await u.checkForUpdates();
    if (!erg || !erg.isUpdateAvailable) { istAktuell(manuell); return; }
    const version = erg.updateInfo.version;
    if (statusLesen().fehlgeschlagen === version) { hinweisGeben(release, version, 'fehlgeschlagen', manuell); return; }
    if (!(await ladenErlaubt(version, manuell))) { z = { art: 'verfuegbar', version }; return; }
    laedt(version, manuell);
    await u.downloadUpdate();
    bereit(version);
  }

  // ---------- macOS: eigener Updater ----------
  function ausfuehren(programm, argumente) {
    return new Promise((fertig, fehler) => {
      execFile(programm, argumente, { timeout: 180000, maxBuffer: 1 << 20 }, (e, aus, err) => {
        if (e) fehler(new Error(`${path.basename(programm)}: ${String(err || e.message).trim().slice(0, 300)}`));
        else fertig(String(aus));
      });
    });
  }
  const beschreibbar = (p) => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch { return false; } };

  async function bundleLesen(neu) {
    const signaturOk = await ausfuehren('/usr/bin/codesign', ['--verify', '--deep', '--strict', neu])
      .then(() => true, (e) => { log(e.message); return false; });
    const plist = path.join(neu, 'Contents', 'Info.plist');
    const wert = (schluessel) => ausfuehren('/usr/bin/plutil', ['-extract', schluessel, 'raw', '-o', '-', plist]).then((s) => s.trim(), () => '');
    const kennung = await wert('CFBundleIdentifier');
    const version = await wert('CFBundleShortVersionString');
    const programm = await wert('CFBundleExecutable');
    const archs = /^[A-Za-z0-9 ._-]{1,100}$/.test(programm)
      ? await ausfuehren('/usr/bin/lipo', ['-archs', path.join(neu, 'Contents', 'MacOS', programm)]).catch(() => '')
      : '';
    return { signaturOk, kennung, version, archs };
  }

  async function macPruefen(release, manuell) {
    const info = await updateInfoHolen(release);
    if (A.versionVergleichen(info.version, aktuell) <= 0) { istAktuell(manuell); return; }
    if (statusLesen().fehlgeschlagen === info.version) { hinweisGeben(release, info.version, 'fehlgeschlagen', manuell); return; }
    const bundle = A.bundleAusExecPath(process.execPath);
    const darf = A.macSelbstAktualisierbar({
      bundle, ordnerBeschreibbar: Boolean(bundle) && beschreibbar(path.dirname(bundle)), bundleBeschreibbar: Boolean(bundle) && beschreibbar(bundle),
    });
    if (!darf.ok) { hinweisGeben(release, info.version, darf.grund, manuell); return; }
    const datei = A.macDateiWaehlen(info, process.arch);
    if (!(await ladenErlaubt(info.version, manuell))) { z = { art: 'verfuegbar', version: info.version }; return; }
    laedt(info.version, manuell);
    // Arbeitsordner neben dem Bundle: gleiches Volume, damit der Austausch ein einfaches Umbenennen ist
    const ablage = await fs.promises.mkdtemp(path.join(path.dirname(bundle), A.AUSTAUSCH_PRAEFIX));
    try {
      const zip = path.join(ablage, 'paket.zip');
      const geladen = await holen(release.basis + datei.url, { max: A.MAX_PAKET, ziel: zip, groesse: datei.size });
      if (geladen.groesse !== datei.size) throw new Error(`Download unvollständig (${geladen.groesse} von ${datei.size} Byte)`);
      if (!A.sha512Gleich(datei.sha512, geladen.sha512)) throw new Error('Prüfsumme (sha512) passt nicht – Download verworfen');
      const entpackt = path.join(ablage, 'neu');
      await ausfuehren('/usr/bin/ditto', ['-x', '-k', zip, entpackt]);
      await fs.promises.rm(zip, { force: true });
      const namen = (await fs.promises.readdir(entpackt)).filter((n) => n !== '__MACOSX');
      if (namen.length !== 1 || !namen[0].endsWith('.app')) throw new Error('Die zip enthält nicht genau ein App-Bundle');
      const neu = path.join(entpackt, namen[0]);
      if (!(await fs.promises.lstat(neu)).isDirectory()) throw new Error('Das App-Bundle in der zip ist kein Ordner');
      const grund = A.bundlePruefen(await bundleLesen(neu), { erwartet: info.version, aktuell, arch: process.arch });
      if (grund) throw new Error(grund);
      mac = { version: info.version, bundle, neu, ablage };
      bereit(info.version);
    } catch (e) {
      await fs.promises.rm(ablage, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
  }

  /** Hilfsskript losgelöst starten; es wartet auf das Ende dieses Prozesses und tauscht dann das Bundle aus. */
  function macInstallieren(neustart) {
    if (!mac || installGestartet) return;
    installGestartet = true;
    ausstehendMerken(mac.version);
    ereignis('installation', { version: mac.version, neustart });
    try {
      const argumente = A.macHelferArgumente({
        pid: process.pid, ziel: mac.bundle, neu: mac.neu, ablage: mac.ablage, neustart,
        log: path.join(app.getPath('userData'), 'aktualisierung.log'),
      });
      const kind = spawn('/bin/sh', argumente, { detached: true, stdio: 'ignore' });
      kind.on('error', (e) => log('Hilfsskript:', e.message));
      kind.unref();
    } catch (e) { log('Hilfsskript nicht gestartet:', e.message); }
  }

  /** Reste abgebrochener Updates neben dem Bundle (eigene, ältere Arbeitsordner) entfernen. */
  function macResteAufraeumen() {
    const bundle = A.bundleAusExecPath(process.execPath);
    if (!bundle) return;
    const ordner = path.dirname(bundle);
    let namen = [];
    try { namen = fs.readdirSync(ordner); } catch { return; }
    for (const n of namen) {
      if (!n.startsWith(A.AUSTAUSCH_PRAEFIX)) continue;
      const p = path.join(ordner, n);
      try {
        const st = fs.lstatSync(p);
        if (st.isDirectory() && !st.isSymbolicLink() && st.uid === process.getuid() && Date.now() - st.mtimeMs > RESTE_ALTER_MS) {
          fs.rmSync(p, { recursive: true, force: true });
          log(`Rest entfernt: ${p}`);
        }
      } catch { /* egal */ }
    }
  }

  // ---------- Ablauf ----------
  async function pruefen({ manuell = false } = {}) {
    if (art === 'aus') return;
    if (z.art === 'bereit') { if (manuell) bereitFragen(); return; }
    if (z.art === 'laedt' || pruefungLaeuft) {
      if (manuell) info({ title: 'Update', message: z.art === 'laedt' ? `Agora ${z.version} wird gerade geladen.` : 'Die Suche nach Updates läuft schon.' });
      return;
    }
    pruefungLaeuft = true;
    z = { art: 'suche' };
    ereignis('suche', { manuell });
    try {
      const release = await releaseFinden();
      if (!release || (release.version && A.versionVergleichen(release.version, aktuell) <= 0)) { istAktuell(manuell); return; }
      if (art === 'hinweis') {
        const version = release.version || (await updateInfoHolen(release)).version;
        if (A.versionVergleichen(version, aktuell) <= 0) { istAktuell(manuell); return; }
        hinweisGeben(release, version, process.platform === 'win32' ? 'zip' : 'paket', manuell);
      } else if (art === 'mac') {
        await macPruefen(release, manuell);
      } else {
        await updaterPruefen(release, manuell);
      }
    } catch (e) {
      fehlerMelden(e, manuell);
    } finally {
      pruefungLaeuft = false;
      melden();
    }
  }

  function bereitFragen() {
    frage({
      type: 'info', buttons: ['Jetzt neu starten', 'Beim Beenden'], defaultId: 0, cancelId: 1,
      title: 'Update bereit', message: `Agora ${z.version} ist bereit.`, detail: 'Es wird beim Beenden installiert – oder jetzt mit einem Neustart.',
    }).then(({ response }) => { if (response === 0) neuStartenFragen(); }).catch(() => {});
  }

  /** Neustart zum Installieren; läuft gerade ein Meeting, erst nachfragen. */
  async function neuStartenFragen() {
    if (z.art !== 'bereit') return;
    const f = hauptfenster();
    const url = f && !f.isDestroyed() ? f.webContents.getURL() : '';
    if (A.imMeeting(url, konfig.herkunft)) {
      const { response } = await frage({
        type: 'question', buttons: ['Jetzt neu starten', 'Später'], defaultId: 1, cancelId: 1,
        title: 'Agora neu starten?', message: `Agora ${z.version} jetzt installieren und neu starten?`,
        detail: 'Du bist gerade in einem Meeting – beim Neustart verlässt du es. Mit „Später“ wird das Update beim Beenden installiert.',
      });
      if (response !== 0) return;
    }
    neuStarten();
  }

  function neuStarten() {
    if (z.art !== 'bereit') return;
    neustartGewuenscht = true;
    app.istAmBeenden = true;
    if (art === 'mac') { app.quit(); return; }       // Austausch + Neustart übernimmt das Hilfsskript (will-quit)
    ausstehendMerken(z.version);
    // AppImage startet die neue Version sofort – sie darf die Einzelinstanz-Sperre haben, solange diese noch endet
    // (der NSIS-Installer startet erst, wenn die alte beendet ist)
    if (art === 'appimage') app.releaseSingleInstanceLock();
    updater.quitAndInstall(true, true);                // still installieren, danach starten
  }

  function automatischSetzen(an) {
    konfig.automatischAktualisieren = an;
    try { einstellungSetzen(konfig.datei, 'automatischAktualisieren', an); } catch (e) {
      info({ type: 'warning', title: 'Einstellungen', message: 'Die Einstellung ließ sich nicht speichern.', detail: e.message });
    }
    zeitplan();
    melden();
  }

  function zeitplan() {
    clearTimeout(timer);
    clearInterval(intervall);
    timer = intervall = null;
    if (art === 'aus' || !(konfig.automatischAktualisieren || updateTest)) return;
    timer = setTimeout(() => {
      pruefen();
      if (!updateTest) intervall = setInterval(() => { if (konfig.automatischAktualisieren) pruefen(); }, ABSTAND_MS);
    }, updateTest ? 1000 : ERSTE_PRUEFUNG_MS);
  }

  function menueEintraege() {
    if (art === 'aus') return [];
    const eintraege = [];
    if (z.art === 'bereit') eintraege.push({ label: `Neu starten und Agora ${z.version} installieren`, click: () => neuStartenFragen() });
    eintraege.push(z.art === 'laedt'
      ? { label: `Update ${z.version} wird geladen …`, enabled: false }
      : { label: 'Nach Updates suchen…', click: () => pruefen({ manuell: true }) });
    eintraege.push({ label: 'Automatisch aktualisieren', type: 'checkbox', checked: konfig.automatischAktualisieren, click: (item) => automatischSetzen(item.checked) });
    return eintraege;
  }

  // Beenden: anstehendes Update installieren (macOS: Hilfsskript; Windows/AppImage: electron-updater beim „quit“)
  app.on('will-quit', () => {
    if (z.art !== 'bereit') return;
    if (art === 'mac') macInstallieren(neustartGewuenscht);
    else if (!neustartGewuenscht) ausstehendMerken(z.version);
  });

  // Start: Ergebnis eines Updates vom letzten Beenden auswerten
  const vorher = statusLesen();
  const start = A.startAuswerten(vorher, aktuell);
  if (vorher.ausstehend) statusSchreiben(start.status);
  if (start.meldung === 'ok') {
    log(`aktualisiert auf ${start.version}`);
    ereignis('aktualisiert', { version: start.version });
  } else if (start.meldung === 'fehler') {
    log(`Update auf ${start.version} wurde nicht installiert`);
    ereignis('installation-fehlgeschlagen', { version: start.version });
    const seite = A.releaseSeite(A.TAG_PRAEFIX + start.version);
    benachrichtigen('Update nicht installiert', `Agora ${start.version} konnte nicht installiert werden – klicken öffnet die Download-Seite.`, () => seiteOeffnen(seite));
  }
  if (art === 'mac') macResteAufraeumen();
  log(`Art ${art}, Version ${aktuell}, automatisch ${konfig.automatischAktualisieren ? 'an' : 'aus'}`);
  zeitplan();

  return {
    menueEintraege,
    pruefen,
    automatischSetzen,
    tooltip: () => (z.art === 'laedt' ? `Update ${z.version} wird geladen` : z.art === 'bereit' ? `Update ${z.version} bereit` : ''),
  };
}

module.exports = { einrichten };
