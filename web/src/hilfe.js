// Links auf die Hilfe-Seite (help-agora.slxt.dev): deutsche Kapitel unter /, englische unter /en/ – die Sprache der App
// entscheidet. Ziele als 'kapitel' oder 'kapitel#anker' (nur Anker, die es auf beiden Sprachseiten gibt).
// Statische Links in den HTML-Seiten tragen data-hilfe="ziel" und die deutsche Adresse; common.js setzt sie passend.
import { aktuelleSprache } from './i18n.js';

export const HILFE = 'https://help-agora.slxt.dev';
const KAPITEL = {
  start: ['', ''],
  meeting: ['im-meeting/', 'in-the-meeting/'],
  probleme: ['probleme-loesen/', 'troubleshooting/'],
  konto: ['planen-und-konto/', 'scheduling-and-account/'],
  hosten: ['selbst-hosten/', 'self-hosting/'],
};

/** Adresse eines Hilfe-Kapitels in der aktiven (oder angegebenen) Sprache. */
export function hilfeUrl(ziel = 'start', sprache = aktuelleSprache()) {
  const [kapitel, anker] = String(ziel || 'start').split('#');
  const pfade = KAPITEL[kapitel] || KAPITEL.start;
  const en = sprache === 'en';
  return `${HILFE}/${en ? 'en/' : ''}${pfade[en ? 1 : 0]}${anker ? `#${anker}` : ''}`;
}

/** Alle statischen Hilfe-Links (a[data-hilfe]) auf die aktive Sprache setzen. */
export function hilfeLinksSetzen(wurzel = globalThis.document) {
  for (const a of wurzel?.querySelectorAll('a[data-hilfe]') || []) a.href = hilfeUrl(a.dataset.hilfe);
}
