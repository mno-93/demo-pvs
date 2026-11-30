# 0066 — Abgleich mit den veröffentlichten Spezifikationen

**Datum:** 30.11.2026 · **Status:** angenommen · **ergänzt:** 0041, 0042, 0048

## Zusammenhang

Die CI prüft jede Ausgabe der Demo mit dem HL7 FHIR Validator — gegen die Paketversionen, die in
`werkzeuge/fhir-validator.json` eingetragen sind (ADR 0041). Ob es inzwischen neuere gibt, prüfte
niemand; die eingetragenen Fassungen veralten still. Für die Patient Summary gibt es noch keine
Profile, nur das Informationsmodell im öffentlichen CI-Build ihres Implementation Guide. Den
Abgleich mit ihm (DATENMODELL 8) machte bisher jemand von Hand, wenn er daran dachte. Am 30.11.2026
lag die eingetragene TI-Version zwei Freigaben zurück (1.5.0-ballot.2 statt 1.5.0), und
DATENMODELL 8 beschrieb das Modell vom 17.11. — seither 27 neue, 24 entfallene und 34 geänderte
Knoten.

## Entscheidung

1. **Wöchentlicher Abgleich** (`.github/workflows/abgleich.yml`, montags und auf Abruf):
   - `werkzeuge/pakete-aktuell.mjs` fragt für jedes eingetragene Paket — Validator (Hauptlauf und
     Vorschau) und Generator der Profilregeln — die öffentliche FHIR-Paket-Registry. Gemeldet
     werden neue Versionen, freigegebene Ballots und neue Ballots.
   - Gibt es Neues, prüft der Validator die Demo **probehalber gegen die jüngsten Versionen**
     (Hauptlauf mit Freigaben, Vorschau auch mit Ballots; `FHIR_VALIDATOR_KONFIG`).
   - `werkzeuge/informationsmodell-abgleichen.mjs` vergleicht das Informationsmodell der Patient
     Summary mit dem Stand, gegen den die Demo zuletzt abgeglichen wurde
     (`daten/abgleich/ps-informationsmodell.json`: je Knoten Pfad, Kardinalität, Datentyp,
     Wertelisten; Beschreibung als Prüfsumme). Die Adresse steht im Secret
     `PS_INFORMATIONSMODELL_URL`, nicht im Repository.
   - Das Ergebnis steht auf der Seite des Laufs und in **einem** Issue, das der Workflow
     fortschreibt und schließt, sobald nichts mehr abweicht.
2. **Umgestellt wird nie automatisch.** Eine neue Version heißt: Spezifikation lesen, Simulator,
   Profilregeln und Doku nachziehen, dann eintragen. Ein geändertes Modell heißt: DATENMODELL 8
   prüfen und fortschreiben, dann das Abbild neu schreiben.
3. **In jeder CI** hält ein Test Abbild und DATENMODELL 8 zusammen: derselbe Stand, dieselbe Wurzel.

## Verworfene Alternativen

- **Pakete automatisch umstellen (Pull Request wie Dependabot).** Eine neue Fassung einer
  Spezifikation ist kein Sicherheitsupdate: Sie ändert Wege, Regeln und Texte der Demo. Ein Pull
  Request, der nur die Nummer umstellt, liefe womöglich durch und ließe die Doku zurück.
- **Bei jedem Push gegen das Neueste prüfen und scheitern.** Eine Veröffentlichung außerhalb des
  Repositorys bräche dann fremde Änderungen, die nichts damit zu tun haben.
- **Das Informationsmodell als Kopie einchecken und vergleichen.** Beschreibungen enthalten
  Verweise auf interne Ablagen; das Abbild hält nur, was der Abgleich braucht, Beschreibungen nur
  als Prüfsumme.

## Folgen

- Neue Fassungen fallen spätestens nach einer Woche auf; der Probelauf zeigt, was sie an der Demo
  brechen würden, bevor jemand umstellt.
- Sobald der Implementation Guide der Patient Summary Profile enthält, kommt sein Paket in den
  Probelauf und danach in den Hauptlauf; der Abgleich auf Modellebene bleibt für die Teile ohne
  Profil.
- ▸ Ohne Secret läuft der Modellabgleich nicht; der Workflow meldet das, statt „keine Änderung“ zu
  behaupten.
- Ist die Quelle nicht abrufbar oder kein Modellbaum (etwa die HTML-Seite statt der JSON-Datei), meldet
  das Werkzeug den Grund ohne die Adresse und endet mit 3; der Bericht hält das Issue offen, der Lauf
  ist rot (Nachtrag 30.11.2026, nach dem ersten Lauf mit Secret).
