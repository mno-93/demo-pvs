import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SCHLUESSEL,
  anker,
  defekteVerweise,
  inline,
  mdHtml,
  spiegeln,
  verweisAufloesen,
} from './doku-spiegeln.mjs';

describe('Doku-Spiegel: Umwandlung', () => {
  it('bildet Anker wie GitHub', () => {
    expect(anker('2.2 UX-Grundsätze — eine Blaupause')).toBe('22-ux-grundsätze--eine-blaupause');
    expect(anker('4.4 ✦ Klickpfade (06.11.2026)')).toBe('44--klickpfade-06112026');
    expect(anker('`npm run pruefen` **laufen**')).toBe('npm-run-pruefen-laufen');
  });

  it('setzt Code, Verweise, fett und kursiv und maskiert HTML', () => {
    const h = inline('**fett** _kursiv_ `a<b>` [Text](x.md) <script> <https://example.org>', (z) =>
      z.replace('.md', '.html'),
    );
    expect(h).toContain('<strong>fett</strong>');
    expect(h).toContain('<em>kursiv</em>');
    expect(h).toContain('<code>a&lt;b&gt;</code>');
    expect(h).toContain('<a href="x.html">Text</a>');
    expect(h).toContain('&lt;script&gt;');
    expect(h).toContain('<a href="https://example.org">https://example.org</a>');
    expect(inline('snake_case_name bleibt')).toBe('snake_case_name bleibt');
  });

  it('lässt einen Verweis ohne Ziel als Text stehen', () => {
    expect(inline('[Quelle](../x.ts)', () => null)).toBe('Quelle');
  });

  it('wandelt Überschriften, Absätze, Tabellen und Code', () => {
    const h = mdHtml(
      '# Titel\n\nZeile eins\numbrochen.\n\n| A | B |\n| - | - |\n| `x \\| y` | 2 |\n\n```bash\nnpm <run>\n```\n',
    );
    expect(h).toContain('<h1 id="titel">Titel</h1>');
    expect(h).toContain('<p>Zeile eins umbrochen.</p>');
    expect(h).toContain('<th>A</th><th>B</th>');
    expect(h).toContain('<td><code>x | y</code></td><td>2</td>');
    expect(h).toContain('<pre><code>npm &lt;run&gt;</code></pre>');
  });

  it('macht doppelte Überschriften eindeutig', () => {
    const h = mdHtml('## Beispiel\n\n## Beispiel\n');
    expect(h).toContain('id="beispiel"');
    expect(h).toContain('id="beispiel-1"');
  });

  it('verschachtelt Listen und hält nummerierte Punkte zusammen', () => {
    const h = mdHtml(
      '1. **Erster** Punkt\n   mit Fortsetzung\n   - Unterpunkt\n2. Zweiter\n\nText endet am\n2026. Nicht als Liste\n',
    );
    expect(h).toMatch(
      /^<ol>\n<li><strong>Erster<\/strong> Punkt mit Fortsetzung\n<ul>\n<li>Unterpunkt<\/li>/,
    );
    expect(h).toContain('<li>Zweiter</li>');
    expect(h).toContain('<p>Text endet am 2026. Nicht als Liste</p>');
    expect(mdHtml('3. Drei\n4. Vier\n')).toContain('<ol start="3">');
  });

  it('löst Verweise auf gespiegelte Seiten, Abbildungen und Quelltext auf', () => {
    const q = 'https://github.com/k/r/blob/main';
    expect(verweisAufloesen('docs/SPEZIFIKATION.md#11-x', 'README.md', q)).toBe(
      'SPEZIFIKATION.html#11-x',
    );
    expect(verweisAufloesen('../SPEZIFIKATION.md', 'docs/entscheidungen/0001-a.md', q)).toBe(
      '../SPEZIFIKATION.html',
    );
    expect(verweisAufloesen('0002-b.md', 'docs/entscheidungen/0001-a.md', q)).toBe('0002-b.html');
    expect(verweisAufloesen('abbildungen/datenmodell.svg', 'docs/DATENMODELL.md', q)).toBe(
      'abbildungen/datenmodell.svg',
    );
    expect(verweisAufloesen('../packages/kern/src/uhr.ts', 'docs/ARCHITEKTUR.md', q)).toBe(
      `${q}/packages/kern/src/uhr.ts`,
    );
    expect(verweisAufloesen('../packages/kern/src/uhr.ts', 'docs/ARCHITEKTUR.md', null)).toBeNull();
    expect(verweisAufloesen('https://example.org/a', 'README.md', q)).toBe('https://example.org/a');
  });
});

