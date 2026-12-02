// Android-Projekt (Trusted Web Activity) mit Bubblewrap erzeugen: mobil/android/ aus web/public/manifest.webmanifest.
// Ohne Android-SDK/JDK – nur die Projektdateien (Gradle). Gebaut wird in GitHub Actions (.github/workflows/android.yml)
// oder lokal mit mobil/scripts/lokal-bauen.sh. Das Selbst-Update (update/) übernimmt das Skript aus dem bisherigen Projekt.
// Aufruf: sh mobil/scripts/twa-erzeugen.sh  (Docker; Symbole holt das Skript von ICONS_VON, z. B. einer Testinstanz)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { TwaGenerator, TwaManifest, ConsoleLog } = require('@bubblewrap/core');

const HOST = process.env.AGORA_HOST || 'agora.slxt.dev';
const PAKET = process.env.AGORA_ANDROID_PAKET || 'dev.slxt.agora.twa';
const ICONS_VON = (process.env.ICONS_VON || `https://${HOST}`).replace(/\/$/, '');
const ZIEL = path.resolve(process.argv[2] || 'mobil/android');
const WEB = JSON.parse(fs.readFileSync(path.resolve(process.argv[3] || 'web/public/manifest.webmanifest'), 'utf8'));
const seite = (p) => `https://${HOST}${p}`;

// Version: AGORA_ANDROID_VERSION oder die aus dem bestehenden mobil/android/twa-manifest.json (sonst 1.0.0).
// versionCode wird immer daraus abgeleitet: Major·10000 + Minor·100 + Patch (Minor/Patch < 100) – steigt mit jeder Version,
// der Workflow prüft Tag == versionName und versionCode == Formel (docs/MOBIL.md, „Versionen“).
function bisherigeVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'android', 'twa-manifest.json'), 'utf8')).appVersionName;
  } catch { return null; }
}
const VERSION = process.env.AGORA_ANDROID_VERSION || bisherigeVersion() || '1.0.0';
function versionCode(v) {
  const t = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (!t || +t[2] > 99 || +t[3] > 99) throw new Error(`Version ${v}: erwartet X.Y.Z mit Y, Z < 100`);
  return +t[1] * 10000 + +t[2] * 100 + +t[3];
}

// Release-Signatur aus Umgebungsvariablen in app/build.gradle einsetzen (Bubblewrap kennt nur eine Keystore-Datei).
const SIGNATUR_ALT = `    buildTypes {
        release {
            minifyEnabled true
        }
    }`;
const SIGNATUR_NEU = `    // agora: Release-Signatur (Upload-Schlüssel) nur aus Umgebungsvariablen, nie aus Dateien im Repo.
    // AGORA_KEYSTORE (Pfad), AGORA_KEYSTORE_PASSWORT, AGORA_KEY_ALIAS, AGORA_KEY_PASSWORT – gesetzt vom Workflow
    // .github/workflows/android.yml aus den GitHub-Secrets. Ohne AGORA_KEYSTORE: Debug-Build wie immer, Release unsigniert.
    signingConfigs {
        if (System.getenv('AGORA_KEYSTORE')) {
            release {
                storeFile file(System.getenv('AGORA_KEYSTORE'))
                storePassword System.getenv('AGORA_KEYSTORE_PASSWORT')
                keyAlias System.getenv('AGORA_KEY_ALIAS')
                keyPassword System.getenv('AGORA_KEY_PASSWORT')
            }
        }
    }
    buildTypes {
        release {
            minifyEnabled true
            if (System.getenv('AGORA_KEYSTORE')) {
                signingConfig signingConfigs.release
            }
        }
    }`;
function gradleAnpassen(datei) {
  let s = fs.readFileSync(datei, 'utf8');
  if (s.split(SIGNATUR_ALT).length !== 2) throw new Error('build.gradle: buildTypes-Block nicht gefunden (Bubblewrap-Vorlage geändert?)');
  s = s.replace(SIGNATUR_ALT, SIGNATUR_NEU);
  s = s.replace(/^( *versionCode \d+)$/m, '$1   // agora: = Major·10000 + Minor·100 + Patch aus versionName (prüft der Workflow)');
  fs.writeFileSync(datei, s);
}

// agora: Selbst-Update (docs/MOBIL.md, „Auto-Update“). Eigene Dateien übernimmt das Skript aus dem bisherigen
// mobil/android/ (Quelltext update/, Tests, Layout, Texte, Farben); die von Bubblewrap erzeugten Dateien passt es an
// vier Stellen an: LauncherActivity erbt von UpdateStart, Manifest (Rechte + Activity + Job), Testabhängigkeiten.
const BISHER = path.join(__dirname, '..', 'android');
const EIGENE = [
  'app/src/main/java/dev/slxt/agora/twa/update',
  'app/src/test',
  'app/src/main/res/layout/activity_update.xml',
  'app/src/main/res/color/update_knopf_primaer_text.xml',
  'app/src/main/res/drawable/update_knopf_primaer.xml',
  'app/src/main/res/drawable/update_knopf_zweit.xml',
  'app/src/main/res/drawable/update_link.xml',
  'app/src/main/res/values/update_farben.xml',
  'app/src/main/res/values/update_masse.xml',
  'app/src/main/res/values/update_stil.xml',
  'app/src/main/res/values/update_strings.xml',
  'app/src/main/res/values-en/update_strings.xml',
  'app/src/main/res/values-w600dp/update_masse.xml',
];
const UPDATE_RECHTE = `
    <!-- agora: Selbst-Update (update/, docs/MOBIL.md „Auto-Update“): GitHub-Releases abfragen und die APK laden
         (INTERNET), WLAN erkennen und Job mit Netz-Bedingung (ACCESS_NETWORK_STATE), Update installieren
         (REQUEST_INSTALL_PACKAGES – die Person erlaubt es einmal unter „Unbekannte Apps installieren“). -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
`;
const UPDATE_TEILE = `        <!-- agora: Selbst-Update – Hinweis vor dem Start und Hintergrund-Prüfung (update/) -->
        <activity android:name=".update.UpdateActivity"
            android:exported="false"
            android:launchMode="singleTop"
            android:theme="@style/Agora.Update"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboard|keyboardHidden|navigation|uiMode|density" />

        <service android:name=".update.UpdateDienst"
            android:exported="false"
            android:permission="android.permission.BIND_JOB_SERVICE" />
`;
const UPDATE_TESTS = `    // agora: Unit-Tests des Selbst-Updates (app/src/test/); org.json echt statt der Android-Attrappe
    testImplementation 'junit:junit:4.13.2'
    testImplementation 'org.json:json:20260814'
`;

