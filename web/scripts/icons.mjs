// App-Icons von Agora (seit 02.12.2026 in der slxt-Icon-Familie: Nachtquadrat, Komet, weiße Kamera mit Sprechblasen-
// Spitze, Farbpunkt – Quelle scripts/icon.svg = ~/startseite/web/icons/marken/slxt-agora.svg). Die PNGs rendert
// `sh scripts/icons.sh` mit Chromium und sie liegen im Repo; der Build prüft hier nur, dass alles da ist und passt.
// Erwartet: public/icons/{icon.svg, apple-touch-icon.png, icon-192.png, icon-512.png, icon-maskable-192.png, icon-maskable-512.png}.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ZIEL = new URL('../public/icons/', import.meta.url);
export const DATEIEN = {
  'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-192.png': 192, 'icon-maskable-512.png': 512,
};
// favicons.py verkleinert den Inhalt der maskierbaren Icons auf 75 % (Rand je 12,5 %).
export const RAND = 0.125;
// Äußerste Teile des Familien-Icons im 64er-Raster (x, y, Radius): Farbpunkt unten rechts, Komet-Kopf, drei Sterne.
const TEILE = [[51.5, 52.5, 5], [23.3, 14.6, 2], [54, 12, 0.8], [9, 55, 0.9], [44, 7, 0.6]];

// Maskable: Android/iOS schneiden bis auf einen Kreis mit 40 % Radius (Safe Zone) ab. Alle Teile müssen nach dem
// Verkleinern um 2·rand darin liegen (der Kometenschweif läuft ohnehin durchsichtig aus).
export function maskableSicher(rand = RAND) {
  const k = 1 - 2 * rand, grenze = 0.4 * 64;
  return TEILE.every(([x, y, r]) => Math.hypot((x - 32) * k, (y - 32) * k) + r * k <= grenze);
}

function pngGroesse(datei) {
  const b = readFileSync(datei);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error(`${datei.pathname}: kein PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

export function pruefen() {
  const fehlt = [];
  if (!existsSync(new URL('icon.svg', ZIEL)) || readFileSync(new URL('icon.svg', ZIEL), 'utf8') !== readFileSync(new URL('icon.svg', import.meta.url), 'utf8')) fehlt.push('icon.svg');
  for (const [name, px] of Object.entries(DATEIEN)) {
    const datei = new URL(name, ZIEL);
    if (!existsSync(datei)) { fehlt.push(name); continue; }
    const [b, h] = pngGroesse(datei);
    if (b !== px || h !== px) fehlt.push(`${name} (${b}×${h} statt ${px}×${px})`);
  }
  if (fehlt.length) throw new Error(`App-Icons fehlen oder passen nicht: ${fehlt.join(', ')} – neu rendern mit: sh scripts/icons.sh`);
  if (!maskableSicher()) throw new Error('Maskierbares Icon liegt nicht in der Safe Zone');
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  pruefen();
  console.log('App-Icons vollständig (slxt-Icon-Familie)');
}
