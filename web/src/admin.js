// Admin-Bereich (/admin, nur für Admins – der Server liefert sonst 404): Übersicht, Konten (suchen, sperren,
// 2FA zurücksetzen, löschen), Meldungen (bearbeiten mit Notiz), laufende Meetings (beenden), Fehler (Fehler-Monitoring),
// Protokoll (Filter). Alle Texte vom Server (auch Fehlermeldungen aus Browsern) nur als Textknoten (h()), nie als HTML.
import './admin.css';
import { $, $$, h, api, toast, blatt, bestaetigen, beschaeftigt, status, knopf } from './common.js';
import { t, gebiet, aktuelleSprache } from './i18n.js';
import { icon } from './icons.js';
import { groesseText, zeitText } from './helfer.js';
import { adminZahl } from './admin-format.js';

const ZONE = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Vienna'; } catch { return 'Europe/Vienna'; } })();
const zeit = (iso) => (iso ? zeitText(iso, ZONE) : '–');

// ---------------------------------------------------------------- Reiter
const REITER = ['uebersicht', 'konten', 'meldungen', 'meetings', 'orgs', 'fehler', 'status', 'protokoll'];
const LADEN = { uebersicht: uebersichtLaden, konten: () => kontenLaden(), meldungen: meldungenLaden, meetings: meetingsLaden, orgs: () => orgsLaden(), fehler: fehlerLaden,
  status: () => statusLaden(), protokoll: () => protokollLaden() };
function reiter(name, fokus = false) {
  if (!REITER.includes(name)) name = 'uebersicht';
  for (const r of REITER) {
    $(`#p-${r}`).hidden = r !== name;
    $(`#tab-${r}`).setAttribute('aria-selected', String(r === name));
    $(`#tab-${r}`).tabIndex = r === name ? 0 : -1;
  }
  if (fokus) $(`#tab-${name}`).focus();
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  LADEN[name]();
}
for (const r of REITER) $(`#tab-${r}`).addEventListener('click', () => reiter(r));
$('.admin-reiter').addEventListener('keydown', (e) => {
  const i = REITER.findIndex((r) => $(`#tab-${r}`).getAttribute('aria-selected') === 'true');
  if (e.key === 'ArrowRight') reiter(REITER[(i + 1) % REITER.length], true);
  if (e.key === 'ArrowLeft') reiter(REITER[(i + REITER.length - 1) % REITER.length], true);
});
addEventListener('hashchange', () => reiter(location.hash.slice(1)));

const fehlerZeile = (ul, e) => ul.replaceChildren(h('li', { class: 'leer' }, e.message));

// ---------------------------------------------------------------- Übersicht
function kachel(titel, wert, unter, art = '') {
  return h('div', { class: `admin-kachel${art ? ' ' + art : ''}` }, h('span', { class: 'titel' }, titel), h('b', {}, wert), unter ? h('span', { class: 'sec klein' }, unter) : null);
}

async function uebersichtLaden() {
  const box = $('#zahlen');
  try {
    const u = await api('/api/admin/uebersicht');
    $('#stand').textContent = t('admin.stand', { zeit: new Intl.DateTimeFormat(gebiet(), { timeStyle: 'short' }).format(new Date()) });
    meldungenZahl(u.meldungen_offen);
    fehlerZahl(u.fehler_offen);
    box.replaceChildren(
      kachel(t('admin.laufend'), adminZahl(u.laufend.meetings), u.laufend.livekit ? t('admin.teilnehmerLive', { n: adminZahl(u.laufend.teilnehmer) }) : t('admin.livekitAus'), u.laufend.livekit ? '' : 'warn'),
      kachel(t('admin.meetings7'), adminZahl(u.meetings.tage_7), t('admin.meetings30', { n: adminZahl(u.meetings.tage_30) })),
      kachel(t('admin.konten'), adminZahl(u.konten.bestaetigt), t('admin.kontenUnter', { gesamt: adminZahl(u.konten.gesamt), neu: adminZahl(u.konten.neu_7) })),
      kachel(t('admin.sicherheit'), adminZahl(u.konten.zwei_faktor), t('admin.sicherheitUnter', { gesperrt: adminZahl(u.konten.gesperrt) })),
      kachel(t('admin.aufnahmen'), groesseText(u.aufnahmen.belegt), t('admin.aufnahmenUnter', { n: adminZahl(u.aufnahmen.anzahl) })),
      kachel(t('admin.meldungenOffen'), adminZahl(u.meldungen_offen), t('admin.meldungenUnter'), u.meldungen_offen ? 'warn' : ''),
      kachel(t('fm.kachel'), adminZahl(u.fehler_offen), t('fm.kachelUnter'), u.fehler_offen ? 'warn' : ''),
      ...(u.online ? [kachel(t('admin.online'), adminZahl(u.online.konten), t('admin.onlineUnter', { n: adminZahl(u.online.meeting) }))] : []),
      ...(u.lizenz?.aktiv ? [lizenzKachel(u.lizenz)] : []),
    );
  } catch (e) { box.replaceChildren(h('p', { class: 'leer' }, e.message)); }
}

