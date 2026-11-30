/**
 * Versionen von FHIR-Paketen vergleichen (SemVer mit Vorabversionen wie `1.4.0-ballot.1`) — für
 * werkzeuge/pakete-aktuell.mjs, getestet in werkzeuge/abgleich.test.mjs.
 */

function zerlegen(v) {
  const [kern, vorab] = String(v).split(/-(.*)/s);
  return {
    zahlen: kern.split('.').map((x) => Number(x) || 0),
    vorab: vorab ? vorab.split('.') : [],
  };
}

/** < 0, wenn a älter ist als b. Eine Vorabversion ist älter als die Freigabe derselben Zahlen. */
export function vergleichen(a, b) {
  const x = zerlegen(a);
  const y = zerlegen(b);
  for (let i = 0; i < Math.max(x.zahlen.length, y.zahlen.length); i++) {
    const d = (x.zahlen[i] ?? 0) - (y.zahlen[i] ?? 0);
    if (d !== 0) return d;
  }
  if (x.vorab.length === 0 || y.vorab.length === 0) return y.vorab.length - x.vorab.length;
  for (let i = 0; i < Math.max(x.vorab.length, y.vorab.length); i++) {
    const p = x.vorab[i];
    const q = y.vorab[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const zp = /^\d+$/.test(p);
    const zq = /^\d+$/.test(q);
    if (zp && zq && Number(p) !== Number(q)) return Number(p) - Number(q);
    if (zp !== zq) return zp ? -1 : 1;
    if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}
