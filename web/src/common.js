// Gemeinsam für alle Seiten:
//  • Hell/Dunkel kommt aus /modus.js (slxt-Standard: dunkel, Wahl in localStorage „modus“). Wir ersetzen nur die
//    Animation des Schalters durch die Kreisblende vom Schalter aus (View Transitions, 0,6 s); ohne Unterstützung oder
//    bei „Bewegung reduzieren“ wechselt modus.js sofort.
//  • Himmel wie auf slxt.dev (himmel.js): Nebel, zwei Sternlagen, Funkeln, Sternschnuppen. Im Meeting ruht er (ruhe(true)).
//  • Bewegung (bewegung.js): Auftauchen beim Scrollen, Seiten-/Ansichtswechsel – eine Kurve, 200/400/700 ms, nur transform/opacity.
//  • Hilfe-Links (data-hilfe) zeigen auf die Hilfe-Seite in der aktiven Sprache (hilfe.js).
//  • Sprache: Wahl „Deutsch ▾“/„English ▾“ (zeigt die aktuelle Sprache) neben Hell/Dunkel, Konto-Sprache für Angemeldete (ADR 0006)
//  • Fehler-Monitoring: JS-Fehler und API-Antworten ≥ 500 gehen (gesäubert) an /api/fehlerbericht (fehlerbericht.js).
//  • API-Helfer (X-Agora gegen CSRF, Accept-Language = aktive Sprache → Fehlermeldungen in dieser Sprache), Upload mit Fortschritt, Toasts, Dialoge, DOM-Helfer.
import './app.css';
import { t, seiteUebersetzen, aktuelleSprache, spracheWechseln, SPRACHEN } from './i18n.js';
import { hilfeLinksSetzen } from './hilfe.js';
import { icon } from './icons.js';
import { pwaStarten } from './pwa.js';
import { fehlerMonitoringStarten, apiFehlerMelden } from './fehlerbericht.js';
import { himmelRuhe } from './himmel.js';
import { bewegungStarten } from './bewegung.js';
import { ausklappMenue, menuePunkt } from './ausklapp.js';

const d = document.documentElement;
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------- Hell/Dunkel mit Kreisblende
// Im Capture-Schritt am window abfangen, damit der Klick-Handler von modus.js (Überblendung) nicht zusätzlich läuft.
window.addEventListener('click', (e) => {
  const knopf = e.target.closest?.('[data-modus-schalter]');
  const M = window.slxtModus;
  if (!knopf || !M || !document.startViewTransition || ruhig.matches) return;
  e.preventDefault();
  e.stopPropagation();
  const r = knopf.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  d.classList.add('kreis-wechsel', 'modus-wechsel');
  const vt = document.startViewTransition(() => M.wechseln());
  vt.ready.then(() => {
    d.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 600, easing: 'cubic-bezier(.2, .8, .2, 1)', pseudoElement: '::view-transition-new(root)' });
  }).catch(() => {});
  vt.finished.catch(() => {}).finally(() => d.classList.remove('kreis-wechsel', 'modus-wechsel'));
}, true);

// ---------------------------------------------------------------- Himmel (himmel.js) + Bewegung (bewegung.js)
/** Ruhe (im Meeting): keine Schnuppen, Funkeln/Nebel angehalten, keine Unschärfe – spart Akku/CPU neben dem Video. */
export function ruhe(an) { himmelRuhe(an); }

// ---------------------------------------------------------------- API

export class ApiFehler extends Error {
  constructor(text, status, daten = {}) { super(text); this.status = status; this.daten = daten; }
}

