// Automatische Updates – reine Regeln ohne Electron (getestet mit node:test in test/aktualisierung.test.js):
// Release-Auswahl (nur desktop-vX.Y.Z, kein Entwurf, keine Vorabversion), Update-Metadaten (latest*.yml von
// electron-builder), Dateiwahl je Architektur, sha512, erlaubte Adressen, die Entscheidung „kann sich diese
// Installation selbst aktualisieren?“ und das Hilfsskript, das unter macOS das App-Bundle austauscht.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const REPO = 'slxt47/agora';
const TAG_PRAEFIX = 'desktop-v';
const API_RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
const ATOM_RELEASES = `https://github.com/${REPO}/releases.atom`;
const RELEASE_SEITE = `https://github.com/${REPO}/releases`;
const BUNDLE_KENNUNG = 'dev.slxt.agora';
// Ordner von electron-updater (Cache unter %LOCALAPPDATA% bzw. ~/.cache) – derselbe Name, den electron-builder in
// app-update.yml schreibt und unter dem der NSIS-Installer sich für differentielle Updates ablegt
const CACHE_ORDNER = 'agora-desktop-updater';
const MAX_METADATEN = 4 * 1024 * 1024;          // API-Antwort, Atom-Feed, latest*.yml
const MAX_PAKET = 1024 * 1024 * 1024;           // zip/exe/AppImage (heute ≈ 120 MB)
const AUSTAUSCH_PRAEFIX = '.Agora-Aktualisierung-';   // macOS: Arbeitsordner neben dem Bundle (gleiches Volume)

const VERSION_RE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const DATEINAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const SHA512_RE = /^[A-Za-z0-9+/]{86}==$/;

/** "X.Y.Z" → [X, Y, Z] oder null (streng: keine Vorabversionen, keine führenden Nullen). */
function versionLesen(text) {
  const m = VERSION_RE.exec(typeof text === 'string' ? text : '');
  return m ? m.slice(1).map(Number) : null;
}

/** < 0, 0, > 0 wie bei sort; ungültige Versionen → Fehler. */
function versionVergleichen(a, b) {
  const x = versionLesen(a), y = versionLesen(b);
  if (!x || !y) throw new Error(`ungültige Version: ${!x ? a : b}`);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** "desktop-v1.2.3" → "1.2.3"; andere Tags (v1.0.0 vom Server, android-v…, desktop-v1.2.3-beta) → null. */
function versionAusTag(tag) {
  if (typeof tag !== 'string' || !tag.startsWith(TAG_PRAEFIX)) return null;
  const v = tag.slice(TAG_PRAEFIX.length);
  return versionLesen(v) ? v : null;
}

/** Metadaten-Datei je System (Namen wie electron-builder sie schreibt). */
function kanalDatei(plattform, arch) {
  if (plattform === 'win32') return 'latest.yml';
  if (plattform === 'darwin') return 'latest-mac.yml';
  if (plattform === 'linux') return arch === 'x64' ? 'latest-linux.yml' : `latest-linux-${arch}.yml`;
  return null;
}

const downloadBasis = (tag) => `https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/`;
const releaseSeite = (tag) => (tag ? `${RELEASE_SEITE}/tag/${encodeURIComponent(tag)}` : RELEASE_SEITE);

function ergebnis(tag, version) {
  return { tag, version, basis: downloadBasis(tag), seite: releaseSeite(tag) };
}

/** Antwort von GET /repos/…/releases → höchstes veröffentlichtes desktop-vX.Y.Z-Release (kein Entwurf, keine
 *  Vorabversion), das die Metadaten-Datei `kanal` enthält; sonst null. Andere Releases im Repo (android-v…, v…)
 *  zählen nicht – auch nicht, wenn eines davon als „Latest“ markiert ist. */
function releaseAusApi(liste, kanal) {
  if (!Array.isArray(liste)) return null;
  let bestes = null;
  for (const r of liste) {
    if (!r || typeof r !== 'object' || r.draft !== false || r.prerelease !== false) continue;
    const version = versionAusTag(r.tag_name);
    if (!version) continue;
    if (kanal && !(Array.isArray(r.assets) && r.assets.some((a) => a && a.name === kanal))) continue;
    if (!bestes || versionVergleichen(version, bestes.version) > 0) bestes = { tag: r.tag_name, version };
  }
  return bestes && ergebnis(bestes.tag, bestes.version);
}

/** Rückfall (API-Limit, 60 Anfragen/h je IP): releases.atom → höchstes desktop-vX.Y.Z. Entwürfe stehen nie im Feed;
 *  ob die Metadaten-Datei da ist, zeigt erst der Abruf (fehlt sie, gibt es eben kein Update). */
function releaseAusAtom(xml) {
  if (typeof xml !== 'string') return null;
  const re = /<link[^>]*href="https:\/\/github\.com\/slxt47\/agora\/releases\/tag\/([^"/?#]+)"/g;
  let bestes = null, m;
  while ((m = re.exec(xml))) {
    let tag;
    try { tag = decodeURIComponent(m[1]); } catch { continue; }
    const version = versionAusTag(tag);
    if (version && (!bestes || versionVergleichen(version, bestes.version) > 0)) bestes = { tag, version };
  }
  return bestes && ergebnis(bestes.tag, bestes.version);
}

const LOKAL = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Darf der Updater diese Adresse abrufen (auch als Ziel einer Weiterleitung)? Nur https zu GitHub – die Release-
 *  Dateien liegen hinter Weiterleitungen auf *.githubusercontent.com. Im Test zusätzlich der lokale Feed. */
function adresseErlaubt(url, { test = false } = {}) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.username || u.password) return false;
  if (test && LOKAL.has(u.hostname) && (u.protocol === 'http:' || u.protocol === 'https:')) return true;
  if (u.protocol !== 'https:' || u.port) return false;
  return u.hostname === 'github.com' || u.hostname === 'api.github.com' || u.hostname.endsWith('.githubusercontent.com');
}