// Lizenz – nur auf selbst installierten Servern (AGORA_LIZENZ); nach Ablauf läuft Agora weiter, nur Updates sperrt der Installer
const datumKurz = (iso) => new Intl.DateTimeFormat(gebiet(), { dateStyle: 'medium' }).format(new Date(iso));
function lizenzGrund(l) {
  const vomServer = aktuelleSprache() === 'en' ? (l.message || l.meldung) : (l.meldung || l.message);
  if (vomServer) return vomServer;               // Text des Lizenzservers (nur als Textknoten)
  const k = `admin.lizenzGrund.${l.grund}`;
  const text = t(k);
  return text === k ? t('admin.lizenzGrund.andere', { grund: l.grund || '?' }) : text;
}
function lizenzKachel(l) {
  const wert = l.gueltig ? t('admin.lizenzGueltig') : l.grund === 'ausstehend' ? t('admin.lizenzOffen')
    : l.grund === 'abgelaufen' ? t('admin.lizenzAbgelaufen') : t('admin.lizenzUngueltig');
  const zeilen = [];
  if (l.gueltig) {
    const name = l.name || '–';
    zeilen.push(l.bis ? t('admin.lizenzBis', { datum: datumKurz(l.bis), name }) : t('admin.lizenzUnbegrenzt', { name }));
    if (l.hinweis && l.tage_rest !== null && l.tage_rest !== undefined) zeilen.push(t('admin.lizenzRest', { n: adminZahl(l.tage_rest) }));
  } else if (l.grund === 'netz') {
    zeilen.push(l.geprueft ? t('admin.lizenzNetzAus') : t('admin.lizenzNetz', { zeit: '–' }));
  } else {
    zeilen.push(lizenzGrund(l));
  }
  if (l.gueltig && l.nicht_erreichbar) zeilen.push(t('admin.lizenzNetz', { zeit: zeit(l.geprueft) }));
  if (!l.gueltig && l.grund !== 'ausstehend') zeilen.push(t('admin.lizenzWeiter', { url: l.anfrage_url }));
  const k = kachel(t('admin.lizenz'), wert, zeilen.join(' '), l.hinweis ? 'warn' : '');
  k.id = 'lizenz-kachel';
  const b = knopf(t('admin.lizenzPruefen'), { klasse: 'btn klein' });
  b.addEventListener('click', () => beschaeftigt(b, async () => {
    const neu = await api('/api/admin/lizenz/pruefen', { method: 'POST' });
    k.replaceWith(lizenzKachel(neu));
    toast(t('admin.lizenzGeprueft'));
  }));
  k.append(h('span', {}, b));
  return k;
}

function meldungenZahl(n) {
  const z = $('#meldungen-zahl');
  z.hidden = !n;
  z.textContent = String(n || '');
}

// ---------------------------------------------------------------- Konten
let suche = '', kontenSeite = 0;
$('#f-suche').addEventListener('submit', (e) => { e.preventDefault(); suche = $('#suche').value.trim(); kontenLaden(0); });

async function kontenLaden(seite = kontenSeite) {
  kontenSeite = seite;
  const ul = $('#liste-konten');
  try {
    const r = await api(`/api/admin/benutzer?${new URLSearchParams({ q: suche, seite })}`);
    $('#konten-info').textContent = t('admin.kontenGefunden', { n: adminZahl(r.gesamt) });
    ul.replaceChildren(...(r.benutzer.length ? r.benutzer.map(kontoEintrag) : [h('li', { class: 'leer' }, t('admin.keineKonten'))]));
    seiten($('#konten-seiten'), seite, (seite + 1) * r.seite_groesse < r.gesamt, kontenLaden);
  } catch (e) { fehlerZeile(ul, e); }
}