describe('Doku-Spiegel: Ausgabe', () => {
  let ordner;
  afterEach(() => ordner && rmSync(ordner, { recursive: true, force: true }));

  function aufbauen() {
    ordner = mkdtempSync(join(tmpdir(), 'doku-spiegel-'));
    const wurzel = join(ordner, 'repo');
    const ziel = join(ordner, 'dist');
    mkdirSync(join(wurzel, 'docs', 'entscheidungen'), { recursive: true });
    mkdirSync(ziel);
    writeFileSync(join(ziel, 'index.html'), '<!doctype html>');
    writeFileSync(
      join(wurzel, 'README.md'),
      '# Demo\n\n[Spezifikation](docs/SPEZIFIKATION.md#zweck)\n',
    );
    writeFileSync(join(wurzel, 'docs', 'SPEZIFIKATION.md'), '# Spezifikation\n\n## Zweck\n');
    writeFileSync(join(wurzel, 'docs', 'entscheidungen', '0001-a.md'), '# 0001 — A\n');
    return { wurzel, ziel };
  }

  it('schreibt Seiten, Übersicht, llms.txt, Schlüssel und Sitemap', () => {
    const { wurzel, ziel } = aufbauen();
    const seiten = spiegeln({
      wurzel,
      ziel,
      seiteUrl: 'https://k.github.io/r/',
      quelltextUrl: null,
    });
    expect(seiten.map((s) => s.pfad)).toEqual([
      'doku/index.html',
      'doku/README.html',
      'doku/SPEZIFIKATION.html',
      'doku/entscheidungen/0001-a.html',
    ]);
    const spez = readFileSync(join(ziel, 'doku', 'SPEZIFIKATION.html'), 'utf8');
    expect(spez).toContain('<title>Spezifikation · Demo-PVS</title>');
    expect(spez).toContain(
      '<link rel="canonical" href="https://k.github.io/r/doku/SPEZIFIKATION.html">',
    );
    expect(readFileSync(join(ziel, 'doku', 'entscheidungen', '0001-a.html'), 'utf8')).toContain(
      '<a href="../../">Demo öffnen</a>',
    );
    expect(readFileSync(join(ziel, 'sitemap.xml'), 'utf8')).toContain(
      '<loc>https://k.github.io/r/doku/entscheidungen/0001-a.html</loc>',
    );
    expect(readFileSync(join(ziel, 'llms.txt'), 'utf8')).toContain(
      '- [0001 — A](https://k.github.io/r/doku/entscheidungen/0001-a.html)',
    );
    expect(readFileSync(join(ziel, `${SCHLUESSEL}.txt`), 'utf8').trim()).toBe(SCHLUESSEL);
    expect(defekteVerweise(ziel)).toEqual([]);
  });

  it('schreibt ohne öffentliche Adresse keine Sitemap', () => {
    const { wurzel, ziel } = aufbauen();
    writeFileSync(join(ziel, 'sitemap.xml'), 'alt');
    spiegeln({ wurzel, ziel, seiteUrl: null, quelltextUrl: null });
    expect(existsSync(join(ziel, 'sitemap.xml'))).toBe(false);
    expect(readFileSync(join(ziel, 'doku', 'README.html'), 'utf8')).not.toContain('canonical');
  });

  it('meldet fehlende Seiten und Anker', () => {
    const { wurzel, ziel } = aufbauen();
    writeFileSync(
      join(wurzel, 'README.md'),
      '# Demo\n\n[Fehlt](docs/SPEZIFIKATION.md#gibt-es-nicht)\n',
    );
    spiegeln({ wurzel, ziel, seiteUrl: null, quelltextUrl: null });
    expect(defekteVerweise(ziel)).toEqual([
      expect.stringContaining('SPEZIFIKATION.html#gibt-es-nicht (Anker fehlt)'),
    ]);
  });
});