/** Feed-Adresse für Tests (AGORA_DESKTOP_UPDATE_FEED, wirkt nur mit AGORA_DESKTOP_TEST=1) → Basis mit „/“ am Ende. */
function testFeedPruefen(text) {
  if (!text || !adresseErlaubt(text, { test: true })) return null;
  const u = new URL(text);
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  u.search = ''; u.hash = '';
  return u.href;
}

/** latest*.yml lesen und streng prüfen → { version, dateien: [{ url, sha512, size }] }. Nur schlichte Dateinamen
 *  (relativ zur Release-Basis), sha512 als Base64 (wie electron-builder), Größe als positive ganze Zahl. */
function updateInfoLesen(text) {
  if (typeof text !== 'string' || text.length > MAX_METADATEN) throw new Error('Update-Metadaten fehlen oder sind zu groß');
  const roh = yaml.load(text, { schema: yaml.CORE_SCHEMA });
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) throw new Error('Update-Metadaten unlesbar');
  const version = typeof roh.version === 'string' ? roh.version : '';
  if (!versionLesen(version)) throw new Error(`Update-Metadaten: ungültige Version ${JSON.stringify(roh.version)}`);
  if (!Array.isArray(roh.files) || roh.files.length === 0 || roh.files.length > 50) throw new Error('Update-Metadaten: keine Dateien');
  const dateien = roh.files.map((f) => {
    if (!f || typeof f.url !== 'string' || !DATEINAME_RE.test(f.url) || f.url.includes('..')) throw new Error(`Update-Metadaten: ungültiger Dateiname ${JSON.stringify(f && f.url)}`);
    if (typeof f.sha512 !== 'string' || !SHA512_RE.test(f.sha512)) throw new Error(`Update-Metadaten: ungültige Prüfsumme für ${f.url}`);
    if (f.size !== undefined && !(Number.isSafeInteger(f.size) && f.size > 0)) throw new Error(`Update-Metadaten: ungültige Größe für ${f.url}`);
    return { url: f.url, sha512: f.sha512, size: f.size };
  });
  return { version, dateien };
}

/** macOS: die zip für die eigene Architektur (artifactName Agora-<version>-mac-<arch>.zip), mit Größe. */
function macDateiWaehlen(info, arch) {
  if (arch !== 'arm64' && arch !== 'x64') throw new Error(`Architektur ${arch} wird nicht unterstützt`);
  const passend = info.dateien.filter((d) => d.url.endsWith(`-mac-${arch}.zip`));
  if (passend.length !== 1) throw new Error(`keine eindeutige zip für ${arch} in den Update-Metadaten`);
  if (!passend[0].size || passend[0].size > MAX_PAKET) throw new Error('Update-Metadaten: Größe der zip fehlt oder ist zu groß');
  return passend[0];
}

