#!/usr/bin/env node
/**
 * Abgleich mit dem Informationsmodell der Patient Summary (ADR 0066, DATENMODELL 8).
 *
 * Das Informationsmodell steht im öffentlichen CI-Build des Implementation Guide der Patient
 * Summary — als Baum aus dem Modellierungswerkzeug, ohne FHIR-Profile. Die Demo hat es zuletzt
 * zu dem Stand abgeglichen, den `daten/abgleich/ps-informationsmodell.json` festhält: je Knoten Pfad,
 * Kardinalität, Datentyp und Wertelisten, Beschreibung nur als Prüfsumme. Dieses Werkzeug holt den
 * heutigen Stand und nennt, was sich seitdem geändert hat — neue, entfallene und geänderte Knoten.
 * Dann ist DATENMODELL 8 zu prüfen und das Abbild bewusst neu zu schreiben.
 *
 * Aufruf:
 *   node werkzeuge/informationsmodell-abgleichen.mjs [--quelle <Datei oder Adresse>]
 *   node werkzeuge/informationsmodell-abgleichen.mjs --aktualisieren --stand JJJJ-MM-TT [--quelle …]
 *
 * Die Adresse steht nicht im Repository, sondern in der Umgebungsvariable
 * PS_INFORMATIONSMODELL_URL (in der CI ein Secret). Ohne Quelle meldet das Werkzeug das und endet
 * ohne Fehler — ein fehlender Zugang ist keine Abweichung.
 *
 * Ergebnis: Zusammenfassung auf der Konsole und, in GitHub Actions, auf der Seite des Laufs.
 * Rückgabewert 1 bei Abweichungen (ohne --aktualisieren), 3, wenn die Quelle nicht abrufbar oder
 * kein Modellbaum ist, sonst 0. Die Meldung nennt die Adresse nicht: Sie landet im Issue.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const ABBILD = 'daten/abgleich/ps-informationsmodell.json';

const argumente = process.argv.slice(2);
const wert = (name) => {
  const i = argumente.indexOf(name);
  return i >= 0 ? argumente[i + 1] : undefined;
};
const aktualisieren = argumente.includes('--aktualisieren');
const quelle = wert('--quelle') ?? process.env.PS_INFORMATIONSMODELL_URL;

function ausgeben(markdown) {
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}

if (!quelle) {
  ausgeben(
    '### Informationsmodell der Patient Summary\n\nKeine Quelle angegeben (PS_INFORMATIONSMODELL_URL) — Abgleich übersprungen.',
  );
  process.exit(0);
}

/** HTML der Felder des Modells als schlichter Text. */
function text(html) {
  return String(html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

const kurz = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

/**
 * Wertelisten eines Knotens aus der Tabelle „Konzept, Code, Display, CodeSystem, ValueSet“: die
 * Namen der Wertelisten mit Stärke, dazu Zahl und Prüfsumme der Codes.
 */
function bindung(html) {
  const zeilen = [...String(html ?? '').matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
    .map((z) => [...z[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map((t) => text(t[1])))
    .filter((zellen) => zellen.length >= 5);
  if (zeilen.length === 0) return null;
  const codes = zeilen.map(([, code, , system]) => `${system}|${code}`).sort();
  return {
    wertelisten: [...new Set(zeilen.map((z) => z[4]).filter(Boolean))].sort(),
    codes: codes.length,
    codesPruefsumme: kurz(codes.join('\n')),
  };
}

/** Die Knoten des Baums mit Pfad aus den Namen der Vorfahren, in der Reihenfolge des Modells. */
function knotenAus(baum) {
  const nachId = new Map(baum.map((k) => [k.id, k]));
  const pfad = (k) => {
    const teile = [];
    for (let x = k; x && x.parent !== '#'; x = nachId.get(x.parent)) teile.unshift(x.data.name);
    return teile.join(' › ') || '(Wurzel)';
  };
  const gesehen = new Map();
  return baum.map((k) => {
    // Gleichnamige Geschwister (etwa zwei Verweise auf dasselbe Profil) bekommen eine Nummer.
    let p = pfad(k);
    const n = (gesehen.get(p) ?? 0) + 1;
    gesehen.set(p, n);
    if (n > 1) p = `${p} [${n}]`;
    return {
      pfad: p,
      kardinalitaet: text(k.data.cardinality).replace(/^Daten eintragen oder übernehmen : ?/, ''),
      datentyp: k.data.datatype || '',
      ...(bindung(k.data.codes) ? { bindung: bindung(k.data.codes) } : {}),
      beschreibung: kurz(text(k.data.description)),
    };
  });
}

async function laden(ort) {
  if (/^https?:\/\//.test(ort)) {
    const antwort = await fetch(ort);
    if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
    const typ = (antwort.headers.get('content-type') ?? '').split(';')[0];
    if (!typ.includes('json'))
      throw new Error(
        `keine JSON-Datei (${typ || 'ohne Typ'}) — die Quelle muss auf die JSON-Datei des Modellbaums zeigen, nicht auf die HTML-Seite`,
      );
    return antwort.json();
  }
  return JSON.parse(readFileSync(ort, 'utf8'));
}

let baum;
try {
  baum = await laden(quelle);
  if (!Array.isArray(baum) || !baum.some((k) => k?.parent === '#' && k.data))
    throw new Error('kein Modellbaum (erwartet: Liste von Knoten mit id, parent und data)');
} catch (fehler) {
  // Den Inhalt nicht wiedergeben: Er kann aus einer fremden Seite stammen.
  const grund =
    fehler instanceof SyntaxError
      ? 'kein JSON'
      : fehler.cause?.code
        ? `${fehler.message} (${fehler.cause.code})`
        : fehler.message;
  ausgeben(
    `### Informationsmodell der Patient Summary

**Nicht abrufbar:** ${grund}. Abgleich nicht möglich — die Quelle prüfen (in der CI das Secret PS_INFORMATIONSMODELL_URL).`,
  );
  process.exit(3);
}
const heute = knotenAus(baum);
const wurzelname = baum.find((k) => k.parent === '#')?.data?.name ?? '';

if (aktualisieren) {
  const stand = wert('--stand');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(stand ?? '')) {
    console.error('Mit --aktualisieren bitte --stand JJJJ-MM-TT (Stand des Modells) angeben.');
    process.exit(2);
  }
  const abbild = {
    $kommentar:
      'Stand des Informationsmodells der Patient Summary, mit dem die Demo zuletzt abgeglichen wurde (DATENMODELL 8). Erzeugt von werkzeuge/informationsmodell-abgleichen.mjs --aktualisieren — erst nach Prüfung von DATENMODELL 8 neu schreiben, nie von Hand.',
    quelle:
      'Informationsmodell im öffentlichen CI-Build des Implementation Guide der Patient Summary',
    wurzel: wurzelname,
    stand,
    knoten: heute,
  };
  writeFileSync(ABBILD, `${JSON.stringify(abbild, null, 2)}\n`);
  ausgeben(`Abbild geschrieben: ${ABBILD} (Stand ${stand}, ${heute.length} Knoten).`);
  process.exit(0);
}

if (!existsSync(ABBILD)) {
  console.error(`${ABBILD} fehlt — erst mit --aktualisieren anlegen.`);
  process.exit(2);
}
const abbild = JSON.parse(readFileSync(ABBILD, 'utf8'));
const vorher = new Map(abbild.knoten.map((k) => [k.pfad, k]));
const jetzt = new Map(heute.map((k) => [k.pfad, k]));

const neu = heute.filter((k) => !vorher.has(k.pfad));
const entfallen = abbild.knoten.filter((k) => !jetzt.has(k.pfad));
const geaendert = [];
for (const k of heute) {
  const v = vorher.get(k.pfad);
  if (!v) continue;
  const was = [];
  if (v.kardinalitaet !== k.kardinalitaet)
    was.push(`Kardinalität ${v.kardinalitaet} → ${k.kardinalitaet}`);
  if (v.datentyp !== k.datentyp) was.push(`Datentyp ${v.datentyp || '—'} → ${k.datentyp || '—'}`);
  const vb = JSON.stringify(v.bindung ?? null);
  const kb = JSON.stringify(k.bindung ?? null);
  if (vb !== kb) {
    const namen = (b) => (b ? `${b.wertelisten.join(', ') || '—'} (${b.codes} Codes)` : 'keine');
    was.push(`Wertelisten ${namen(v.bindung)} → ${namen(k.bindung)}`);
  }
  if (v.beschreibung !== k.beschreibung) was.push('Beschreibung');
  if (was.length > 0) geaendert.push({ pfad: k.pfad, was });
}

const zeilen = [
  '### Informationsmodell der Patient Summary',
  '',
  `Abgeglichen: Stand ${abbild.stand} (${abbild.knoten.length} Knoten). Heute: ${heute.length} Knoten.`,
];
if (wurzelname !== abbild.wurzel)
  zeilen.push('', `Wurzel umbenannt: „${abbild.wurzel}“ → „${wurzelname}“.`);
const liste = (titel, eintraege) => {
  if (eintraege.length === 0) return;
  zeilen.push('', `**${titel} (${eintraege.length})**`, '');
  for (const e of eintraege.slice(0, 80)) zeilen.push(`- ${e}`);
  if (eintraege.length > 80) zeilen.push(`- … und ${eintraege.length - 80} weitere`);
};
liste(
  'Neu',
  neu.map((k) => `${k.pfad} (${k.kardinalitaet || '—'})`),
);
liste(
  'Entfallen',
  entfallen.map((k) => k.pfad),
);
liste(
  'Geändert',
  geaendert.map((g) => `${g.pfad}: ${g.was.join('; ')}`),
);
const abweichend =
  neu.length + entfallen.length + geaendert.length > 0 || wurzelname !== abbild.wurzel;
zeilen.push(
  '',
  abweichend
    ? 'Das Modell hat sich geändert. DATENMODELL 8 prüfen und fortschreiben, dann das Abbild neu schreiben: `node werkzeuge/informationsmodell-abgleichen.mjs --aktualisieren --stand JJJJ-MM-TT`.'
    : 'Keine Änderung seit dem letzten Abgleich.',
);
ausgeben(zeilen.join('\n'));
process.exit(abweichend ? 1 : 0);
