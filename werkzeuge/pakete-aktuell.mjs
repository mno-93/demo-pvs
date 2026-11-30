#!/usr/bin/env node
/**
 * Sind die FHIR-Pakete, gegen die die Demo prüft, noch die zuletzt veröffentlichten? (ADR 0066)
 *
 * Liest die Pakete aus `werkzeuge/fhir-validator.json` (Hauptlauf und Vorschau) und aus dem
 * Generator der Profilregeln (`werkzeuge/profilregeln-erzeugen.mjs`) und fragt für jedes die
 * öffentliche FHIR-Paket-Registry nach seinen Versionen. Gemeldet wird je Paket:
 * - **neue Version**: eine jüngere Freigabe als die eingetragene;
 * - **freigegeben**: ein eingetragener Ballot ist inzwischen als Version erschienen;
 * - **neuer Ballot**: ein jüngerer Ballot als der eingetragene (für eingetragene Ballots) oder ein
 *   Ballot über der eingetragenen Freigabe (Hinweis, keine Abweichung).
 *
 * Aufruf: node werkzeuge/pakete-aktuell.mjs [--json <Datei>] [--neueste <Datei>] [--streng]
 * - `--neueste`: schreibt eine Fassung der Validator-Konfiguration mit den jüngsten Versionen —
 *   Hauptlauf mit Freigaben, Vorschau auch mit Ballots —, um die Demo probehalber dagegen zu
 *   prüfen (FHIR_VALIDATOR_KONFIG, werkzeuge/fhir-validieren.mjs).
 * - `--streng`: Rückgabewert 1, wenn es neue Versionen oder Freigaben gibt.
 *
 * Umgestellt wird nie automatisch: Eine neue Version heißt Spezifikation lesen, Simulator und Doku
 * nachziehen (docs/QUELLEN.md), dann die Version eintragen.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { vergleichen } from './versionen.mjs';

const REGISTRIES = ['https://packages.fhir.org', 'https://packages.simplifier.net'];
const argumente = process.argv.slice(2);
const wert = (name) => {
  const i = argumente.indexOf(name);
  return i >= 0 ? argumente[i + 1] : undefined;
};

const istFreigabe = (v) => !String(v).includes('-');
const kernVon = (v) => String(v).split('-')[0];

/* ---------- Eingetragene Pakete ---------- */

const konfiguration = JSON.parse(readFileSync('werkzeuge/fhir-validator.json', 'utf8'));
const generator = readFileSync('werkzeuge/profilregeln-erzeugen.mjs', 'utf8');
const eintraege = [
  ...konfiguration.pakete.map((p) => ({ p, ort: 'Validator (Hauptlauf)' })),
  ...(konfiguration.vorschau?.pakete ?? []).map((p) => ({ p, ort: 'Validator (Vorschau)' })),
  ...(konfiguration.vorschau?.dateien ?? []).map((d) => ({
    p: d.paket,
    ort: 'Validator (Vorschau, Datei)',
  })),
  ...[...generator.matchAll(/'([a-z0-9.]+#[0-9][^']*)'/g)].map((m) => ({
    p: m[1],
    ort: 'Profilregeln',
  })),
].map(({ p, ort }) => {
  const [name, version] = p.split('#');
  return { name, version, ort };
});

/* ---------- Registry ---------- */

async function versionenVon(name) {
  for (const basis of REGISTRIES) {
    try {
      const antwort = await fetch(`${basis}/${name}`, { headers: { accept: 'application/json' } });
      if (!antwort.ok) continue;
      const d = await antwort.json();
      const versionen = Object.keys(d.versions ?? {});
      if (versionen.length > 0) return { versionen, quelle: basis };
    } catch {
      // nächste Registry
    }
  }
  return null;
}

const namen = [...new Set(eintraege.map((e) => e.name))];
const bekannt = new Map(await Promise.all(namen.map(async (n) => [n, await versionenVon(n)])));

/* ---------- Bewerten ---------- */