/** sha512 (Base64) einer Datei, gestreamt. */
function sha512Datei(datei) {
  return new Promise((fertig, fehler) => {
    const h = crypto.createHash('sha512');
    fs.createReadStream(datei).on('error', fehler).on('data', (d) => h.update(d)).on('end', () => fertig(h.digest('base64')));
  });
}

/** Passt die Prüfsumme? (beide Base64; Formfehler → false) */
function sha512Gleich(erwartet, ist) {
  if (typeof erwartet !== 'string' || typeof ist !== 'string' || !SHA512_RE.test(erwartet) || !SHA512_RE.test(ist)) return false;
  return crypto.timingSafeEqual(Buffer.from(erwartet, 'base64'), Buffer.from(ist, 'base64'));
}

/** Wie aktualisiert sich diese Installation?
 *  nsis: Windows-Installation per Installer (electron-updater) · appimage: Linux-AppImage (electron-updater) ·
 *  mac: eigener Updater · hinweis: nur „neue Version verfügbar“ (deb, Windows-zip, Unbekanntes) · aus: nicht
 *  verpackt (npm start) oder Testlauf ohne Update-Test. */
function aktualisierungsArt({ plattform, verpackt, appimage, nsisInstalliert }) {
  if (!verpackt) return 'aus';
  if (plattform === 'win32') return nsisInstalliert ? 'nsis' : 'hinweis';
  if (plattform === 'darwin') return 'mac';
  if (plattform === 'linux') return appimage ? 'appimage' : 'hinweis';
  return 'hinweis';
}

/** macOS: …/Agora.app/Contents/MacOS/Agora → …/Agora.app, sonst null. */
function bundleAusExecPath(execPath) {
  if (typeof execPath !== 'string' || !execPath.startsWith('/')) return null;
  const teile = execPath.split('/');
  if (teile.length < 5 || teile.at(-2) !== 'MacOS' || teile.at(-3) !== 'Contents' || !teile.at(-4).endsWith('.app')) return null;
  return teile.slice(0, -3).join('/');
}

/** Darf sich die Mac-App selbst austauschen? Nicht aus dem DMG (/Volumes/…), nicht aus der App Translocation
 *  (Gatekeeper startet heruntergeladene Apps sonst aus einer schreibgeschützten Kopie), nur mit Schreibrecht. */
function macSelbstAktualisierbar({ bundle, ordnerBeschreibbar, bundleBeschreibbar }) {
  if (!bundle) return { ok: false, grund: 'kein-bundle' };
  if (bundle.includes('/AppTranslocation/')) return { ok: false, grund: 'translocation' };
  if (bundle === '/Volumes' || bundle.startsWith('/Volumes/')) return { ok: false, grund: 'dmg' };
  if (!ordnerBeschreibbar || !bundleBeschreibbar) return { ok: false, grund: 'schreibschutz' };
  return { ok: true };
}

/** Das entpackte neue Bundle prüfen (Werte aus codesign, plutil, lipo) → null = in Ordnung, sonst der Grund. */
function bundlePruefen({ signaturOk, kennung, version, archs }, { erwartet, aktuell, arch }) {
  if (!signaturOk) return 'Signatur des neuen Bundles ist ungültig';
  if (kennung !== BUNDLE_KENNUNG) return `falsche Bundle-Kennung ${JSON.stringify(kennung)}`;
  if (!versionLesen(version) || version !== erwartet) return `Bundle-Version ${JSON.stringify(version)} statt ${erwartet}`;
  if (versionVergleichen(version, aktuell) <= 0) return `Version ${version} ist nicht neuer als ${aktuell}`;
  const noetig = arch === 'arm64' ? 'arm64' : 'x86_64';
  if (!String(archs || '').trim().split(/\s+/).includes(noetig)) return `Architektur ${JSON.stringify(archs)} statt ${noetig}`;
  return null;
}

/** Läuft im Fenster gerade ein Meeting (Raum-Adresse /r/…)? Dann vor einem Neustart fragen. */
function imMeeting(url, herkunft) {
  try { const u = new URL(url); return u.origin === herkunft && /^\/r\/[^/]+/.test(u.pathname); } catch { return false; }
}

/** Zustand aus <userData>/aktualisierung.json beim Start auswerten: Wurde ein Update installiert, das beim letzten
 *  Beenden anstand? → { status (neu zu speichern), meldung: null | 'ok' | 'fehler', version } */