function seiten(box, seite, weitere, laden) {
  box.replaceChildren(...[      // replaceChildren/append(null) schriebe „null“ als Text
    seite > 0 ? knopf(t('admin.zurueck'), { klasse: 'btn klein', symbol: 'pfeilLinks', onclick: () => laden(seite - 1) }) : null,
    weitere ? knopf(t('admin.weiter'), { klasse: 'btn klein', symbol: 'pfeilRechts', onclick: () => laden(seite + 1) }) : null].filter(Boolean));
}

function kontoEintrag(b) {
  const marker = [];
  if (b.admin) marker.push(h('span', { class: 'marker ok' }, t('admin.istAdmin')));
  if (b.gesperrt) marker.push(h('span', { class: 'marker warn' }, t('admin.gesperrt')));
  if (!b.bestaetigt) marker.push(h('span', { class: 'marker' }, t('admin.unbestaetigt')));
  if (b.zwei_faktor) marker.push(h('span', { class: 'marker' }, t('admin.zweiFaktor')));
  const info = [t('admin.seit', { zeit: zeit(b.erstellt) }), t('admin.letzteAnmeldung', { zeit: zeit(b.letzte_anmeldung) }),
    t('admin.raeumeN', { n: b.raeume }), groesseText(b.aufnahmen_belegt)];
  const aktionen = h('div', { class: 'aktionen' });
  if (!b.admin) {
    aktionen.append(...[
      knopf(b.gesperrt ? t('admin.entsperren') : t('admin.sperren'), { klasse: 'btn klein' + (b.gesperrt ? '' : ' gefahr'), symbol: b.gesperrt ? 'schlossOffen' : 'schloss',
        dataset: { aktion: 'sperren' }, onclick: () => sperren(b) }),
      b.zwei_faktor ? knopf(t('admin.zweiFaktorZurueck'), { klasse: 'btn klein', onclick: () => zweiFaktorZurueck(b) }) : null,
      knopf(t('admin.loeschen'), { klasse: 'btn klein gefahr', symbol: 'muell', onclick: () => kontoLoeschen(b) })].filter(Boolean));
  }
  return h('li', { dataset: { konto: b.id } },
    h('div', { class: 'kopf' }, h('div', { class: 'text' },
      h('span', { class: 'name' }, b.name, h('span', { class: 'sec' }, ` · #${b.id}`)),
      h('span', { class: 'info mono' }, b.email),
      h('span', { class: 'info' }, info.join(' · ')))),
    marker.length ? h('div', { class: 'zeile' }, marker) : null,
    aktionen);
}

async function sperren(b) {
  const an = !b.gesperrt;
  if (an && !await bestaetigen(t('admin.sperrenTitel', { name: b.name }), t('admin.sperrenText'), { ja: t('admin.sperren'), gefahr: true })) return;
  await beschaeftigt(null, async () => {
    await api(`/api/admin/benutzer/${b.id}/sperren`, { methode: 'POST', json: { an } });
    toast(an ? t('admin.gesperrtOk', { name: b.name }) : t('admin.entsperrtOk', { name: b.name }), 'ok');
    kontenLaden();
  });
}

async function zweiFaktorZurueck(b) {
  if (!await bestaetigen(t('admin.zweiFaktorZurueck'), t('admin.zweiFaktorZurueckText', { name: b.name }), { ja: t('admin.zuruecksetzen'), gefahr: true })) return;
  await beschaeftigt(null, async () => { await api(`/api/admin/benutzer/${b.id}/2fa-zuruecksetzen`, { methode: 'POST' }); toast(t('admin.erledigt'), 'ok'); kontenLaden(); });
}

