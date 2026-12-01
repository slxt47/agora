// Himmel wie auf slxt.dev (~/portfolioapplelike/assets/js/himmel.js, doc.slxt.dev javascripts/himmel.js):
//  · Nebel: drei weiche Lichtflecken, klein gemalt und skaliert (CSS, schweben langsam)
//  · zwei Sternlagen: „fern“ als fester Canvas (Fensterhöhe × 1,5, wandert beim Scrollen langsam mit = Parallaxe),
//    „nah“ als Kachel-Muster über die GANZE Seitenhöhe (scrollt mit dem Inhalt) – so endet der Himmel auch auf langen
//    Seiten (Konto, Admin) und in ganzseitigen Bildschirmfotos nicht nach einer Bildschirmhöhe
//  · funkelnde Sterne: wenige echte Elemente, nur opacity/transform (GPU)
//  · Sternschnuppen, auch per Klick in den freien Himmel
// Sterne nur dunkel (--stars), hell ein Dämmerungs-Verlauf mit hellem Nebel. „Bewegung reduzieren“: alles steht.
// Ruhe (im Meeting): keine Schnuppen, Funkeln und Nebel angehalten, nichts wird neu gezeichnet – spart Akku neben Video.
const d = document.documentElement;
const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
let stille = false;

const himmel = document.querySelector('.sky');
let fern = null, funkeln = null, box = null, nah = null;

// Fester Zufall: nach dem Drehen/Größe ändern bleibt der Himmel gleich (keine springenden Sterne)
const zufall = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};

function sterneMalen(ctx, w, h, seed, dichte, gross) {
  const r = zufall(seed);
  for (let i = 0, n = Math.round((w * h) / dichte); i < n; i++) {
    ctx.globalAlpha = 0.25 + r() * 0.65;
    ctx.fillStyle = r() < 0.15 ? '#cdd8ff' : '#ffffff';
    ctx.beginPath(); ctx.arc(r() * w, r() * h, r() < 0.08 ? gross : r() * 0.8 + 0.3, 0, Math.PI * 2); ctx.fill();
  }
}

const EXTRA = 1.5;                 // ferne Lage ist höher als das Fenster, damit sie beim Scrollen wandern kann
let gemalt = { w: 0, h: 0 };
function fernMalen() {
  const cv = fern.querySelector('canvas');
  const dpr = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = Math.round(Math.max(innerHeight, 500) * EXTRA);
  if (w === gemalt.w && h <= gemalt.h) return;
  cv.width = w * dpr; cv.height = h * dpr; cv.style.height = `${h}px`;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  sterneMalen(ctx, w, h, 7, 6400, 1.0);
  gemalt = { w, h };
  funkelnSetzen(w);
}