/** fetch auf die eigene Herkunft: X-Agora gegen CSRF, JSON rein/raus, Fehler als ApiFehler mit deutschem Text. */
export async function api(pfad, { methode = 'GET', json, body, header = {}, signal } = {}) {
  let r;
  try {
    r = await fetch(pfad, {
      method: methode, credentials: 'same-origin', signal, cache: 'no-store',
      headers: { 'Accept-Language': aktuelleSprache(), ...(methode !== 'GET' ? { 'X-Agora': '1' } : {}), ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...header },
      body: json !== undefined ? JSON.stringify(json) : body,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiFehler(t('fehler.verbindung'), 0);
  }
  if (r.status >= 500) apiFehlerMelden(methode, pfad, r.status);
  const daten = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiFehler(daten.fehler || (r.status === 429 ? t('fehler.zuViele') : t('fehler.status', { status: r.status })), r.status, daten);
  return daten;
}

/** Hochladen mit Fortschritt (XMLHttpRequest – fetch kennt keinen Upload-Fortschritt). Gibt {promise, abbrechen} zurück. */
export function hochladen(pfad, daten, header = {}, fortschritt) {
  const x = new XMLHttpRequest();
  const promise = new Promise((ok, nein) => {
    x.open('POST', pfad);
    x.withCredentials = true;
    x.setRequestHeader('X-Agora', '1');
    x.setRequestHeader('Accept-Language', aktuelleSprache());
    for (const [k, v] of Object.entries(header)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => e.lengthComputable && fortschritt?.(e.loaded / e.total, e.loaded, e.total);
    x.onload = () => {
      if (x.status >= 500) apiFehlerMelden('POST', pfad, x.status);
      let d = {};
      try { d = JSON.parse(x.responseText); } catch { /* leer */ }
      if (x.status >= 200 && x.status < 300) ok(d); else nein(new ApiFehler(d.fehler || t('fehler.status', { status: x.status }), x.status, d));
    };
    x.onerror = () => nein(new ApiFehler(t('fehler.verbindung'), 0));
    x.onabort = () => nein(new ApiFehler(t('fehler.abgebrochen'), 0));
    x.send(daten);
  });
  return { promise, abbrechen: () => x.abort() };
}

let angemeldet = false;

/**
 * Angemeldet? → ich oder null (Fehler beim Server zählen als „nicht angemeldet“).
 * Für Angemeldete gilt die Sprache aus dem Konto: Weicht sie ab, wird sie gemerkt und die Seite neu geladen
 * (nur wenn der Browser speichern kann – sonst bliebe es eine Schleife).
 */
export async function ichLaden() {
  let ich = null;
  try { const r = await api('/api/konto/ich'); ich = r.angemeldet ? r.ich : null; } catch { return null; }
  angemeldet = !!ich;
  if (ich && SPRACHEN.includes(ich.sprache) && ich.sprache !== aktuelleSprache() && !new URLSearchParams(location.search).has('sprache')) {
    if (spracheWechseln(ich.sprache)) await new Promise(() => {});    // Seite lädt neu
  }
  return ich;
}

/** Sprache wählen (Schalter, Profil): im Konto speichern (falls angemeldet), merken, neu laden. */
export async function spracheWaehlen(neu, { imKonto = angemeldet } = {}) {
  if (imKonto) { try { await api('/api/konto/ich', { methode: 'PATCH', json: { sprache: neu } }); } catch { /* trotzdem lokal */ } }
  if (!spracheWechseln(neu)) toast(t('sprache.nichtGespeichert'), 'err');
}

// ---------------------------------------------------------------- Sprachwahl (Umbau 2026-12)
// „Deutsch ▾“ / „English ▾“ (zeigt die AKTUELLE Sprache, am Handy „DE ▾“) vor jedem Hell/Dunkel-Schalter in der
// Kopfzeile (.bar); öffnet ein kleines Menü mit beiden Sprachen (je in ihrer eigenen Sprache, lang-Attribut, Häkchen).
// Zugänglicher Name aus dem Inhalt: „Sprache: Deutsch – Sprache wählen“ – der lange Name bleibt auch am Handy für
// Screenreader (dort nur optisch versteckt), das Kürzel „DE“ ist aria-hidden. Im Meeting (eigene Kopfleiste) nicht –
// ein Wechsel lädt die Seite neu.
const SPRACH_NAMEN = { de: ['Deutsch', 'DE'], en: ['English', 'EN'] };
function sprachSchalter() {
  for (const m of document.querySelectorAll('.bar [data-modus-schalter]')) {
    if (m.parentElement.querySelector('[data-sprach-schalter]')) continue;
    const jetzt = aktuelleSprache();
    const b = h('button', { type: 'button', class: 'pille-link sprach-schalter', 'data-sprach-schalter': jetzt },
      h('span', { class: 'nur-sr' }, `${t('sprache.knopfVor')} `),
      h('span', { class: 'sprache-lang' }, SPRACH_NAMEN[jetzt][0]),
      h('span', { class: 'sprache-kurz', 'aria-hidden': 'true' }, SPRACH_NAMEN[jetzt][1]),
      h('span', { class: 'nur-sr' }, ` – ${t('sprache.waehlen')}`));
    b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
    const menue = h('div', { class: 'sprach-menue' }, SPRACHEN.map((s) => {
      const p = menuePunkt(h('button', { type: 'button', lang: s, 'data-sprache': s, onclick: () => { if (s !== jetzt) spracheWaehlen(s); } },
        h('span', { class: 'sprache-kuerzel', 'aria-hidden': 'true' }, SPRACH_NAMEN[s][1]), SPRACH_NAMEN[s][0]));
      p.setAttribute('role', 'menuitemradio');
      p.setAttribute('aria-checked', String(s === jetzt));
      return p;
    }));
    m.before(b);
    document.body.append(menue);
    ausklappMenue(b, menue, { label: t('sprache.label') });
  }
}

// ---------------------------------------------------------------- DOM

export const $ = (sel, wurzel = document) => wurzel.querySelector(sel);
export const $$ = (sel, wurzel = document) => [...wurzel.querySelectorAll(sel)];

/**
 * Element bauen: h('button', {class: 'btn', onclick, 'aria-label': '…'}, 'Text', kind, …).
 * Texte werden als Textknoten eingefügt (nie als HTML). Nur `html:` setzt innerHTML – ausschließlich für Symbole.
 */
export function h(tag, attrs = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'html') el.innerHTML = v;
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const k of kinder.flat()) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}

/** Knopf mit Symbol + Text (oder nur Symbol mit aria-label). */
export function knopf(text, { symbol, klasse = 'btn', titel, ...rest } = {}) {
  const b = h('button', { type: 'button', class: klasse, ...rest });
  if (symbol) b.insertAdjacentHTML('beforeend', icon(symbol));
  if (text && !rest['aria-label']) b.append(h('span', {}, text));
  else if (text) b.append(h('span', { class: 'nur-sr' }, text));
  if (titel) b.title = titel;
  return b;
}

export function status(el, text, art = '') {
  el.hidden = false;
  el.className = 'status' + (art ? ' ' + art : '');
  el.textContent = text;
}

// ---------------------------------------------------------------- Toasts

let toastBox = null;
/** Kurze Mitteilung oben (aria-live). aktion = {text, fn} für einen Knopf. dauer 0 = bleibt bis zum Klick. */
export function toast(text, art = '', { dauer = 4500, aktion } = {}) {
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  const el = h('div', { class: 'toast' + (art ? ' ' + art : '') }, h('span', {}, text));
  const weg = () => { el.classList.add('weg'); setTimeout(() => el.remove(), 260); };
  if (aktion) el.append(h('button', { type: 'button', class: 'btn', onclick: () => { weg(); aktion.fn(); } }, aktion.text));
  el.append(h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('allg.schliessen'), html: icon('schliessen'), onclick: weg }));
  toastBox.append(el);
  while (toastBox.children.length > 4) toastBox.firstElementChild.remove();
  if (dauer) setTimeout(weg, dauer);
  return weg;
}