function kontoLoeschen(b) {
  const { inhalt, schliessen } = blatt(t('admin.loeschenTitel', { name: b.name }));
  const st = h('div', { class: 'status', role: 'status', hidden: true });
  const feld = h('input', { name: 'email', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'none', required: true });
  const f = h('form', { class: 'formular' },
    h('p', { class: 'sec' }, t('admin.loeschenText')),
    h('label', { class: 'feld' }, h('span', {}, t('admin.loeschenEmail', { email: b.email })), feld),
    st,
    h('div', { class: 'knoepfe' }, h('button', { type: 'button', class: 'btn', onclick: schliessen }, t('allg.abbrechen')),
      h('button', { type: 'submit', class: 'btn gefahr voll' }, t('admin.endgueltigLoeschen'))));
  inhalt.append(f);
  feld.focus();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (feld.value.trim().toLowerCase() !== b.email.toLowerCase()) { status(st, t('admin.loeschenFalsch'), 'err'); return; }
    beschaeftigt(f.querySelector('button[type="submit"]'), async () => {
      await api(`/api/admin/benutzer/${b.id}`, { methode: 'DELETE' });
      schliessen();
      toast(t('admin.geloescht'), 'ok');
      kontenLaden();
    }, st);
  });
}

// ---------------------------------------------------------------- Meldungen
for (const r of $$('input[name="m-status"]')) r.addEventListener('change', meldungenLaden);

async function meldungenLaden() {
  const ul = $('#liste-meldungen');
  const st = $('input[name="m-status"]:checked').value;
  try {
    const { meldungen } = await api(`/api/admin/meldungen?status=${st}`);
    if (st === 'offen') meldungenZahl(meldungen.length);
    ul.replaceChildren(...(meldungen.length ? meldungen.map(meldungEintrag) : [h('li', { class: 'leer' }, t('admin.keineMeldungen'))]));
  } catch (e) { fehlerZeile(ul, e); }
}

function meldungEintrag(m) {
  const wer = (name, k) => `${name}${k ? ` (${k.email}${k.gesperrt ? `, ${t('admin.gesperrt')}` : ''})` : ` (${t('admin.gast')})`}`;
  return h('li', { class: 'admin-meldung', dataset: { meldung: m.id } },
    h('div', { class: 'kopf' },
      h('div', { class: 'symbol', html: icon('flagge') }),
      h('div', { class: 'text' },
        h('span', { class: 'name' }, m.grund_text, h('span', { class: 'sec' }, ` · #${m.id}`)),
        h('span', { class: 'info' }, `${zeit(m.zeit)} · ${m.raum_titel || ''} `, h('span', { class: 'mono' }, m.raum_code)))),
    h('dl', { class: 'admin-dl' },
      h('dt', {}, t('admin.gemeldet')), h('dd', {}, wer(m.ziel_name, m.ziel_konto)),
      h('dt', {}, t('admin.von')), h('dd', {}, wer(m.von_name, m.von_konto)),
      m.text ? [h('dt', {}, t('admin.textFeld')), h('dd', { class: 'admin-text' }, m.text)] : null,
      m.notiz ? [h('dt', {}, t('admin.notiz')), h('dd', {}, `${m.notiz} (${zeit(m.bearbeitet)})`)] : null),
    h('div', { class: 'aktionen' },
      m.status === 'offen'
        ? knopf(t('admin.bearbeiten'), { klasse: 'btn primary klein', symbol: 'haken', onclick: () => meldungDialog(m) })
        : h('span', { class: 'marker ok' }, t('admin.erledigtMarker')),
      m.status !== 'offen' ? knopf(t('admin.wiederOeffnen'), { klasse: 'btn klein', onclick: () => meldungSetzen(m, 'offen', m.notiz) }) : null,
      m.ziel_konto ? knopf(t('admin.kontoZeigen'), { klasse: 'btn klein', symbol: 'person', onclick: () => { suche = m.ziel_konto.email; $('#suche').value = suche; reiter('konten'); } }) : null));
}

