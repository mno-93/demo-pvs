#!/usr/bin/env node
/**
 * Spiegelt die Dokumentation als statische HTML-Seiten in die gehostete Fassung (ADR 0065).
 *
 * Die Demo selbst ist eine Anwendung ohne Inhalt im HTML: Suchmaschinen und KI-Assistenten, die
 * nur über einen Suchindex lesen, finden darin nichts. Deshalb liegen `README.md` und `docs/**`
 * zusätzlich als HTML ohne JavaScript unter `<basis>doku/`, dazu eine Übersicht, `llms.txt`,
 * die Schlüsseldatei für IndexNow und — wenn die öffentliche Adresse bekannt ist — `sitemap.xml`.
 *
 *   node werkzeuge/doku-spiegeln.mjs --ziel packages/pvs/dist
 *
 * Umgebung (setzt der Workflow nur für den Stand von main):
 * - `SEITE_URL` — öffentliche Adresse der Demo mit Schrägstrich am Ende, etwa
 *   `https://<konto>.github.io/<repository>/`. Ohne sie keine Sitemap und keine kanonischen
 *   Adressen; Vorschauen und lokale Bauten bleiben so ohne Sitemap.
 * - `QUELLTEXT_URL` — Adresse der Dateiansicht auf GitHub, etwa
 *   `https://github.com/<konto>/<repository>/blob/main`. Verweise auf Dateien, die nicht
 *   gespiegelt werden (Quelltext, Werkzeuge), zeigen dorthin; ohne sie bleibt nur der Text.
 *
 * Der Umwandler kennt genau das Markdown, das die Dokumentation nutzt: Überschriften, Absätze,
 * Listen (auch verschachtelt), Tabellen, Codeblöcke, Trennlinien, Bilder, Verweise, Code, fett und
 * kursiv. Rohes HTML wird nicht durchgereicht, sondern als Text gezeigt.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Schlüssel für IndexNow; er ist öffentlich und liegt als `<SCHLUESSEL>.txt` an der Basis. */
export const SCHLUESSEL = 'feee06e3bb01696271b886ae9d4025af';

export const ORDNER = 'doku';

const HINWEIS =
  'Fiktives Praxisverwaltungssystem mit ePA-Simulator — alle Personen, Einrichtungen und Daten sind erfunden. Keine Produktabbildung.';

export function escape(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Klartext einer Überschrift ohne Markdown-Auszeichnung. */
export function klartext(text) {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|\W)[*_](.+?)[*_](?=\W|$)/g, '$1$2')
    .trim();
}

/** Anker wie bei GitHub, damit Verweise der Form `SPEZIFIKATION.md#11-vorführung` treffen. */
export function anker(text) {
  return klartext(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/**
 * Zeilenweise Inline-Auszeichnung. `verweis(ziel)` liefert die Adresse für ein Verweisziel oder
 * `null`, wenn der Verweis nur als Text stehen soll.
 */
export function inline(text, verweis = (z) => z) {
  const code = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => {
    code.push(`<code>${escape(c)}</code>`);
    return `\uE000${code.length - 1}\uE000`;
  });
  s = escape(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, ziel) => {
    const adresse = verweis(ziel.replace(/&amp;/g, '&'));
    return adresse ? `<img src="${escape(adresse)}" alt="${alt}">` : alt;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, inhalt, ziel) => {
    const adresse = verweis(ziel.replace(/&amp;/g, '&'));
    return adresse ? `<a href="${escape(adresse)}">${inhalt}</a>` : inhalt;
  });
  s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1">$1</a>');
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[\s(„"])_([^_\s](?:.*?[^_\s])?)_(?=[\s).,;:!?“"]|$)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(„"])\*([^*\s](?:.*?[^*\s])?)\*(?=[\s).,;:!?“"]|$)/g, '$1<em>$2</em>');
  return s.replace(/\uE000(\d+)\uE000/g, (_, i) => code[Number(i)]);
}