/** Nahe Lage: eine Kachel (640 px) als Muster über die ganze Seite – einmal gemalt, nie neu. */
function nahMalen() {
  const K = 640, dpr = Math.min(2, devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.width = K * dpr; cv.height = K * dpr;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sterneMalen(ctx, K, K, 42, 14000, 1.6);
  cv.toBlob((b) => {
    if (!b) return;
    nah.style.backgroundImage = `url(${URL.createObjectURL(b)})`;
    nah.style.backgroundSize = `${K}px ${K}px`;
    nah.dataset.gemalt = '1';
  });
}

function funkelnSetzen(w) {
  funkeln.textContent = '';
  if (ruhig.matches) return;
  const r = zufall(99);
  for (let i = 0, n = Math.min(34, Math.round(w / 40)); i < n; i++) {
    const s = document.createElement('i');
    s.style.left = `${(r() * 100).toFixed(2)}%`;
    s.style.top = `${(r() * 100).toFixed(2)}%`;
    s.style.setProperty('--d', `${(2.4 + r() * 3.6).toFixed(2)}s`);
    s.style.setProperty('--v', `${(-r() * 6).toFixed(2)}s`);
    s.style.setProperty('--g', `${(1.6 + r() * 2.6).toFixed(1)}px`);
    funkeln.append(s);
  }
}

// Parallaxe: ferne Sterne wandern langsam mit, der Nebel wird beim Scrollen ruhiger
let tick = false;
function scrollen() {
  tick = false;
  if (ruhig.matches || stille) return;
  const max = Math.max(1, d.scrollHeight - innerHeight);
  const p = Math.min(1, Math.max(0, scrollY / max));
  const spiel = Math.min(gemalt.h - innerHeight, innerHeight * 0.4);
  fern.style.transform = `translate3d(0, ${(-p * spiel).toFixed(1)}px, 0)`;
  himmel.style.setProperty('--aurora', Math.max(0.45, 1 - scrollY / (innerHeight * 1.5)).toFixed(3));
}

/** Eine Sternschnuppe: nur transform/opacity, eine Kurve wie überall. */
function sternschnuppe(x0, y0) {
  if (!box || ruhig.matches || stille || document.hidden || d.classList.contains('modus-wechsel')) return;
  const W = innerWidth, H = innerHeight, len = 80 + Math.random() * 150;
  const dir = x0 === undefined ? (Math.random() < 0.5 ? 1 : -1) : (x0 < W / 2 ? 1 : -1);
  const ang = ((14 + Math.random() * 26) * Math.PI) / 180, dist = Math.max(W, H) * (0.22 + Math.random() * 0.25);
  if (x0 === undefined) { x0 = dir > 0 ? Math.random() * W * 0.65 : W * 0.35 + Math.random() * W * 0.65; y0 = Math.random() * H * 0.42; }
  const x1 = x0 + dir * Math.cos(ang) * dist, y1 = y0 + Math.sin(ang) * dist, deg = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  const el = document.createElement('i');
  el.className = 'meteor';
  el.style.width = `${len}px`;
  box.append(el);
  const at = (x, y, s) => `translate3d(${x - len}px, ${y - 1}px, 0) rotate(${deg}deg) scaleX(${s})`;
  const a = el.animate([{ transform: at(x0, y0, 0.3), opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0.9, offset: 0.65 }, { transform: at(x1, y1, 1), opacity: 0 }],
    { duration: 700 + Math.random() * 700, easing: 'cubic-bezier(.16, 1, .3, 1)' });
  a.onfinish = a.oncancel = () => el.remove();
}

if (himmel) {
  himmel.innerHTML = '<div class="aurora"><i></i><i></i><i></i></div><div class="sternlage fern"><canvas></canvas></div>'
    + '<div class="funkeln"></div><div class="meteors"></div>';
  fern = himmel.querySelector('.fern');
  funkeln = himmel.querySelector('.funkeln');
  box = himmel.querySelector('.meteors');
  nah = document.createElement('div');
  nah.className = 'sterne-nah';
  nah.setAttribute('aria-hidden', 'true');
  himmel.after(nah);
  fernMalen();
  nahMalen();
  let rt = 0;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (!stille) { fernMalen(); scrollen(); } }, 200); });
  addEventListener('scroll', () => { if (!tick) { tick = true; requestAnimationFrame(scrollen); } }, { passive: true });
  scrollen();
  (function planen(erst) {
    setTimeout(() => {
      sternschnuppe();
      if (Math.random() < 0.18) setTimeout(() => sternschnuppe(), 200 + Math.random() * 700);
      planen(false);
    }, erst ? 1500 + Math.random() * 2500 : 5000 + Math.random() * 9000);
  })(true);
  // Klick in den freien Himmel = eigene Sternschnuppe (nicht auf Flächen und Bedienelemente)
  addEventListener('click', (e) => {
    if (e.button || stille || !(e.target instanceof Element)) return;
    if (e.target.closest('.card, .kachel, a, button, input, label, select, textarea, summary, footer, .bar, dialog, .meeting, .lobby, .start-hero > *')) return;
    sternschnuppe(e.clientX, e.clientY);
  });
}

/** Ruhe (im Meeting): keine Schnuppen, Funkeln/Nebel angehalten (CSS .ruhe), keine Parallaxe, kein Neuzeichnen. */
export function himmelRuhe(an) {
  stille = an;
  d.classList.toggle('ruhe', an);
  if (an) box?.replaceChildren();
}