function meldungDialog(m) {
  const { inhalt, schliessen } = blatt(t('admin.meldungTitel', { id: m.id }));
  const st = h('div', { class: 'status', role: 'status', hidden: true });
  const notiz = h('textarea', { name: 'notiz', rows: '3', maxlength: '2000', placeholder: t('admin.notizPlatzhalter') }, m.notiz || '');
  const f = h('form', { class: 'formular' },
    h('p', { class: 'sec' }, `${m.grund_text}: ${m.ziel_name}`),
    h('label', { class: 'feld' }, h('span', {}, t('admin.notiz')), notiz),
    st,
    h('div', { class: 'knoepfe' }, h('button', { type: 'button', class: 'btn', onclick: schliessen }, t('allg.abbrechen')),
      h('button', { type: 'submit', class: 'btn primary' }, t('admin.abschliessen'))));
  inhalt.append(f);
  notiz.focus();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    beschaeftigt(f.querySelector('button[type="submit"]'), async () => { await meldungSetzen(m, 'erledigt', notiz.value.trim()); schliessen(); }, st);
  });
}

async function meldungSetzen(m, st, notiz) {
  await api(`/api/admin/meldungen/${m.id}`, { methode: 'POST', json: { status: st, notiz: notiz || '' } });
  toast(t('admin.erledigt'), 'ok');
  meldungenLaden();
}

// ---------------------------------------------------------------- Meetings
$('#meetings-neu').addEventListener('click', meetingsLaden);

async function meetingsLaden() {
  const ul = $('#liste-meetings');
  try {
    const { meetings } = await api('/api/admin/meetings');
    ul.replaceChildren(...(meetings.length ? meetings.map((r) => h('li', { dataset: { code: r.code } },
      h('div', { class: 'kopf' }, h('div', { class: 'text' },
        h('span', { class: 'name' }, r.titel),
        h('span', { class: 'info' }, [t('admin.seit', { zeit: zeit(r.gestartet) }), t('admin.teilnehmerN', { n: r.teilnehmer }),
          `${r.besitzer_name} (${r.besitzer_email})`].join(' · ')),
        h('span', { class: 'info mono' }, r.code))),
      r.aufnahme ? h('div', { class: 'zeile' }, h('span', { class: 'marker warn' }, t('admin.aufnahmeLaeuft'))) : null,
      h('div', { class: 'aktionen' }, knopf(t('admin.meetingBeenden'), { klasse: 'btn klein gefahr', symbol: 'auflegen', onclick: () => meetingBeenden(r) }))))
      : [h('li', { class: 'leer' }, t('admin.keineMeetings'))]));
  } catch (e) { fehlerZeile(ul, e); }
}

async function meetingBeenden(r) {
  if (!await bestaetigen(t('admin.meetingBeenden'), t('admin.meetingBeendenText', { titel: r.titel }), { ja: t('admin.meetingBeenden'), gefahr: true })) return;
  await beschaeftigt(null, async () => { await api(`/api/admin/meetings/${r.code}/beenden`, { methode: 'POST' }); toast(t('admin.erledigt'), 'ok'); meetingsLaden(); });
}

// ---------------------------------------------------------------- Fehler (Fehler-Monitoring)
for (const r of $$('input[name="f-status"]')) r.addEventListener('change', fehlerLaden);

function fehlerZahl(n) {
  const z = $('#fehler-zahl');
  z.hidden = !n;
  z.textContent = String(n || '');
}

