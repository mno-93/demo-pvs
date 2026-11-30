#!/usr/bin/env node
/**
 * Meldet die Adressen der veröffentlichten Demo per IndexNow an Bing (ADR 0065).
 *
 *   SEITE_URL=https://<konto>.github.io/<repository>/ node werkzeuge/indexnow-melden.mjs [--probe]
 *
 * Liest die veröffentlichte `sitemap.xml`, prüft die Schlüsseldatei `<SCHLUESSEL>.txt` an der
 * Basis und schickt alle Adressen an den Endpunkt. Weil die Schlüsseldatei nicht an der Wurzel des
 * Hosts liegt, nimmt IndexNow nur Adressen unterhalb der Basis an — das ist gewollt. `--probe`
 * zeigt nur, was gemeldet würde. Gedacht für den Workflow „Bei Bing melden“ (nur von Hand):
 * IndexNow erwartet Meldungen bei geänderten Inhalten, nicht bei jedem Push.
 */
import { SCHLUESSEL } from './doku-spiegeln.mjs';

const ENDPUNKT = 'https://www.bing.com/indexnow';
const PAKET = 10000;

const probe = process.argv.includes('--probe');
const basis = process.env['SEITE_URL']?.trim().replace(/\/?$/, '/');
if (!basis || basis === '/') {
  console.error('SEITE_URL fehlt, etwa https://<konto>.github.io/<repository>/');
  process.exit(2);
}

const karte = await fetch(`${basis}sitemap.xml`);
if (!karte.ok) {
  console.error(`sitemap.xml nicht abrufbar: HTTP ${karte.status}`);
  process.exit(1);
}
const adressen = [...(await karte.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const fremd = adressen.filter((a) => !a.startsWith(basis));
if (fremd.length) {
  console.error(`${fremd.length} Adressen außerhalb von ${basis}, etwa ${fremd[0]}`);
  process.exit(1);
}
const schluessel = await fetch(`${basis}${SCHLUESSEL}.txt`);
if (!schluessel.ok || (await schluessel.text()).trim() !== SCHLUESSEL) {
  console.error('Schlüsseldatei auf der Seite fehlt oder stimmt nicht.');
  process.exit(1);
}

const pakete = [];
for (let i = 0; i < adressen.length; i += PAKET) pakete.push(adressen.slice(i, i + PAKET));
console.info(
  `${adressen.length} Adressen aus ${basis}sitemap.xml, ${pakete.length} Paket(e) an ${ENDPUNKT}`,
);
if (probe) process.exit(0);

for (const paket of pakete) {
  const antwort = await fetch(ENDPUNKT, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: new URL(basis).hostname,
      key: SCHLUESSEL,
      keyLocation: `${basis}${SCHLUESSEL}.txt`,
      urlList: paket,
    }),
  });
  console.info(`  ${paket.length} Adressen: HTTP ${antwort.status}`);
  if (!antwort.ok) {
    console.error((await antwort.text()).slice(0, 300));
    process.exit(1);
  }
}
