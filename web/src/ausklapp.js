// Aufklapp-Menü (WAI-ARIA „Menu Button“) für Einträge, die schon im DOM stehen – z. B. „⋯“ je Meeting im Konto oder
// die Sprachwahl in der Kopfzeile. Der Knopf hat aria-haspopup/aria-expanded/aria-controls; das Menü (role=menu)
// liegt als Popover (manual) in der obersten Ebene (kein Abschneiden durch Karten, kein z-index-Kampf). Ohne
// Popover-API: position: fixed + hidden.
// Tastatur: Enter/Leertaste/↓ öffnet und setzt den Fokus auf den ersten Eintrag, ↑ auf den letzten; im Menü ↑/↓/Pos1/Ende,
// Esc schließt und gibt den Fokus an den Knopf zurück, Tab schließt. Klick auf einen Eintrag schließt zuerst (Fokus →
// Knopf), dann läuft dessen eigene Aktion – öffnet sie einen Dialog, kehrt der Fokus danach zum Knopf zurück.
const POPOVER = typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
let offen = null;
let zaehler = 0;

const eintraege = (m) => [...m.querySelectorAll('[role^="menuitem"]')].filter((e) => !e.disabled && !e.hidden);

function setzen(knopf, menue) {
  const r = knopf.getBoundingClientRect();
  menue.style.left = '0px'; menue.style.top = '0px';
  const m = menue.getBoundingClientRect();
  const rechtsBuendig = r.left + r.width / 2 > innerWidth / 2;
  let x = rechtsBuendig ? r.right - m.width : r.left;
  x = Math.min(Math.max(8, x), innerWidth - m.width - 8);
  let y = r.bottom + 6;
  if (y + m.height > innerHeight - 8 && r.top - m.height - 6 > 8) { y = r.top - m.height - 6; menue.dataset.oben = ''; } else delete menue.dataset.oben;
  menue.style.left = `${Math.round(x)}px`;
  menue.style.top = `${Math.round(Math.max(8, y))}px`;
}

export function menueZu({ fokus = false } = {}) {
  if (!offen) return;
  const { knopf, menue } = offen;
  offen = null;
  knopf.setAttribute('aria-expanded', 'false');
  if (POPOVER) { try { menue.hidePopover(); } catch { /* schon zu */ } } else menue.hidden = true;
  removeEventListener('resize', weg); removeEventListener('scroll', weg, true);
  document.removeEventListener('pointerdown', daneben, true);
  if (fokus) knopf.focus({ preventScroll: true });
}
const weg = (e) => { if (!offen || (e?.type === 'scroll' && offen.menue.contains(e.target))) return; menueZu(); };
const daneben = (e) => { if (offen && !offen.menue.contains(e.target) && !offen.knopf.contains(e.target)) menueZu(); };

function auf(knopf, menue, erster = 0) {
  if (offen) menueZu();
  offen = { knopf, menue };
  knopf.setAttribute('aria-expanded', 'true');
  if (POPOVER) { try { menue.showPopover(); } catch { /* schon offen */ } } else menue.hidden = false;
  setzen(knopf, menue);
  addEventListener('resize', weg); addEventListener('scroll', weg, true);
  setTimeout(() => document.addEventListener('pointerdown', daneben, true));
  const liste = eintraege(menue);
  (erster < 0 ? liste[liste.length - 1] : liste[0])?.focus({ preventScroll: true });
}

/**
 * Knopf + Menü verbinden. menue: Element (role=menu wird gesetzt), Einträge = alle [role^=menuitem] darin.
 * menuePunkt() macht aus einem Knopf einen Menüeintrag.
 */
export function ausklappMenue(knopf, menue, { label } = {}) {
  menue.id ||= `ausklapp-${++zaehler}`;
  menue.setAttribute('role', 'menu');
  menue.classList.add('ausklapp');
  if (label) menue.setAttribute('aria-label', label);
  else if (knopf.id) menue.setAttribute('aria-labelledby', knopf.id);
  if (POPOVER) menue.popover = 'manual'; else menue.hidden = true;   // „manual“: Klick daneben/Esc regeln wir selbst
  knopf.setAttribute('aria-haspopup', 'menu');
  knopf.setAttribute('aria-expanded', 'false');
  knopf.setAttribute('aria-controls', menue.id);
  knopf.addEventListener('click', () => (offen?.knopf === knopf ? menueZu({ fokus: true }) : auf(knopf, menue)));
  knopf.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); auf(knopf, menue, e.key === 'ArrowUp' ? -1 : 0); }
  });
  menue.addEventListener('keydown', (e) => {
    const liste = eintraege(menue), i = liste.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); menueZu({ fokus: true }); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); liste[(i + (e.key === 'ArrowDown' ? 1 : -1) + liste.length) % liste.length]?.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); (e.key === 'Home' ? liste[0] : liste[liste.length - 1])?.focus(); }
    else if (e.key === 'Tab') menueZu();
    else if (e.key.length === 1 && /\S/.test(e.key)) {          // Tippen springt zum ersten Eintrag mit dem Buchstaben
      const z = e.key.toLowerCase();
      const n = [...liste.slice(i + 1), ...liste.slice(0, i + 1)].find((x) => x.textContent.trim().toLowerCase().startsWith(z));
      n?.focus();
    }
  });
  // Erst schließen (Fokus zurück an den Knopf), dann läuft die Aktion des Eintrags
  menue.addEventListener('click', (e) => { if (e.target.closest('[role^="menuitem"]')) menueZu({ fokus: true }); }, true);
  return { knopf, menue };
}

/** Bestehenden Knopf (z. B. aus knopf()) zum Menüeintrag machen. */
export function menuePunkt(b, { gefahr = false } = {}) {
  if (!b) return null;
  b.setAttribute('role', 'menuitem');
  b.tabIndex = -1;
  b.className = `ausklapp-punkt${gefahr || b.classList.contains('gefahr') ? ' gefahr' : ''}`;
  return b;
}

const MEHR = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

/**
 * „⋯“-Knopf mit Menü für eine Zeile (Konto: Meetings, Vorlagen). punkte: Knöpfe (werden zu Menüeinträgen), '-' = Trenner,
 * null/false werden übersprungen. Gibt ein <span class="mehr-wrap"> mit Knopf + Menü zurück.
 */
export function mehrKnopf(label, punkte) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'icon-btn mehr-knopf';
  knopf.id = `mehr-${++zaehler}`;
  knopf.setAttribute('aria-label', label);
  knopf.title = label;
  knopf.innerHTML = MEHR;
  const menue = document.createElement('div');
  for (const p of punkte.filter(Boolean)) {
    if (p === '-') { const hr = document.createElement('hr'); hr.setAttribute('role', 'separator'); menue.append(hr); } else menue.append(menuePunkt(p));
  }
  ausklappMenue(knopf, menue, { label });
  const wrap = document.createElement('span');
  wrap.className = 'mehr-wrap';
  wrap.append(knopf, menue);
  return wrap;
}
