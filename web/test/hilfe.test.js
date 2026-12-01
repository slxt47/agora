// Links auf die Hilfe-Seite: deutsche Kapitel unter /, englische unter /en/, Anker bleiben gleich.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { hilfeUrl } from '../src/hilfe.js';

test('Hilfe-Adressen je Sprache', () => {
  assert.equal(hilfeUrl('start', 'de'), 'https://help-agora.slxt.dev/');
  assert.equal(hilfeUrl('start', 'en'), 'https://help-agora.slxt.dev/en/');
  assert.equal(hilfeUrl('meeting#tastenkuerzel', 'de'), 'https://help-agora.slxt.dev/im-meeting/#tastenkuerzel');
  assert.equal(hilfeUrl('meeting#tastenkuerzel', 'en'), 'https://help-agora.slxt.dev/en/in-the-meeting/#tastenkuerzel');
  assert.equal(hilfeUrl('probleme#rechte', 'en'), 'https://help-agora.slxt.dev/en/troubleshooting/#rechte');
  assert.equal(hilfeUrl('konto#entwickler', 'en'), 'https://help-agora.slxt.dev/en/scheduling-and-account/#entwickler');
  assert.equal(hilfeUrl('hosten#admin', 'de'), 'https://help-agora.slxt.dev/selbst-hosten/#admin');
  assert.equal(hilfeUrl('gibtsnicht', 'de'), 'https://help-agora.slxt.dev/');
});

test('statische Hilfe-Links: deutsche Adresse passt zu data-hilfe, neuer Tab mit noopener', () => {
  const seiten = readdirSync(new URL('../', import.meta.url)).filter((f) => f.endsWith('.html'));
  let anzahl = 0;
  for (const s of seiten) {
    const html = readFileSync(new URL(`../${s}`, import.meta.url), 'utf8');
    for (const m of html.matchAll(/<a ([^>]*\sdata-hilfe="([^"]*)"[^>]*)>/g)) {
      anzahl++;
      assert.match(m[1], new RegExp(`href="${hilfeUrl(m[2], 'de').replace(/[.?]/g, '\\$&')}"`), `${s}: ${m[2]}`);
      assert.match(m[1], /target="_blank"/, `${s}: target`);
      assert.match(m[1], /rel="noopener"/, `${s}: rel`);
    }
  }
  assert.ok(anzahl >= 10);
});