/** {schluessel: anzahl} → „Chrome 3 · Safari 1“ (absteigend). */
const zaehlerText = (d) => Object.entries(d || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ');

async function fehlerLaden() {
  const ul = $('#liste-fehler');
  const st = $('input[name="f-status"]:checked').value;
  try {
    const r = await api(`/api/admin/fehler?status=${st}`);
    fehlerZahl(r.offen);
    ul.replaceChildren(...(r.gruppen.length ? r.gruppen.map(fehlerEintrag) : [h('li', { class: 'leer' }, t('fm.keine'))]));
  } catch (e) { fehlerZeile(ul, e); }
}

function fehlerEintrag(g) {
  return h('li', { class: 'admin-fehler', dataset: { fehler: g.id } },
    h('div', { class: 'kopf' }, h('div', { class: 'text' },
      h('span', { class: 'name admin-text' }, g.nachricht),
      h('span', { class: 'info' }, [t('fm.anzahl', { n: adminZahl(g.anzahl) }), t('fm.zuletzt', { zeit: zeit(g.zuletzt) }), t('fm.erstmals', { zeit: zeit(g.erstmals) })].join(' · ')),
      g.ort ? h('span', { class: 'info mono admin-text' }, g.ort) : null)),
    h('div', { class: 'zeile' },
      h('span', { class: 'marker' }, t(`fm.quelle.${g.quelle}`)), h('span', { class: 'marker' }, t(`fm.art.${g.art}`)),
      g.version ? h('span', { class: 'marker mono' }, g.version) : null,
      Object.keys(g.browser).length ? h('span', { class: 'marker' }, zaehlerText(g.browser)) : null,
      g.erledigt ? h('span', { class: 'marker ok' }, t('fm.erledigtSeit', { zeit: zeit(g.erledigt) })) : null),
    h('div', { class: 'aktionen' },
      knopf(t('fm.details'), { klasse: 'btn klein', dataset: { aktion: 'details' }, onclick: () => fehlerDetails(g) }),
      g.erledigt
        ? knopf(t('admin.wiederOeffnen'), { klasse: 'btn klein', onclick: () => fehlerSetzen(g, false) })
        : knopf(t('fm.erledigen'), { klasse: 'btn primary klein', symbol: 'haken', dataset: { aktion: 'erledigen' }, onclick: () => fehlerSetzen(g, true) }),
      knopf(t('admin.loeschen'), { klasse: 'btn klein gefahr', symbol: 'muell', onclick: () => fehlerLoeschen(g) })));
}

async function fehlerDetails(g) {
  await beschaeftigt(null, async () => {
    const { gruppe: x } = await api(`/api/admin/fehler/${g.id}`);
    const { inhalt } = blatt(`#${x.id} · ${t(`fm.art.${x.art}`)}`, { breit: true });
    inhalt.append(
      h('p', { class: 'admin-text' }, x.nachricht),
      h('dl', { class: 'admin-dl' },
        h('dt', {}, t('fm.ort')), h('dd', { class: 'mono admin-text' }, x.ort || '–'),
        h('dt', {}, t('fm.seite')), h('dd', { class: 'mono admin-text' }, x.seite || '–'),
        h('dt', {}, t('fm.versionen')), h('dd', {}, zaehlerText(x.versionen) || '–'),
        h('dt', {}, t('fm.browser')), h('dd', {}, zaehlerText(x.browser) || '–'),
        h('dt', {}, t('fm.auftreten')), h('dd', {}, [t('fm.anzahl', { n: adminZahl(x.anzahl) }), t('fm.erstmals', { zeit: zeit(x.erstmals) }), t('fm.zuletzt', { zeit: zeit(x.zuletzt) })].join(' · '))),
      h('h4', {}, t('fm.stapel')),
      x.stapel ? h('pre', { class: 'admin-stapel mono' }, x.stapel) : h('p', { class: 'sec' }, t('fm.keinStapel')));
  });
}

async function fehlerSetzen(g, erledigt) {
  await beschaeftigt(null, async () => {
    await api(`/api/admin/fehler/${g.id}`, { methode: 'POST', json: { erledigt } });
    toast(t('admin.erledigt'), 'ok');
    fehlerLaden();
  });
}

async function fehlerLoeschen(g) {
  if (!await bestaetigen(t('fm.loeschenTitel'), t('fm.loeschenText'), { ja: t('admin.loeschen'), gefahr: true })) return;
  await beschaeftigt(null, async () => { await api(`/api/admin/fehler/${g.id}`, { methode: 'DELETE' }); fehlerLaden(); });
}

// ---------------------------------------------------------------- Organisationen (nur ansehen)
let orgSuche = '';
$('#f-org-suche').addEventListener('submit', (e) => { e.preventDefault(); orgSuche = $('#org-suche').value.trim(); orgsLaden(); });

async function orgsLaden() {
  const ul = $('#liste-admin-orgs');
  try {
    const r = await api(`/api/admin/orgs?${new URLSearchParams({ q: orgSuche })}`);
    $('#orgs-info').textContent = t('admin.orgsGesamt', { n: adminZahl(r.gesamt) });
    ul.replaceChildren(...(r.orgs.length ? r.orgs.map((o) => {
      const punkt = h('span', { class: 'admin-org-punkt', 'aria-hidden': 'true' });
      punkt.style.background = o.farbe;
      return h('li', { dataset: { org: o.slug } },
        h('div', { class: 'kopf' }, h('div', { class: 'text' },
          h('span', { class: 'name' }, punkt, o.name, h('span', { class: 'sec' }, ` · #${o.id}`)),
          h('span', { class: 'info mono' }, o.slug),
          h('span', { class: 'info' }, [t('admin.seit', { zeit: zeit(o.erstellt) }), t('admin.orgMitglieder', { n: o.mitglieder }),
            t('admin.raeumeN', { n: o.raeume }), `${groesseText(o.belegt)} / ${groesseText(o.kontingent)}`].join(' · ')),
          o.owner ? h('span', { class: 'info' }, t('admin.orgOwner', { name: o.owner.name, email: o.owner.email })) : null)),
        o.domain ? h('div', { class: 'zeile' }, h('span', { class: 'marker' }, t('admin.orgDomain', { domain: o.domain }))) : null);
    }) : [h('li', { class: 'leer' }, t('admin.keineOrgs'))]));
  } catch (e) { fehlerZeile(ul, e); }
}

// ---------------------------------------------------------------- Status-Seite: Meldungen (Störung, Wartung, Hinweis)
const STATUS_DIENSTE = ['app', 'medien', 'mail'];
let statusArten = { stoerung: ['untersuchung', 'erkannt', 'beobachtung', 'behoben'], wartung: ['geplant', 'laeuft', 'abgeschlossen'], hinweis: ['aktiv', 'abgeschlossen'] };
$('#status-neu').addEventListener('click', () => statusDialog());

async function statusLaden() {
  const ul = $('#liste-status-meldungen');
  try {
    const r = await api('/api/admin/status/meldungen');
    statusArten = r.arten || statusArten;
    ul.replaceChildren(...(r.meldungen.length ? r.meldungen.map((m) => h('li', { dataset: { statusMeldung: m.id } },
      h('div', { class: 'kopf' }, h('div', { class: 'text' },
        h('span', { class: 'name' }, m.titel),
        h('span', { class: 'info' }, [zeit(m.beginn), m.ende ? zeit(m.ende) : null].filter(Boolean).join(' – ')))),
      h('div', { class: 'zeile' }, h('span', { class: 'marker' }, t(`status.art.${m.art}`)),
        h('span', { class: `marker ${['behoben', 'abgeschlossen'].includes(m.zustand) ? 'ok' : 'warn'}` }, t(`status.mz.${m.zustand}`)),
        m.dienste.map((x) => h('span', { class: 'marker' }, t(`status.dienst.${x}`)))),
      m.text ? h('p', { class: 'sec klein admin-text' }, m.text) : null,
      h('div', { class: 'aktionen' },
        knopf(t('admin.bearbeiten'), { klasse: 'btn klein', symbol: 'stift', onclick: () => statusDialog(m) }),
        knopf(t('admin.loeschen'), { klasse: 'btn klein gefahr', symbol: 'muell', onclick: async () => {
          if (!await bestaetigen(t('status.loeschenTitel'), m.titel, { ja: t('admin.loeschen'), gefahr: true })) return;
          await beschaeftigt(null, async () => { await api(`/api/admin/status/meldungen/${m.id}`, { methode: 'DELETE' }); statusLaden(); });
        } }))))
      : [h('li', { class: 'leer' }, t('status.keineMeldungen'))]));
  } catch (e) { fehlerZeile(ul, e); }
}

/** ISO (UTC) → Wert für <input type="datetime-local"> in der Zeitzone des Browsers – und zurück. */
const lokal = (iso) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const utc = (wert) => (wert ? new Date(wert).toISOString().replace(/\.\d{3}Z$/, 'Z') : null);

function statusDialog(m = null) {
  const { inhalt, schliessen } = blatt(m ? t('status.bearbeitenTitel') : t('status.neu'));
  const st = h('div', { class: 'status', role: 'status', hidden: true });
  const art = m?.art || 'stoerung';
  const zustandWahl = h('select', { name: 'zustand' });
  const zustaendeFuellen = (a, wert) => zustandWahl.replaceChildren(...statusArten[a].map((z) => h('option', { value: z, selected: z === wert }, t(`status.mz.${z}`))));
  const f = h('form', { class: 'formular', novalidate: true },
    h('div', { class: 'zwei' },
      h('label', { class: 'feld' }, h('span', {}, t('status.feldArt')),
        h('select', { name: 'art', onchange: (e) => zustaendeFuellen(e.currentTarget.value) }, Object.keys(statusArten).map((a) => h('option', { value: a, selected: a === art }, t(`status.art.${a}`))))),
      h('label', { class: 'feld' }, h('span', {}, t('status.feldZustand')), zustandWahl)),
    h('label', { class: 'feld' }, h('span', {}, t('status.feldTitel')), h('input', { name: 'titel', required: true, maxlength: '140', value: m?.titel || '' })),
    h('label', { class: 'feld' }, h('span', {}, t('status.feldText')), h('textarea', { name: 'text', rows: '4', maxlength: '4000' }, m?.text || '')),
    h('fieldset', { class: 'feld ohne-rahmen' }, h('legend', {}, h('b', {}, t('status.feldDienste'))),
      h('div', { class: 'zeile' }, STATUS_DIENSTE.map((x) => h('label', { class: 'admin-check' },
        h('input', { type: 'checkbox', name: 'dienst', value: x, checked: m?.dienste.includes(x) }), ' ', t(`status.dienst.${x}`))))),
    h('div', { class: 'zwei' },
      h('label', { class: 'feld' }, h('span', {}, t('status.feldBeginn')), h('input', { name: 'beginn', type: 'datetime-local', value: lokal(m?.beginn) })),
      h('label', { class: 'feld' }, h('span', {}, t('status.feldEnde')), h('input', { name: 'ende', type: 'datetime-local', value: lokal(m?.ende) }))),
    h('small', { class: 'sec' }, t('status.zeitHinweis')),
    st,
    h('div', { class: 'knoepfe' }, h('button', { type: 'button', class: 'btn', onclick: schliessen }, t('allg.abbrechen')),
      h('button', { type: 'submit', class: 'btn primary' }, t('allg.speichern'))));
  zustaendeFuellen(art, m?.zustand);
  inhalt.append(f);
  f.titel.focus();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!f.titel.value.trim()) { status(st, t('status.titelFehlt'), 'err'); return; }
    const json = { art: f.art.value, zustand: f.zustand.value, titel: f.titel.value.trim(), text: f.text.value.trim(),
      dienste: [...f.querySelectorAll('[name=dienst]:checked')].map((x) => x.value), ende: utc(f.ende.value) };
    if (f.beginn.value) json.beginn = utc(f.beginn.value);
    beschaeftigt(f.querySelector('button[type="submit"]'), async () => {
      if (m) await api(`/api/admin/status/meldungen/${m.id}`, { methode: 'PATCH', json });
      else await api('/api/admin/status/meldungen', { methode: 'POST', json });
      schliessen(); toast(t('admin.erledigt'), 'ok'); statusLaden();
    }, st);
  });
}

