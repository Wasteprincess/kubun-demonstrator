// Tests für Schritt 6 (Konzept v1, Abschnitt 13): erstes Meta-Kubun Genre mit weichen Treffern. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadSchema, loadMeta } from '../tools/build.mjs';

const require = createRequire(import.meta.url);
const K = require('../core/kubun-core.js');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const FILMS = JSON.parse(html.match(/const FILMS = (\[.*?\]);\n/s)[1]);
const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
const META = loadMeta();
const SIM = K.metaSim([META.genre]);
const withSim = key => (key === 'genres' ? SIM : null);
const listSchema = { core: 2, properties: [{ key: 'genres', type: 'links', alpha: 0.8, beta: 0.2, idf: false }] };

test('Genre-Tabelle: vollständig, symmetrisch, Werte in (0, 1], als vorläufig markiert', () => {
  const g = META.genre;
  assert.equal(g.curation.status, 'vorläufig');
  const used = new Set(FILMS.flatMap(f => f.genres));
  assert.deepEqual([...used].sort(), [...g.objects].sort(), 'Objekte = alle Genres im Filmdatensatz');
  for (const [a, b, s] of g.pairs) {
    assert.ok(used.has(a) && used.has(b), `${a}/${b} kommt in den Filmen vor`);
    assert.ok(s > 0 && s <= 1);
    assert.equal(SIM(a, b), s); assert.equal(SIM(b, a), s);
  }
  assert.equal(SIM('Krimi', 'Komödie'), 0, 'nicht gelistet heißt 0');
  assert.equal(SIM('Krimi', 'Krimi'), 0, 'Diagonale steht nicht in der Tabelle, exakte Treffer zählt der Kern selbst');
});

test('Weicher Treffer: Zentrum {Krimi}, Kandidat {Thriller} ergibt 0,60 statt 0', () => {
  const A = { genres: ['Krimi'] }, B = { genres: ['Thriller'] }, C = { genres: ['Komödie'] };
  const hard = K.createKubun([A, B, C], listSchema);
  const soft = K.createKubun([A, B, C], listSchema, { sim: withSim });
  assert.equal(round(1 - hard.distance(A, B).d), 0);
  // f(A∩B) = 0,6; f(A∖B) = 0,4; f(B∖A) = 0,4 → 0,6 / (0,6 + 0,8·0,4 + 0,2·0,4) = 0,60
  assert.equal(round(1 - soft.distance(A, B).d), 0.6);
  assert.equal(round(1 - soft.distance(A, C).d), 0, 'Unverwandtes bleibt 0');
  assert.equal(soft.distance(A, A).d, 0, 'exakter Treffer bleibt 1');
});

test('Teilmengen-Fall bleibt 0,71 und 0,38, wenn nur exakte Genres im Spiel sind', () => {
  const A = { genres: ['Drama'] }, B = { genres: ['Drama', 'Romanze', 'Western'] };
  const kb = K.createKubun([A, B], listSchema, { sim: withSim });
  assert.equal(round(1 - kb.distance(A, B).d), 0.71);
  assert.equal(round(1 - kb.distance(B, A).d), 0.38);
});

test('Gerichtet: verwandte Werte zählen in beide Richtungen nur teilweise', () => {
  const A = { genres: ['Krimi'] }, B = { genres: ['Thriller', 'Mystery'] };
  const kb = K.createKubun([A, B], listSchema, { sim: withSim });
  // A → B: 0,6 / (0,6 + 0,8·0,4 + 0,2·(0,4 + 0,5)) = 0,55; B → A: 1,1 / (1,1 + 0,8·0,9 + 0,2·0,4) = 0,58
  assert.equal(round(1 - kb.distance(A, B).d), 0.55);
  assert.equal(round(1 - kb.distance(B, A).d), 0.58);
});

