// Tests für kubun-core v2 (Konzept v1, Abschnitt 13, Schritte 1 bis 3). Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadSchema, render } from '../tools/build.mjs';

const require = createRequire(import.meta.url);
const K = require('../core/kubun-core.js');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const FILMS = JSON.parse(html.match(/const FILMS = (\[.*?\]);\n/s)[1]);
const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;

// ---------- Schritt 1: Schemadatei ----------
test('Schema: Film-Kubun rechnet vollständig aus der Schemadatei', () => {
  const schema = loadSchema();
  assert.equal(schema.core, 2);
  assert.equal(schema.curation.status, 'vorläufig');
  const gsum = Object.values(schema.groups).reduce((s, g) => s + g.weight, 0);
  assert.equal(round(gsum, 6), 1, 'Gruppengewichte summieren sich zu 1');
  const kb = K.createKubun(FILMS, schema);
  // jede vergleichbare Spalte aus dem Schema ist eine Facette, mit Gewicht aus Gruppe × Anteil
  const expected = schema.properties.filter(p => p.weight !== 0).map(p => p.key).sort();
  assert.deepEqual(kb.facets.map(f => f.key).sort(), expected);
  assert.equal(round(kb.weightTotal, 6), 1, 'Facettengewichte summieren sich zu 1');
  const w = Object.fromEntries(kb.facets.map(f => [f.key, round(f.w, 4)]));
  assert.deepEqual(w, { year: 0.15, runtime: 0.04, genres: 0.14, tags: 0.21, directors: 0.15, cast: 0.1, countries: 0.105, language: 0.045, format: 0.06 });
  // τ kommt aus dem Schema, nicht aus der Spannweite der Daten
  assert.equal(kb.facets.find(f => f.key === 'year').tau, 10);
  assert.equal(kb.facets.find(f => f.key === 'runtime').tau, 30);
  // alle Paare liegen in [0, 1]
  for (let i = 0; i < FILMS.length; i += 7) for (let j = 0; j < FILMS.length; j += 11) {
    const d = kb.distance(FILMS[i], FILMS[j]).d; assert.ok(d >= 0 && d <= 1);
  }
  assert.equal(kb.distance(FILMS[0], FILMS[0]).d, 0);
});

test('Schema: index.html enthält den aktuellen Kern und das aktuelle Schema', () => {
  assert.equal(render(html), html, 'npm run build ausführen');
  assert.ok(html.includes('kb.distanceSym('), 'Karte rechnet symmetrisch');
  assert.ok(html.includes('KubunCore.createKubun(FILMS, KUBUN_SCHEMA, {'), 'App übergibt das ganze Schema (Gruppen, τ, Tversky) und die Meta-Kubuns');
});

// ---------- Schritt 2: kubun-core v2 ----------
const listSchema = (extra = {}) => ({ core: 2, properties: [Object.assign({ key: 'genres', type: 'links', alpha: 0.8, beta: 0.2, idf: false }, extra)] });

test('Teilmengen-Fall: gerichteter Tversky-Index 0,71 und 0,38', () => {
  const A = { genres: ['Drama'] }, B = { genres: ['Drama', 'Krimi', 'Thriller'] };
  const kb = K.createKubun([A, B], listSchema());
  assert.equal(round(1 - kb.distance(A, B).d), 0.71); // Zentrum {Drama}
  assert.equal(round(1 - kb.distance(B, A).d), 0.38); // Zentrum {Drama, Krimi, Thriller}
  // der alte Overlap-Koeffizient hätte in beiden Richtungen 1,0 geliefert
  assert.ok(kb.distance(A, B).d > 0);
});

test('Karte: symmetrische Fassung ist der Mittelwert beider Richtungen', () => {
  const A = { genres: ['Drama'] }, B = { genres: ['Drama', 'Krimi', 'Thriller'] };
  const kb = K.createKubun([A, B], listSchema());
  const sym = kb.distanceSym(A, B).d;
  assert.equal(round(sym, 9), round((kb.distance(A, B).d + kb.distance(B, A).d) / 2, 9));
  assert.equal(round(sym, 9), round(kb.distanceSym(B, A).d, 9));
  // auch mit dem Filmschema
  const kf = K.createKubun(FILMS, loadSchema());
  for (const [i, j] of [[0, 1], [3, 200], [100, 335]]) {
    const a = FILMS[i], b = FILMS[j];
    assert.equal(round(kf.distanceSym(a, b).d, 9), round((kf.distance(a, b).d + kf.distance(b, a).d) / 2, 9));
  }
});

test('Seltenheit: gemeinsamer seltener Wert wiegt mehr als gemeinsamer häufiger', () => {
  const kb = K.createKubun(FILMS, loadSchema());
  const g = kb.facets.find(f => f.key === 'genres'), r = kb.facets.find(f => f.key === 'directors');
  assert.equal(round(g.weightOf('Drama'), 1), round(Math.log(FILMS.length / g.count.get('Drama')), 1));
  assert.ok(g.count.get('Drama') > 150);
  const nolan = r.weightOf('Christopher Nolan');
  assert.ok(nolan > 3 * g.weightOf('Drama'));
});