function startAuswerten(status, aktuell) {
  const s = status && typeof status === 'object' && !Array.isArray(status) ? { ...status } : {};
  const a = s.ausstehend;
  delete s.ausstehend;
  if (!a || typeof a !== 'object' || !versionLesen(a.auf)) return { status: s, meldung: null, version: null };
  if (versionLesen(aktuell) && versionVergleichen(aktuell, a.auf) >= 0) {
    if (s.fehlgeschlagen === a.auf) delete s.fehlgeschlagen;
    s.zuletzt = { version: a.auf, ergebnis: 'ok' };
    return { status: s, meldung: 'ok', version: a.auf };
  }
  s.fehlgeschlagen = a.auf;
  s.zuletzt = { version: a.auf, ergebnis: 'fehler' };
  return { status: s, meldung: 'fehler', version: a.auf };
}

// Hilfsskript für macOS, läuft losgelöst als /bin/sh -c SKRIPT agora-aktualisierung <argumente>, nachdem die App sich
// beendet. Keine Werte im Skripttext – alle Pfade kommen als Argumente ($1 …), also keine Shell-Einschleusung.
//   $1 PID der App · $2 Bundle (Ziel) · $3 neues Bundle · $4 Arbeitsordner (wird entfernt) · $5 Neustart 1/0 ·
//   $6 Protokolldatei · $7 Programm für den Neustart (/usr/bin/open)
// Ablauf: auf das Ende der App warten (höchstens 120 s), altes Bundle in den Arbeitsordner, neues an seinen Platz;
// klappt das Einsetzen nicht, kommt das alte zurück. Danach Arbeitsordner weg, bei Bedarf neu starten.
const MAC_HELFER = `pid=$1 ziel=$2 neu=$3 ablage=$4 neustart=$5 log=$6 oeffner=$7
alt="$ablage/alt.app"
melden() { printf '%s %s\\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" >> "$log" 2>/dev/null || :; }
n=0
while kill -0 "$pid" 2>/dev/null; do
  n=$((n + 1))
  if [ "$n" -gt 600 ]; then melden "abgebrochen: App läuft nach 120 s noch"; exit 1; fi
  sleep 0.2
done
if [ ! -d "$neu" ] || [ -e "$alt" ]; then melden "abgebrochen: neues Bundle fehlt"; rm -rf "$ablage"; exit 1; fi
if ! mv "$ziel" "$alt"; then melden "abgebrochen: altes Bundle lässt sich nicht verschieben"; rm -rf "$ablage"; exit 1; fi
if mv "$neu" "$ziel"; then
  melden "ok: neue Version eingesetzt"
  rm -rf "$ablage"
else
  melden "Fehler beim Einsetzen – alte Version wird wiederhergestellt"
  if [ -e "$ziel" ]; then rm -rf "$ziel"; fi
  if mv "$alt" "$ziel"; then rm -rf "$ablage"; else melden "Wiederherstellen fehlgeschlagen – alte Version liegt in $alt"; exit 1; fi
fi
if [ "$neustart" = 1 ]; then "$oeffner" "$ziel" || melden "Neustart fehlgeschlagen"; fi
exit 0
`;

/** Argumente für spawn('/bin/sh', …) – nur absolute Pfade, sonst Fehler. */
function macHelferArgumente({ pid, ziel, neu, ablage, neustart, log, oeffner = '/usr/bin/open' }) {
  for (const p of [ziel, neu, ablage, log, oeffner]) {
    if (typeof p !== 'string' || !path.posix.isAbsolute(p) || p.includes('\0')) throw new Error(`kein absoluter Pfad: ${p}`);
  }
  if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('ungültige PID');
  return ['-c', MAC_HELFER, 'agora-aktualisierung', String(pid), ziel, neu, ablage, neustart ? '1' : '0', log, oeffner];
}

module.exports = {
  REPO, TAG_PRAEFIX, API_RELEASES, ATOM_RELEASES, RELEASE_SEITE, BUNDLE_KENNUNG, CACHE_ORDNER, MAX_METADATEN, MAX_PAKET,
  AUSTAUSCH_PRAEFIX, MAC_HELFER,
  versionLesen, versionVergleichen, versionAusTag, kanalDatei, downloadBasis, releaseSeite, releaseAusApi, releaseAusAtom,
  adresseErlaubt, testFeedPruefen, updateInfoLesen, macDateiWaehlen, sha512Datei, sha512Gleich, aktualisierungsArt,
  bundleAusExecPath, macSelbstAktualisierbar, bundlePruefen, imMeeting, startAuswerten, macHelferArgumente,
};