test('Seltenheit: ein weicher Treffer wiegt nie mehr als ein exakter Treffer beim häufigeren Wert', () => {
  // Western (selten) ≈ Abenteuer (häufig) 0,4: gemeinsamer Anteil mit dem Gewicht von Abenteuer
  const items = [{ genres: ['Western'] }, { genres: ['Abenteuer'] }, { genres: ['Abenteuer'] }, { genres: ['Abenteuer'] }, { genres: ['Drama'] }];
  const kb = K.createKubun(items, { core: 2, properties: [{ key: 'genres', type: 'links', alpha: 0.8, beta: 0.2, idf: true }] }, { sim: withSim });
  const g = kb.facets[0], wW = g.weightOf('Western'), wA = g.weightOf('Abenteuer');
  assert.ok(wW > wA);
  const expected = (0.4 * wA) / (0.4 * wA + 0.8 * 0.6 * wW + 0.2 * 0.6 * wA);
  assert.equal(round(1 - kb.distance(items[0], items[1]).d, 6), round(expected, 6));
});

test('Abschalten: soft false rechnet exakt wie ohne Tabelle', () => {
  const schema = loadSchema();
  const a = K.createKubun(FILMS, schema);
  const b = K.createKubun(FILMS, schema, { soft: false, sim: withSim });
  for (let i = 0; i < FILMS.length; i += 13) for (let j = 1; j < FILMS.length; j += 17)
    assert.equal(a.distance(FILMS[i], FILMS[j]).d, b.distance(FILMS[i], FILMS[j]).d);
});

test('Weiche Treffer machen nur näher, nie ferner, und wirken nur auf die Genres', () => {
  const schema = loadSchema();
  const a = K.createKubun(FILMS, schema), b = K.createKubun(FILMS, schema, { sim: withSim });
  let closer = 0;
  for (let i = 0; i < FILMS.length; i += 3) for (let j = 0; j < FILMS.length; j += 5) {
    if (i === j) continue;
    const x = a.distance(FILMS[i], FILMS[j]), y = b.distance(FILMS[i], FILMS[j]);
    for (const k of Object.keys(x.parts)) if (k !== 'genres') assert.equal(x.parts[k], y.parts[k]);
    assert.ok(y.d <= x.d + 1e-12);
    if (y.d < x.d - 1e-12) closer++;
  }
  assert.ok(closer > 0);
});

test('Transparenz: Begründung und Skelett nennen die verwandten Genres', () => {
  const kb = K.createKubun(FILMS, loadSchema(), { sim: withSim });
  const fargo = FILMS.find(f => f.title === 'Fargo'), sieben = FILMS.find(f => f.title === 'Sieben');
  const pairs = kb.explain({ ...fargo, genres: ['Krimi'] }, { ...sieben, genres: ['Thriller'] }).soft;
  assert.deepEqual(pairs.map(p => [p.value, p.match, p.s]), [['Krimi', 'Thriller', 0.6]]);
  assert.ok(Array.isArray(kb.skeleton(fargo, sieben).soft));
  assert.ok(kb.skeleton(fargo, sieben).rows.find(r => r.key === 'genres').soft);
  const off = K.createKubun(FILMS, loadSchema());
  assert.deepEqual(off.explain(fargo, sieben).soft, [], 'ohne Tabelle keine weichen Treffer');
});

test('Magnet „Genre enthält Krimi“ zieht Thriller zu 60 %', () => {
  const kb = K.createKubun(FILMS, loadSchema(), { sim: withSim });
  const thriller = FILMS.find(f => f.genres.includes('Thriller') && !f.genres.includes('Krimi') && !f.genres.includes('Mystery'));
  assert.equal(kb.satisfaction({ key: 'genres', op: '=', value: 'Krimi', kind: 'weight' }, thriller), 0.6);
});

test('index.html: Meta-Tabelle eingebettet, Schalter, Begründung, Protokoll', () => {
  assert.ok(html.includes('const KUBUN_META = /* @meta begin'));
  assert.ok(html.includes('data-soft='), 'Schalter in den Einstellungen');
  assert.ok(html.includes('Verwandt gezählt'), 'Begründung nennt verwandte Werte');
  assert.ok(html.includes('soft:SOFT}'), 'session_start protokolliert, ob weiche Treffer an sind');
});