function einmal(s, alt, neu, datei) {
  if (s.split(alt).length !== 2) throw new Error(`${datei}: Stelle für das Selbst-Update nicht gefunden (Bubblewrap-Vorlage geändert?)`);
  return s.replace(alt, () => neu);
}

function updateEinsetzen(ziel) {
  for (const teil of EIGENE) {
    const von = path.join(BISHER, teil);
    if (!fs.existsSync(von)) throw new Error(`${von} fehlt – Selbst-Update-Dateien aus git wiederherstellen`);
    fs.cpSync(von, path.join(ziel, teil), { recursive: true });
  }
  const pkg = PAKET.replace(/\./g, '/');
  const launcher = path.join(ziel, 'app/src/main/java', pkg, 'LauncherActivity.java');
  fs.writeFileSync(launcher, einmal(fs.readFileSync(launcher, 'utf8'),
    '        extends com.google.androidbrowserhelper.trusted.LauncherActivity {',
    '        extends dev.slxt.agora.twa.update.UpdateStart {   // agora: Update-Hinweis vor dem Start (update/)', launcher));
  const mf = path.join(ziel, 'app/src/main/AndroidManifest.xml');
  let m = fs.readFileSync(mf, 'utf8');
  m = einmal(m, `    package="${PAKET}">\n`, `    package="${PAKET}">\n${UPDATE_RECHTE}`, mf);
  m = einmal(m, '    </application>', `${UPDATE_TEILE}    </application>`, mf);
  fs.writeFileSync(mf, m);
  const gradle = path.join(ziel, 'app', 'build.gradle');
  fs.writeFileSync(gradle, einmal(fs.readFileSync(gradle, 'utf8'),
    "        implementation 'com.google.androidbrowserhelper:androidbrowserhelper:2.7.4'\n    \n}",
    `        implementation 'com.google.androidbrowserhelper:androidbrowserhelper:2.7.4'\n    \n${UPDATE_TESTS}}`, gradle));
}

function manifest(iconBasis) {
  const m = new TwaManifest({
    packageId: PAKET,
    host: HOST,
    name: WEB.name,
    launcherName: WEB.short_name,
    display: 'standalone',
    themeColor: WEB.theme_color, themeColorDark: WEB.theme_color,
    navigationColor: WEB.background_color, navigationColorDark: WEB.background_color,
    navigationDividerColor: WEB.background_color, navigationDividerColorDark: WEB.background_color,
    backgroundColor: WEB.background_color,
    enableNotifications: false,                 // Agora schickt keine Web-Push-Nachrichten
    startUrl: WEB.start_url,
    iconUrl: `${iconBasis}/icons/icon-512.png`,
    maskableIconUrl: `${iconBasis}/icons/icon-maskable-512.png`,
    splashScreenFadeOutDuration: 300,
    signingKey: { path: './android.keystore', alias: 'agora' },
    appVersionCode: versionCode(VERSION),
    appVersion: VERSION,
    shortcuts: WEB.shortcuts.map((s) => ({ name: s.name, shortName: s.short_name, url: seite(s.url), chosenIconUrl: `${iconBasis}${s.icons[0].src}` })),
    generatorApp: 'agora/mobil/scripts/twa-erzeugen.js (@bubblewrap/core 1.27.0)',
    webManifestUrl: seite('/manifest.webmanifest'),
    fallbackType: 'customtabs',
    features: {},
    enableSiteSettingsShortcut: true,
    isChromeOSOnly: false,
    isMetaQuest: false,
    fullScopeUrl: seite(WEB.scope),
    minSdkVersion: 24,                          // Android 7: WebRTC in Chrome, ältere Geräte nutzen den Browser
    orientation: 'default',
    fingerprints: [],
    additionalTrustedOrigins: [],
    retainedBundles: [],
  });
  return m;
}

(async () => {
  fs.mkdirSync(ZIEL, { recursive: true });
  const log = new ConsoleLog('twa');
  await new TwaGenerator().createTwaProject(ZIEL, manifest(ICONS_VON), log);
  gradleAnpassen(path.join(ZIEL, 'app', 'build.gradle'));
  if (path.resolve(ZIEL) !== path.resolve(BISHER)) updateEinsetzen(ZIEL);
  else console.warn('Ziel ist mobil/android selbst – Selbst-Update nicht eingesetzt (twa-erzeugen.sh benutzen)');
  // twa-manifest.json mit den öffentlichen Adressen (für spätere `bubblewrap update`)
  await manifest(`https://${HOST}`).saveToFile(path.join(ZIEL, 'twa-manifest.json'));
  console.log('fertig:', ZIEL);
})().catch((e) => { console.error(e); process.exit(1); });
