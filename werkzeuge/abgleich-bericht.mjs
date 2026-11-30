#!/usr/bin/env node
/**
 * Bericht des Abgleichs als Issue (ADR 0066, .github/workflows/abgleich.yml).
 *
 * Liest die Teilberichte aus `ausgabe/abgleich/` — Paketversionen, Probelauf des Validators mit
 * den jüngsten Versionen, Informationsmodell der Patient Summary — und hält ein einziges offenes
 * Issue „Abgleich mit den veröffentlichten Spezifikationen“ aktuell: anlegen oder fortschreiben,
 * solange etwas abweicht; schließen, sobald nichts mehr abweicht. So entsteht je Neuerung genau
 * eine Erinnerung, keine Flut.
 *
 * Braucht GH_TOKEN (Rechte `issues: write`), GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID.
 * Ohne Token schreibt es den Bericht nur auf die Konsole.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ORDNER = join('ausgabe', 'abgleich');
const TITEL = 'Abgleich mit den veröffentlichten Spezifikationen';
const lesen = (datei) =>
  existsSync(join(ORDNER, datei)) ? readFileSync(join(ORDNER, datei), 'utf8').trim() : '';

const pakete = existsSync(join(ORDNER, 'pakete.json'))
  ? JSON.parse(readFileSync(join(ORDNER, 'pakete.json'), 'utf8'))
  : { abweichend: 0 };
// abweichend | fehler (Quelle nicht abrufbar) | leer (keine Änderung oder übersprungen)
const modellAbweichend = ['abweichend', 'fehler'].includes(lesen('modell.status'));
const validierung = lesen('validierung.status'); // bestanden | Fehler | leer (nicht gelaufen)
const abweichend = pakete.abweichend > 0 || modellAbweichend;

const lauf = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
const text = [
  `Stand des Abgleichs: [Lauf](${lauf}). Dieses Issue schreibt der Workflow „Abgleich mit den Spezifikationen“ fort; es schließt sich, sobald nichts mehr abweicht.`,
  '',
  lesen('pakete.md'),
  '',
  validierung
    ? `**Probelauf des FHIR-Validators mit den jüngsten Versionen:** ${validierung} — Einzelheiten auf der Seite des Laufs.`
    : '',
  '',
  lesen('modell.md'),
  '',
  '**Vorgehen** (docs/ENTWICKLUNG.md, „Abgleich mit den Spezifikationen“): Spezifikation lesen, Simulator und Doku nachziehen, dann Version in `werkzeuge/fhir-validator.json` bzw. das Abbild des Informationsmodells neu eintragen. Nie nur die Nummer umstellen.',
]
  .filter((z, i, a) => z !== '' || a[i - 1] !== '')
  .join('\n');

const token = process.env.GH_TOKEN;
if (!token) {
  console.log(text);
  process.exit(0);
}

const api = `https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}`;
async function aufruf(methode, pfad, koerper) {
  const antwort = await fetch(`${api}${pfad}`, {
    method: methode,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(koerper ? { 'content-type': 'application/json' } : {}),
    },
    body: koerper ? JSON.stringify(koerper) : undefined,
  });
  if (!antwort.ok) throw new Error(`${methode} ${pfad}: ${antwort.status} ${await antwort.text()}`);
  return antwort.status === 204 ? null : antwort.json();
}

const offen = (await aufruf('GET', '/issues?state=open&per_page=100')).find(
  (i) => i.title === TITEL && !i.pull_request,
);
if (abweichend) {
  if (offen) {
    await aufruf('PATCH', `/issues/${offen.number}`, { body: text });
    console.log(`Issue #${offen.number} fortgeschrieben.`);
  } else {
    const neu = await aufruf('POST', '/issues', { title: TITEL, body: text });
    console.log(`Issue #${neu.number} angelegt.`);
  }
} else if (offen) {
  await aufruf('POST', `/issues/${offen.number}/comments`, {
    body: `Nichts weicht mehr ab ([Lauf](${lauf})). Geschlossen.`,
  });
  await aufruf('PATCH', `/issues/${offen.number}`, { state: 'closed' });
  console.log(`Issue #${offen.number} geschlossen.`);
} else {
  console.log('Nichts weicht ab, kein Issue offen.');
}
