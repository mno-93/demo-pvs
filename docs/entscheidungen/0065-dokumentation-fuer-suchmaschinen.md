# 0065 — Dokumentation für Suchmaschinen und KI-Assistenten

**Datum:** 30.11.2026 · **Status:** angenommen · **ergänzt:** 0025

## Zusammenhang

Die gehostete Demo ist eine Anwendung: Ihr HTML enthält nur ein leeres Wurzelelement, der Inhalt
entsteht im Browser. Bisher trug die Startseite außerdem `noindex, nofollow`. Suchmaschinen fanden
deshalb nichts, und KI-Assistenten, die Adressen nicht selbst abrufen, sondern nur über einen
Suchindex lesen (etwa Microsoft Copilot über Bing), konnten weder die Demo noch ihre Dokumentation
heranziehen. Die Dokumentation liegt zwar im öffentlichen Repository, dort aber als Quelltext neben
dem Code.

## Entscheidung

1. **Die Dokumentation wird mitveröffentlicht.** `werkzeuge/doku-spiegeln.mjs` wandelt `README.md`
   und `docs/**` beim Bau der gehosteten Fassung in statische HTML-Seiten ohne JavaScript unter
   `<basis>doku/` um, mit Übersicht `doku/index.html`. Anker folgen dem Schema von GitHub, damit
   bestehende Verweise (`SPEZIFIKATION.md#11-vorführung`) treffen. Verweise auf Dateien, die nicht
   gespiegelt werden, zeigen auf die Dateiansicht im Repository (`QUELLTEXT_URL`). Der Bau bricht
   ab, wenn ein Verweis oder Anker im Spiegel ins Leere geht.
2. **Die Startseite ist indexierbar.** Sie trägt kein `noindex` mehr, dafür eine Beschreibung, den
   Bestätigungs-Tags der Bing Webmaster Tools und der Google Search Console und in `<noscript>` Verweise auf die Dokumentation.
   `404.html` bleibt `noindex`.
3. **Suchmaschinen bekommen eine Karte.** Auf `main` setzt der Workflow `SEITE_URL`; dann entstehen
   `sitemap.xml` (Startseite und alle Doku-Seiten) und kanonische Adressen. `llms.txt` listet die
   Seiten für KI-Assistenten. Die Schlüsseldatei für IndexNow liegt an der Basis; der Workflow
   „Bei Bing melden“ (`indexnow.yml`, nur von Hand) meldet die Adressen der Sitemap.
4. **Vorschauen bleiben draußen.** `vorschau-einbauen.mjs` setzt in jeder Seite einer Vorschau
   `noindex, nofollow` und entfernt dort Sitemap, `llms.txt` und Schlüssel: Diskussionsstände sollen
   nicht als Stand der Demo gefunden werden.

## Verworfene Alternativen

**Vorab gerenderte Seiten der Anwendung (Prerendering).** Zeigte Suchmaschinen den Startbestand
der fiktiven Praxis — Bildschirme ohne Erklärung, die über die Aussage der Demo wenig verraten und
mit jeder Oberflächenänderung neu entstehen müssten. Die Dokumentation erklärt, was die Demo zeigt.

**Nur auf das Repository verweisen.** GitHub-Dateiansichten werden zwar indexiert, aber als
Quelltext zwischen Code und Konfiguration; Verweise zwischen den Dokumenten führen in die
Dateiansicht statt auf eine lesbare Seite, und Abschnitte sind nicht kanonisch adressierbar.

**IndexNow bei jedem Push.** IndexNow erwartet Meldungen bei geänderten Inhalten; häufige Meldungen
unveränderter Adressen können als Missbrauch gelten. Gemeldet wird deshalb von Hand.

## Folgen

- Der Spiegel kennt nur das Markdown, das die Dokumentation nutzt (`werkzeuge/doku-spiegeln.mjs`,
  Tests daneben). Neue Auszeichnungen dort ergänzen; rohes HTML erscheint als Text.
- Was in `docs/` steht, ist mit der nächsten Veröffentlichung von `main` als eigene Seite auffindbar —
  die Regeln für das Repository (`CLAUDE.md`, „Was nie ins Repository darf“) gelten unverändert.
- ⚠ Ob und wann Bing und Google die Seiten aufnehmen, entscheiden sie; Sitemap und IndexNow sind
  Hinweise. Google nimmt keine IndexNow-Meldungen an; dort wird die Sitemap in der Search Console
  eingereicht (Nachtrag 30.11.2026).