test('Zehn-Jahres-Fall: τ = 10 ergibt 0,63', () => {
  const s = { core: 2, properties: [{ key: 'year', type: 'int', tau: 10 }] };
  const a = { year: 1990 }, b = { year: 2000 };
  const kb = K.createKubun([a, b], s);
  assert.equal(round(kb.distance(a, b).d), 0.63);
  assert.equal(round(kb.distance(a, { year: 1995 }).d), 0.39);
  assert.equal(round(kb.distance(a, { year: 2010 }).d), 0.86);
});

test('Fehlender Wert verändert die Distanz nicht (Gower lässt die Facette aus)', () => {
  const full = loadSchema();
  const withoutRuntime = Object.assign({}, full, { properties: full.properties.filter(p => p.key !== 'runtime') });
  const k1 = K.createKubun(FILMS, full), k2 = K.createKubun(FILMS, withoutRuntime);
  const a = FILMS[0], b = Object.assign({}, FILMS[42]); delete b.runtime;
  // Gower-Mittel über die übrigen Facetten, gleich wie ohne die Facette
  assert.equal(round(k1.distance(a, b).d, 12), round(k2.distance(a, b).d, 12));
  assert.equal(k1.distance(a, b).parts.runtime, null);
  assert.ok(k1.distance(a, b).coverage < 1 && k1.distance(a, b).coverage > 0.9);
  // kein Zug zur Mitte: ein lückenhafter Eintrag ist nicht automatisch nah an allem
  const sparse = { id: 'x', year: 1972 };
  const ks = K.createKubun(FILMS, full);
  const ds = ks.distance(a, sparse);
  assert.equal(ds.d, 0.0); // gleiche Jahreszahl, sonst nichts bekannt
  assert.equal(ds.sparse, true, 'wird als wenig Daten gekennzeichnet');
});

test('Null ist ein gültiger Zahlenwert', () => {
  const s = { core: 2, properties: [{ key: 'n', type: 'int', tau: 1 }] };
  const kb = K.createKubun([], s);
  assert.equal(kb.distance({ n: 0 }, { n: 0 }).d, 0);
  assert.equal(kb.distance({ n: 0 }, { n: 0 }).coverage, 1);
  assert.equal(round(kb.distance({ n: 0 }, { n: 1 }).d), 0.63);
});

// ---------- Schritt 3: abgestufte Magnete ----------
test('Magnet "Jahr ≈ 1995", τ = 10: Zuschlag 0,32 für 2005 und 0,05 für 1996', () => {
  const s = { core: 2, magnet: { lambda: 0.5 }, properties: [{ key: 'year', type: 'int', tau: 10 }] };
  const kb = K.createKubun([], s);
  const m = [{ key: 'year', op: '≈', value: 1995, kind: 'weight' }];
  assert.equal(round(kb.satisfaction(m[0], { year: 2005 })), 0.37);
  assert.equal(round(kb.magnetTerm({ year: 2005 }, m)), 0.32);
  assert.equal(round(kb.magnetTerm({ year: 1996 }, m)), 0.05);
  assert.equal(kb.magnetTerm({ year: 1995 }, m), 0);
});

test('Magnet-Stärken 1 bis 3 multiplizieren den Beitrag der Bedingung', () => {
  const s = { core: 2, magnet: { lambda: 0.5 }, properties: [{ key: 'year', type: 'int', tau: 10 }] };
  const kb = K.createKubun([], s);
  const c = { key: 'year', op: '≈', value: 1995, kind: 'weight' };
  const base = kb.magnetTerm({ year: 2005 }, [c]);
  assert.equal(round(kb.magnetTerm({ year: 2005 }, [{ ...c, strength: 2 }]), 9), round(2 * base, 9));
  assert.equal(round(kb.magnetTerm({ year: 2005 }, [{ ...c, strength: 3 }]), 9), round(3 * base, 9));
  assert.equal(round(kb.magnetTerm({ year: 2005 }, [{ ...c, strength: 7 }]), 9), round(3 * base, 9), 'höchstens 3');
});

test('Magnet zieht graduell: Rangfolge nach d(z → b) + Zuschlag, Filter bleiben hart', () => {
  const kb = K.createKubun(FILMS, loadSchema());
  const center = FILMS.find(f => f.title === 'Der Pate');
  const mag = { key: 'year', op: '≈', value: 2010, kind: 'weight' };
  const plain = kb.neighbours(center, [], { k: 336 });
  const pulled = kb.neighbours(center, [mag], { k: 336 });
  const meanYear = l => l.slice(0, 20).reduce((s, r) => s + r.item.year, 0) / 20;
  assert.ok(meanYear(pulled) > meanYear(plain) + 5, 'Nachbarn rücken Richtung 2010');
  for (const r of pulled) assert.equal(round(r.score, 9), round(r.dist.d + kb.magnetTerm(r.item, [mag]), 9));
  // Liste "enthält": exakte Treffer 1, sonst 0; Filter blendet aus
  const flt = { key: 'genres', op: '≠', value: 'Drama', kind: 'filter' };
  const res = kb.neighbours(center, [flt], { k: 336 });
  assert.ok(res.every(r => !r.item.genres.includes('Drama')) && res.excluded > 100);
});

test('Hilfsfunktionen: τ-Vorschlag und Tversky ohne Seltenheit', () => {
  assert.equal(K.suggestTau([1, 2, 4, 8, 16]), 2);
  assert.equal(round(K.tversky(['a'], ['a', 'b', 'c'], 0.8, 0.2, () => 1)), 0.71);
});