const LISTE = /^( *)([-*+]|\d+[.)]) +(.*)$/;
const TRENNER = /^ *\|? *:?-+:? *(\| *:?-+:? *)*\|? *$/;

function einrueckung(zeile) {
  return zeile.match(/^ */)[0].length;
}

function zellen(zeile) {
  const innen = zeile.trim().replace(/^\|/, '').replace(/\|$/, '');
  const teile = [];
  let aktuell = '';
  let imCode = false;
  for (let i = 0; i < innen.length; i++) {
    const z = innen[i];
    if (z === '\\' && innen[i + 1] === '|') {
      aktuell += '|';
      i++;
    } else if (z === '`') {
      imCode = !imCode;
      aktuell += z;
    } else if (z === '|' && !imCode) {
      teile.push(aktuell.trim());
      aktuell = '';
    } else aktuell += z;
  }
  teile.push(aktuell.trim());
  return teile;
}

function beginntBlock(zeile, imAbsatz) {
  if (/^ {0,3}(#{1,6}) /.test(zeile) || /^ *```/.test(zeile)) return true;
  if (/^ {0,3}(-{3,}|\*{3,}|_{3,}) *$/.test(zeile)) return true;
  const l = zeile.match(LISTE);
  // Wie in CommonMark unterbricht eine nummerierte Liste einen Absatz nur, wenn sie bei 1 beginnt:
  // Ein umbrochener Satz, der mit „2026. …“ in die nächste Zeile läuft, bleibt Text.
  if (l && imAbsatz) return /^[-*+]$/.test(l[2]) || /^1[.)]$/.test(l[2]);
  return Boolean(l);
}

/** Wandelt Markdown in HTML; `kontext` sammelt die Anker der Seite (für eindeutige Namen). */
export function mdHtml(text, verweis = (z) => z, kontext = { anker: new Map() }) {
  const zeilen = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const aus = [];
  let i = 0;
  while (i < zeilen.length) {
    const zeile = zeilen[i];
    if (!zeile.trim()) {
      i++;
      continue;
    }
    const zaun = zeile.match(/^( *)```(.*)$/);
    if (zaun) {
      const inhalt = [];
      i++;
      while (i < zeilen.length && !/^ *```/.test(zeilen[i])) {
        inhalt.push(zeilen[i].slice(Math.min(zaun[1].length, einrueckung(zeilen[i]))));
        i++;
      }
      i++;
      aus.push(`<pre><code>${escape(inhalt.join('\n'))}</code></pre>`);
      continue;
    }
    const kopf = zeile.match(/^ {0,3}(#{1,6}) +(.*?) *#* *$/);
    if (kopf) {
      const ebene = kopf[1].length;
      let name = anker(kopf[2]);
      const zahl = kontext.anker.get(name) ?? 0;
      kontext.anker.set(name, zahl + 1);
      if (zahl) name = `${name}-${zahl}`;
      aus.push(`<h${ebene} id="${escape(name)}">${inline(kopf[2], verweis)}</h${ebene}>`);
      i++;
      continue;
    }
    if (/^ {0,3}(-{3,}|\*{3,}|_{3,}) *$/.test(zeile)) {
      aus.push('<hr>');
      i++;
      continue;
    }
    if (zeile.trim().startsWith('|') && i + 1 < zeilen.length && TRENNER.test(zeilen[i + 1])) {
      const kopfzellen = zellen(zeile);
      i += 2;
      const reihen = [];
      while (i < zeilen.length && zeilen[i].trim().startsWith('|')) {
        reihen.push(zellen(zeilen[i]));
        i++;
      }
      const th = kopfzellen.map((z) => `<th>${inline(z, verweis)}</th>`).join('');
      const tr = reihen
        .map((r) => `<tr>${r.map((z) => `<td>${inline(z, verweis)}</td>`).join('')}</tr>`)
        .join('\n');
      aus.push(
        `<div class="tabelle"><table>\n<thead><tr>${th}</tr></thead>\n<tbody>\n${tr}\n</tbody></table></div>`,
      );
      continue;
    }
    const liste = zeile.match(LISTE);
    if (liste) {
      const [html, weiter] = listeHtml(zeilen, i, verweis, kontext);
      aus.push(html);
      i = weiter;
      continue;
    }
    const absatz = [zeile.trim()];
    i++;
    while (i < zeilen.length && zeilen[i].trim() && !beginntBlock(zeilen[i], true)) {
      if (zeilen[i].trim().startsWith('|') && i + 1 < zeilen.length && TRENNER.test(zeilen[i + 1]))
        break;
      absatz.push(zeilen[i].trim());
      i++;
    }
    aus.push(`<p>${inline(absatz.join(' '), verweis)}</p>`);
  }
  return aus.join('\n');
}

function listeHtml(zeilen, start, verweis, kontext) {
  const erste = zeilen[start].match(LISTE);
  const tiefe = erste[1].length;
  const nummeriert = /\d/.test(erste[2]);
  const punkte = [];
  let i = start;
  while (i < zeilen.length) {
    const m = zeilen[i].match(LISTE);
    if (!m || m[1].length !== tiefe || /\d/.test(m[2]) !== nummeriert) break;
    const spalte = m[1].length + m[2].length + 1;
    const inhalt = [m[3]];
    i++;
    while (i < zeilen.length) {
      const z = zeilen[i];
      if (!z.trim()) {
        // Leerzeile: Der Punkt geht weiter, wenn danach eingerückter Inhalt folgt.
        let j = i;
        while (j < zeilen.length && !zeilen[j].trim()) j++;
        if (j < zeilen.length && einrueckung(zeilen[j]) >= spalte) {
          inhalt.push('');
          i++;
          continue;
        }
        break;
      }
      if (einrueckung(z) >= Math.min(spalte, tiefe + 2)) {
        inhalt.push(z.slice(Math.min(spalte, einrueckung(z))));
        i++;
        continue;
      }
      if (beginntBlock(z, false) || z.trim().startsWith('|')) break;
      inhalt.push(z.trim()); // Fortsetzung ohne Einrückung
      i++;
    }
    let html = mdHtml(inhalt.join('\n'), verweis, kontext);
    // Enge Liste: Der erste Absatz eines Punkts steht ohne <p>.
    if (!inhalt.includes('')) html = html.replace(/^<p>([\s\S]*?)<\/p>/, '$1');
    punkte.push(`<li>${html}</li>`);
    while (i < zeilen.length && !zeilen[i].trim()) {
      const naechste = zeilen.slice(i).find((z) => z.trim());
      const n = naechste?.match(LISTE);
      if (n && n[1].length === tiefe && /\d/.test(n[2]) === nummeriert) i++;
      else break;
    }
  }
  const nummer = nummeriert ? parseInt(erste[2], 10) : 1;
  const tag = nummeriert ? 'ol' : 'ul';
  const anfang = nummeriert && nummer !== 1 ? ` start="${nummer}"` : '';
  return [`<${tag}${anfang}>\n${punkte.join('\n')}\n</${tag}>`, i];
}

const STIL = `
:root { color-scheme: light dark; --text: #1c1b22; --grund: #ffffff; --leise: #5b5966; --linie: #d9d7e0; --flaeche: #f4f3f7; --verweis: #5b3fb0; }
@media (prefers-color-scheme: dark) { :root { --text: #ebeaf0; --grund: #16151b; --leise: #a7a5b3; --linie: #3a3844; --flaeche: #222029; --verweis: #b9a6f5; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--grund); color: var(--text); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
header, main, footer { max-width: 60rem; margin: 0 auto; padding: 0 16px; }
header { padding-top: 1rem; padding-bottom: .5rem; border-bottom: 1px solid var(--linie); }
header nav { display: flex; flex-wrap: wrap; gap: .25rem 1rem; font-size: .95rem; }
footer { margin-top: 3rem; padding-top: 1rem; padding-bottom: 2rem; border-top: 1px solid var(--linie); color: var(--leise); font-size: .9rem; }
a { color: var(--verweis); }
main { overflow-wrap: anywhere; }
h1 { font-size: 1.9rem; line-height: 1.25; }
h2 { margin-top: 2.2rem; }
code { font: .9em ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--flaeche); padding: .05em .3em; border-radius: 3px; }
pre { background: var(--flaeche); padding: .8rem 1rem; overflow-x: auto; border-radius: 4px; }
pre code { padding: 0; background: none; }
.tabelle { overflow-x: auto; margin: 1rem 0; }
table { border-collapse: collapse; font-size: .92rem; }
th, td { border: 1px solid var(--linie); padding: .35rem .55rem; text-align: left; vertical-align: top; overflow-wrap: normal; }
th { background: var(--flaeche); }
img { max-width: 100%; height: auto; background: #fff; }
`;

/** Vollständige HTML-Seite. `tiefe` ist die Zahl der Ordner unter der Basis. */
export function seite({ titel, inhalt, tiefe, kanonisch, quelle, vorhanden = new Set() }) {
  const hoch = '../'.repeat(tiefe);
  const nav = [
    ['', 'Demo öffnen'],
    [`${ORDNER}/index.html`, 'Dokumentation'],
    [`${ORDNER}/SPEZIFIKATION.html`, 'Spezifikation'],
    [`${ORDNER}/QUELLEN.html`, 'Quellen'],
  ]
    .filter(([pfad], i) => i < 2 || vorhanden.has(pfad))
    .map(([pfad, text]) => [`${hoch}${pfad}`, text])
    .map(([href, text]) => `<a href="${href}">${text}</a>`)
    .join('\n      ');
  const beschreibung = `${titel} — Dokumentation des Demo-PVS. ${HINWEIS}`;
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(titel)} · Demo-PVS</title>
  <meta name="description" content="${escape(beschreibung)}">${kanonisch ? `\n  <link rel="canonical" href="${escape(kanonisch)}">` : ''}
  <style>${STIL}</style>
</head>
<body>
  <header>
    <nav aria-label="Dokumentation">
      ${nav}
    </nav>
  </header>
  <main>
${inhalt}
  </main>
  <footer>
    <p>${escape(HINWEIS)}</p>${quelle ? `\n    <p>Quelle dieser Seite: <a href="${escape(quelle)}">Markdown im Repository</a></p>` : ''}
  </footer>
</body>
</html>
`;
}

/** Markdown-Dateien des Repositorys, die gespiegelt werden: Pfad im Repository → Pfad unter doku/. */
export function spiegelpfad(repoPfad) {
  if (repoPfad === 'README.md') return 'README.html';
  if (repoPfad.startsWith('docs/') && repoPfad.endsWith('.md'))
    return repoPfad.slice(5, -3) + '.html';
  if (repoPfad.startsWith('docs/abbildungen/')) return repoPfad.slice(5);
  return null;
}

/**
 * Verweisziel aus einer Markdown-Datei auflösen: gespiegelte Seiten relativ, übrige Dateien des
 * Repositorys auf GitHub (oder `null`), fremde Adressen unverändert.
 */
export function verweisAufloesen(ziel, vonRepoPfad, quelltextUrl) {
  if (/^(https?:|mailto:)/.test(ziel)) return ziel;
  const [pfad, fragment] = ziel.split('#');
  if (!pfad) return `#${fragment}`;
  const repoPfad = posix.normalize(posix.join(posix.dirname(vonRepoPfad), pfad)).replace(/\/$/, '');
  if (repoPfad.startsWith('..')) return null;
  const nach = spiegelpfad(repoPfad);
  if (nach) {
    const von = posix.dirname(spiegelpfad(vonRepoPfad));
    const relativ = posix.relative(von, nach) || posix.basename(nach);
    return fragment ? `${relativ}#${fragment}` : relativ;
  }
  return quelltextUrl
    ? `${quelltextUrl.replace(/\/$/, '')}/${repoPfad}${fragment ? `#${fragment}` : ''}`
    : null;
}

export function sitemap(adressen) {
  const eintraege = adressen.map((a) => `  <url><loc>${escape(a)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${eintraege}
</urlset>
`;
}

function markdownDateien(wurzel) {
  const liste = ['README.md'];
  const gehen = (ordner) => {
    const unterordner = [];
    for (const eintrag of readdirSync(join(wurzel, ordner), { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const pfad = `${ordner}/${eintrag.name}`;
      if (eintrag.isDirectory()) unterordner.push(pfad);
      else if (spiegelpfad(pfad)) liste.push(pfad);
    }
    unterordner.forEach(gehen);
  };
  gehen('docs');
  return liste;
}

/** Schreibt den Spiegel nach `ziel` und liefert die geschriebenen Seiten (Pfade unter der Basis). */
export function spiegeln({ wurzel, ziel, seiteUrl, quelltextUrl }) {
  const doku = join(ziel, ORDNER);
  rmSync(doku, { recursive: true, force: true });
  const seiten = [];
  const dateien = markdownDateien(wurzel);
  const vorhanden = new Set(dateien.map((d) => `${ORDNER}/${spiegelpfad(d)}`));
  for (const repoPfad of dateien) {
    const nach = spiegelpfad(repoPfad);
    mkdirSync(dirname(join(doku, nach)), { recursive: true });
    if (!nach.endsWith('.html')) {
      copyFileSync(join(wurzel, repoPfad), join(doku, nach));
      continue;
    }
    const text = readFileSync(join(wurzel, repoPfad), 'utf8');
    const titel = klartext(text.match(/^# +(.+)$/m)?.[1] ?? posix.basename(repoPfad, '.md'));
    const inhalt = mdHtml(text, (z) => verweisAufloesen(z, repoPfad, quelltextUrl));
    const unterBasis = `${ORDNER}/${nach}`;
    writeFileSync(
      join(doku, nach),
      seite({
        titel,
        inhalt,
        tiefe: unterBasis.split('/').length - 1,
        kanonisch: seiteUrl ? `${seiteUrl}${unterBasis}` : null,
        quelle: quelltextUrl ? `${quelltextUrl.replace(/\/$/, '')}/${repoPfad}` : null,
        vorhanden,
      }),
    );
    seiten.push({ pfad: unterBasis, titel, repoPfad });
  }

  const gruppe = (s) => (s.repoPfad.startsWith('docs/entscheidungen/') ? 1 : 0);
  const punkt = (s) =>
    `<li><a href="${escape(s.pfad.slice(ORDNER.length + 1))}">${escape(s.titel)}</a></li>`;
  const uebersicht = `<h1 id="dokumentation">Dokumentation des Demo-PVS</h1>
<p>${escape(HINWEIS)} Die Demo selbst läuft unter <a href="../">der Startseite</a>; diese Seiten sind die Dokumentation aus dem Repository als HTML ohne JavaScript.</p>
<h2 id="dokumente">Dokumente</h2>
<ul>
${seiten
  .filter((s) => gruppe(s) === 0)
  .map(punkt)
  .join('\n')}
</ul>
<h2 id="entscheidungen">Architekturentscheidungen</h2>
<ul>
${seiten
  .filter((s) => gruppe(s) === 1)
  .map(punkt)
  .join('\n')}
</ul>`;
  writeFileSync(
    join(doku, 'index.html'),
    seite({
      titel: 'Dokumentation',
      inhalt: uebersicht,
      tiefe: 1,
      kanonisch: seiteUrl ? `${seiteUrl}${ORDNER}/index.html` : null,
      vorhanden,
    }),
  );
  seiten.unshift({ pfad: `${ORDNER}/index.html`, titel: 'Dokumentation' });

  const adresse = (p) => (seiteUrl ? `${seiteUrl}${p}` : p);
  const llms = `# Demo-PVS

> ${HINWEIS} Die Demo zeigt eine ärztlich verantwortete Patient Summary im Praxisalltag auf Grundlage der veröffentlichten ePA-Spezifikationen. Die Startseite ist eine JavaScript-Anwendung; der Inhalt steht in der Dokumentation unten als HTML ohne JavaScript.

## Dokumentation

${seiten
  .filter((s) => !s.repoPfad?.startsWith('docs/entscheidungen/'))
  .map((s) => `- [${s.titel}](${adresse(s.pfad)})`)
  .join('\n')}

## Architekturentscheidungen

${seiten
  .filter((s) => s.repoPfad?.startsWith('docs/entscheidungen/'))
  .map((s) => `- [${s.titel}](${adresse(s.pfad)})`)
  .join('\n')}
`;
  writeFileSync(join(ziel, 'llms.txt'), llms);
  writeFileSync(join(ziel, `${SCHLUESSEL}.txt`), `${SCHLUESSEL}\n`);
  if (seiteUrl)
    writeFileSync(
      join(ziel, 'sitemap.xml'),
      sitemap([seiteUrl, ...seiten.map((s) => adresse(s.pfad))]),
    );
  else rmSync(join(ziel, 'sitemap.xml'), { force: true });
  return seiten;
}

/** Verweise und Sprungziele der gespiegelten Seiten, die auf keine Datei oder keinen Anker treffen. */
export function defekteVerweise(ziel) {
  const fehler = [];
  const seiten = new Map();
  const gehen = (ordner) => {
    for (const e of readdirSync(ordner, { withFileTypes: true })) {
      const pfad = join(ordner, e.name);
      if (e.isDirectory()) gehen(pfad);
      else if (e.name.endsWith('.html')) seiten.set(pfad, readFileSync(pfad, 'utf8'));
    }
  };
  gehen(join(ziel, ORDNER));
  const anker = new Map(
    [...seiten].map(([pfad, html]) => [
      pfad,
      new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])),
    ]),
  );
  for (const [pfad, html] of seiten) {
    for (const [, href, fragment] of html.matchAll(/(?:href|src)="([^"#]*)(?:#([^"]*))?"/g)) {
      if (/^(https?:|mailto:)/.test(href)) continue;
      const zielpfad = href ? join(dirname(pfad), href.replace(/&amp;/g, '&')) : pfad;
      if (!existsSync(zielpfad)) fehler.push(`${pfad}: ${href}`);
      else if (fragment && anker.has(zielpfad) && !anker.get(zielpfad).has(fragment))
        fehler.push(`${pfad}: ${href}#${fragment} (Anker fehlt)`);
    }
  }
  return fehler;
}

function seiteUrlAusUmgebung() {
  const url = process.env['SEITE_URL']?.trim();
  if (!url) return null;
  return url.endsWith('/') ? url : `${url}/`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argumente = process.argv.slice(2);
  const stelle = argumente.indexOf('--ziel');
  const ziel = stelle >= 0 ? argumente[stelle + 1] : undefined;
  if (!ziel || !existsSync(join(ziel, 'index.html'))) {
    console.error('--ziel muss der Ordner der gebauten Demo sein (mit index.html).');
    process.exit(2);
  }
  const seiten = spiegeln({
    wurzel: process.cwd(),
    ziel,
    seiteUrl: seiteUrlAusUmgebung(),
    quelltextUrl: process.env['QUELLTEXT_URL']?.trim() || null,
  });
  const fehler = defekteVerweise(ziel);
  if (fehler.length) {
    console.error(
      `${fehler.length} Verweise ohne Ziel im Spiegel:\n  ${fehler.slice(0, 20).join('\n  ')}`,
    );
    process.exit(1);
  }
  console.info(
    `Dokumentation gespiegelt: ${seiten.length} Seiten unter ${ziel}/${ORDNER}` +
      (seiteUrlAusUmgebung()
        ? `, sitemap.xml mit ${seiten.length + 1} Adressen`
        : ', ohne sitemap.xml (SEITE_URL fehlt)'),
  );
}
