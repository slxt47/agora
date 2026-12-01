// Bewegung im slxt-Stil (wie doc.slxt.dev bewegung.js): EINE Kurve (--ease), drei Dauern (--t1/--t2/--t3 = 200/400/700 ms),
// nur transform/opacity. Alles aus bei „Bewegung reduzieren“ (dann tut dieses Modul nichts, CSS schaltet ab).
//  · Auftauchen beim Scrollen: Elemente mit .auftauchen, die beim Laden UNTER dem sichtbaren Bereich liegen, warten
//    unsichtbar und tauchen gestaffelt auf, sobald sie ins Bild kommen (IntersectionObserver, je Element nur einmal).
//    Was beim Laden schon zu sehen ist, bleibt einfach stehen (kein Flackern, keine verzögerte Anzeige).
//  · Sicherheitsnetz: nach 1,5 s ist alles sichtbar, was im oder über dem Bild steht (Sprung auf Anker, Bildschirmfotos).
//  · Ansichtswechsel (Reiter, Lobby → Warteraum → Ende) gleiten per CSS herein (.ansicht-rein, siehe app.css).
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
const STAFFEL = 70, MAX_STAFFEL = 8;
let beobachter = null;

function zeigen(el, n) {
  el.style.setProperty('--v', `${Math.min(n, MAX_STAFFEL) * STAFFEL}ms`);
  el.classList.add('da');
}

/** Neue .auftauchen-Elemente (auch nachträglich gerenderte Listen) beobachten. */
export function auftauchen(wurzel = document) {
  if (ruhig.matches || !('IntersectionObserver' in window)) return;
  beobachter ||= new IntersectionObserver((eintraege) => {
    eintraege.filter((e) => e.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)
      .forEach((e, i) => { zeigen(e.target, i); beobachter.unobserve(e.target); });
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0 });
  const ziele = [...wurzel.querySelectorAll('.auftauchen:not(.wartet):not(.da)')];
  for (const el of ziele) {
    if (el.getBoundingClientRect().top < innerHeight * 0.94) continue;    // schon im Bild: einfach stehen lassen
    el.classList.add('wartet');
    beobachter.observe(el);
  }
  setTimeout(() => {
    for (const el of ziele) {
      if (el.classList.contains('wartet') && !el.classList.contains('da') && el.getBoundingClientRect().top < innerHeight) { el.classList.add('da'); beobachter.unobserve(el); }
    }
  }, 1500);
}

export function bewegungStarten() {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => auftauchen());
  else auftauchen();
}