// ---------------------------------------------------------------- Dialoge

/** Leeren Blatt-Dialog bauen: {dialog, inhalt, schliessen}. Wird beim Schließen entfernt. */
export function blatt(titel, { breit = false, onclose } = {}) {
  const inhalt = h('div', { class: 'formular' });
  const titelId = 'dlg-' + Math.random().toString(36).slice(2, 8);
  const dialog = h('dialog', { class: 'blatt' + (breit ? ' breit' : ''), 'aria-labelledby': titelId },
    h('div', { class: 'blatt-kopf' }, h('h3', { id: titelId }, titel),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('allg.schliessen'), html: icon('schliessen'), onclick: () => dialog.close() })),
    inhalt);
  dialog.addEventListener('close', () => { onclose?.(); dialog.remove(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });   // Klick auf den Hintergrund
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, inhalt, schliessen: () => dialog.close() };
}

/** Bestätigen-Dialog → Promise<boolean>. */
export function bestaetigen(titel, text, { ja = t('allg.ok'), nein = t('allg.abbrechen'), gefahr = false } = {}) {
  return new Promise((fertig) => {
    let ergebnis = false;
    const { inhalt, schliessen } = blatt(titel, { onclose: () => fertig(ergebnis) });
    if (text) inhalt.append(h('p', { class: 'sec' }, text));
    const jaKnopf = h('button', { type: 'button', class: 'btn ' + (gefahr ? 'gefahr voll' : 'primary'), onclick: () => { ergebnis = true; schliessen(); } }, ja);
    inhalt.append(h('div', { class: 'knoepfe' }, h('button', { type: 'button', class: 'btn', onclick: schliessen }, nein), jaKnopf));
    jaKnopf.focus();
  });
}

/** In die Zwischenablage (mit Rückmeldung). */
export async function kopieren(text, meldung = t('allg.kopiert')) {
  try { await navigator.clipboard.writeText(text); toast(meldung, 'ok', { dauer: 2500 }); return true; } catch {
    const feld = h('textarea', { style: { position: 'fixed', opacity: '0' } }, text);
    document.body.append(feld); feld.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* nichts */ }
    feld.remove();
    toast(ok ? meldung : t('allg.kopierenFehler'), ok ? 'ok' : 'err', { dauer: 3000 });
    return ok;
  }
}

/** Während einer Aktion Knopf sperren und Text ändern; Fehler landen als Toast/Status. */
export async function beschaeftigt(knopfEl, fn, statusEl) {
  const alt = knopfEl?.innerHTML;
  if (knopfEl) { knopfEl.disabled = true; knopfEl.setAttribute('aria-busy', 'true'); }
  try { return await fn(); } catch (e) {
    const text = e instanceof ApiFehler ? e.message : t('fehler.allgemein', { text: e?.message || '' });
    if (statusEl) status(statusEl, text, 'err'); else toast(text, 'err');
    return undefined;
  } finally {
    if (knopfEl) { knopfEl.disabled = false; knopfEl.removeAttribute('aria-busy'); if (alt !== undefined) knopfEl.innerHTML = alt; }
  }
}

/** Bildschirm wach halten (Screen Wake Lock); gibt das Lock oder null zurück. */
export async function wachBleiben() {
  try { return (await navigator.wakeLock?.request('screen')) || null; } catch { return null; }
}

fehlerMonitoringStarten();
seiteUebersetzen();
hilfeLinksSetzen();   // Links auf help-agora.slxt.dev: deutsche oder englische Kapitel
sprachSchalter();
bewegungStarten();
pwaStarten();      // Service Worker, „Neue Version“, Installieren (siehe pwa.js)
