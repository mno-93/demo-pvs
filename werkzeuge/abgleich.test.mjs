import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { vergleichen } from './versionen.mjs';

/** Abgleich mit den Spezifikationen (ADR 0066): Versionsvergleich und Stand des Abbilds. */

describe('Versionen von FHIR-Paketen', () => {
  it('ordnet Ballots vor der Freigabe derselben Version ein', () => {
    const sortiert = [
      '1.5.0',
      '1.4.0-ballot.2',
      '1.5.0-ballot.2',
      '1.4.0',
      '1.4.0-ballot.1',
      '1.5.0-ballot.10',
    ].sort(vergleichen);
    expect(sortiert).toEqual([
      '1.4.0-ballot.1',
      '1.4.0-ballot.2',
      '1.4.0',
      '1.5.0-ballot.2',
      '1.5.0-ballot.10',
      '1.5.0',
    ]);
  });

  it('vergleicht Zahlen als Zahlen und Ballots ohne Nummer', () => {
    expect(vergleichen('1.50.0', '1.48.0')).toBeGreaterThan(0);
    expect(vergleichen('2.0.0-ballot', '2.0.0')).toBeLessThan(0);
    expect(vergleichen('1.0.0-ballot', '1.0.0-ballot.1')).toBeLessThan(0);
    expect(vergleichen('5.4.1', '5.4.1')).toBe(0);
  });
});

describe('Abbild des Informationsmodells', () => {
  const abbild = JSON.parse(readFileSync('daten/abgleich/ps-informationsmodell.json', 'utf8'));
  const datenmodell = readFileSync('docs/DATENMODELL.md', 'utf8');
  const abschnitt = datenmodell.slice(datenmodell.indexOf('## 8 '));

  it('nennt in DATENMODELL 8 denselben Stand und dieselbe Wurzel wie das Abbild', () => {
    // Wer das Abbild neu schreibt, hat DATENMODELL 8 geprüft — und umgekehrt.
    const [j, m, t] = abbild.stand.split('-');
    expect(abschnitt).toContain(`Stand ${t}.${m}.${j}`);
    expect(abschnitt).toContain(`„${abbild.wurzel}“`);
  });

  it('nennt keine Adresse der Quelle — die steht nur im Secret der CI', () => {
    expect(JSON.stringify(abbild)).not.toMatch(/https?:\/\/[^"]*github\.io/);
  });
});

describe('Abgleich des Informationsmodells', () => {
  it('meldet eine Quelle ohne Modellbaum als Fehler, nicht als Abweichung', () => {
    // Ein Absturz endete früher mit 1 und galt als „abweichend“ — ohne Text im Bericht.
    const lauf = spawnSync(
      process.execPath,
      ['werkzeuge/informationsmodell-abgleichen.mjs', '--quelle', 'package.json'],
      { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } },
    );
    expect(lauf.status).toBe(3);
    expect(lauf.stdout).toContain('**Nicht abrufbar:** kein Modellbaum');
  });
});