// ---------------------------------------------------------------- Protokoll
let protokollSeite = 0;
$('#f-protokoll').addEventListener('submit', (e) => { e.preventDefault(); protokollLaden(0); });

async function protokollLaden(seite = protokollSeite) {
  protokollSeite = seite;
  const f = $('#f-protokoll');
  const params = new URLSearchParams({ q: f.q.value.trim(), benutzer: f.benutzer.value.trim(), raum: f.raum.value.trim(), seite });
  if (f.nur_admin.checked) params.set('nur_admin', '1');
  const tb = $('#tabelle-protokoll tbody');
  try {
    const r = await api(`/api/admin/protokoll?${params}`);
    tb.replaceChildren(...(r.eintraege.length ? r.eintraege.map((x) => h('tr', { class: x.ereignis.startsWith('Admin:') ? 'admin-zeile' : '' },
      h('td', { class: 'nowrap' }, zeit(x.zeit)),
      h('td', {}, x.email || (x.benutzer_id ? `#${x.benutzer_id}` : '–')),
      h('td', { class: 'mono' }, x.raum_code || ''),
      h('td', {}, x.ereignis))) : [h('tr', {}, h('td', { colspan: '4', class: 'leer' }, t('admin.keineEintraege')))]));
    seiten($('#protokoll-seiten'), seite, r.weitere, protokollLaden);
  } catch (e) { tb.replaceChildren(h('tr', {}, h('td', { colspan: '4', class: 'leer' }, e.message))); }
}

// ---------------------------------------------------------------- Start
reiter(location.hash.slice(1));