const ergebnisse = [];
for (const e of eintraege) {
  const r = bekannt.get(e.name);
  if (!r) {
    ergebnisse.push({ ...e, lage: 'nicht gefunden' });
    continue;
  }
  const sortiert = [...r.versionen].sort(vergleichen);
  const freigaben = sortiert.filter(istFreigabe);
  const neuesteFreigabe = freigaben.at(-1) ?? null;
  const neueste = sortiert.at(-1) ?? null;
  let lage = 'aktuell';
  let ziel = null;
  if (istFreigabe(e.version)) {
    if (neuesteFreigabe && vergleichen(neuesteFreigabe, e.version) > 0) {
      lage = 'neue Version';
      ziel = neuesteFreigabe;
    } else if (neueste && vergleichen(neueste, e.version) > 0) {
      lage = 'Ballot verfügbar';
      ziel = neueste;
    }
  } else {
    const freigegeben = freigaben.filter((f) => vergleichen(f, kernVon(e.version)) >= 0).at(-1);
    if (freigegeben) {
      lage = 'freigegeben';
      ziel = freigegeben;
    } else if (neueste && vergleichen(neueste, e.version) > 0) {
      lage = 'neuer Ballot';
      ziel = neueste;
    }
  }
  ergebnisse.push({ ...e, lage, ziel, neuesteFreigabe, neueste });
}

/** Abweichung, die eine Prüfung verlangt; „Ballot verfügbar“ ist nur ein Hinweis. */
const ABWEICHEND = new Set(['neue Version', 'freigegeben', 'neuer Ballot', 'nicht gefunden']);
const abweichend = ergebnisse.filter((e) => ABWEICHEND.has(e.lage));

/* ---------- Ausgeben ---------- */

const zeilen = [
  '### FHIR-Pakete gegen die Registry',
  '',
  '| Paket | eingetragen | wo | Lage | jüngste |',
  '| --- | --- | --- | --- | --- |',
  ...ergebnisse
    .filter((e) => e.lage !== 'aktuell')
    .map(
      (e) =>
        `| ${e.name} | ${e.version} | ${e.ort} | ${ABWEICHEND.has(e.lage) ? `**${e.lage}**` : e.lage} | ${e.ziel ?? '—'} |`,
    ),
  '',
  `${ergebnisse.filter((e) => e.lage === 'aktuell').length} von ${ergebnisse.length} Einträgen aktuell.`,
];
if (abweichend.length === 0)
  zeilen.splice(2, 2 + ergebnisse.filter((e) => e.lage !== 'aktuell').length);
const markdown = zeilen.join('\n');
console.log(markdown);
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);

const json = wert('--json');
if (json) {
  mkdirSync(dirname(json), { recursive: true });
  writeFileSync(
    json,
    `${JSON.stringify({ abweichend: abweichend.length, ergebnisse }, null, 2)}\n`,
  );
}

const neuesteDatei = wert('--neueste');
if (neuesteDatei) {
  // Hauptlauf mit den jüngsten Freigaben, Vorschau mit dem Jüngsten überhaupt.
  const ersetzen = (liste, mitBallot) =>
    liste.map((p) => {
      const [name, version] = p.split('#');
      const r = ergebnisse.find((e) => e.name === name && e.version === version);
      const ziel = mitBallot ? r?.neueste : r?.neuesteFreigabe;
      return ziel && vergleichen(ziel, version) > 0 ? `${name}#${ziel}` : p;
    });
  const neu = JSON.parse(JSON.stringify(konfiguration));
  neu.pakete = ersetzen(konfiguration.pakete, false);
  if (neu.vorschau) {
    neu.vorschau.pakete = ersetzen(konfiguration.vorschau.pakete, true);
    // Pakete ohne Registry-Eintrag kommen, sobald es einen gibt, aus der Registry.
    neu.vorschau.dateien = (konfiguration.vorschau.dateien ?? []).filter((d) => {
      const [name, version] = d.paket.split('#');
      const r = ergebnisse.find((e) => e.name === name && e.version === version);
      if (r?.neueste && vergleichen(r.neueste, version) > 0) {
        neu.vorschau.pakete.push(`${name}#${r.neueste}`);
        return false;
      }
      return true;
    });
  }
  mkdirSync(dirname(neuesteDatei), { recursive: true });
  writeFileSync(neuesteDatei, `${JSON.stringify(neu, null, 2)}\n`);
}

const nurFreigaben = ['neue Version', 'freigegeben', 'neuer Ballot'];
process.exit(
  argumente.includes('--streng') && abweichend.some((e) => nurFreigaben.includes(e.lage)) ? 1 : 0,
);
