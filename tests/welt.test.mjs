// Tests für Konzept v1, Abschnitt 14.5, Schritte 7 bis 10 (Vorschau v3):
//  7 Physik mit Kollision bis zum Gleichgewicht, gleich große Knoten; Messung von Überlappung und Ordnungserhalt
//  8 Gewichte formen die Geometrie, die Facettengruppe steigt mit; Zentrum bleibt stehen; Kontinuität
//  9 Mutant und Ghost: geänderte Ausprägungen als Gewicht
// 10 Abstecher als Wegweiser ohne MMR; Seltenheitsgewicht als Schalter (14.5, „Offen“)
// Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadSchema, loadMeta, render } from '../tools/build.mjs';

const require = createRequire(import.meta.url);
const K = require('../core/kubun-core.js');
const W = require('../core/kubun-world.js');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const v3 = readFileSync(new URL('../v3/index.html', import.meta.url), 'utf8');
const FILMS = JSON.parse(html.match(/const FILMS = (\[.*?\]);\n/s)[1]);
const sim = K.metaSim([loadMeta().genre]);
const kb = K.createKubun(FILMS, loadSchema(), { sim: k => (k === 'genres' ? sim : null) });
const byTitle = t => FILMS.findIndex(f => f.title === t);
const ALL = FILMS.map((_, i) => i);
const world = W.createWorld(kb, FILMS);
const BOX = world.params.box;
const geo = (st, a, b) => Math.hypot(st.pos[2 * a] - st.pos[2 * b], st.pos[2 * a + 1] - st.pos[2 * b + 1]);
const posMap = st => new Map(st.idx.map((i, a) => [FILMS[i].id, [st.pos[2 * a], st.pos[2 * a + 1]]]));

const base = W.build(world, { idx: ALL, conds: [], center: byTitle('Arrival') });

// ---------- Schritt 7 ----------
test('Gleichgewicht: keine Überlappung gleich großer Knoten (Kreise, organisch)', () => {
  assert.equal(world.params.shape, 'circle');
  assert.ok(base.settled);
  assert.equal(W.countOverlaps(base.pos, base.m, world.params), 0);
  // auch mit Mindestabstand
  assert.equal(W.countOverlaps(base.pos, base.m, { shape: 'circle', radius: world.params.radius + world.params.gap / 2 - 0.5 }), 0);
});

test('Ordnungserhalt gemessen: ganze Welt und um das Zentrum', () => {
  const s = W.orderStats(base.D, base.m, base.pos);
  // Messung 05.12.2026: MDS allein 0,15, Live-Fassung 0,05, v3 ≈ 0,5 (Trefferquote der 4 ähnlichsten unter den 4 nächsten)
  assert.ok(s.recall4 > 0.4, 'recall4 ' + s.recall4);
  assert.ok(s.rho > 0.35, 'Spearman ' + s.rho);
  // Um das jeweilige Zentrum: Federn zu den ähnlichsten Einträgen (Messung: ≈ 0,8)
  let hit = 0, n = 0, pos = null;
  const L = base.layout;
  for (let c = 0; c < L.m; c += 17) {
    const st = W.physics(world, L, L.idx[c], pos); pos = st.pos;
    assert.equal(W.countOverlaps(st.pos, L.m, world.params), 0, 'Überlappung bei Zentrum ' + FILMS[L.idx[c]].title);
    const others = [...Array(L.m).keys()].filter(x => x !== c);
    const top = new Set(others.slice().sort((a, b) => L.D[c * L.m + a] - L.D[c * L.m + b]).slice(0, 4));
    const near = others.slice().sort((a, b) => geo(st, a, c) - geo(st, b, c)).slice(0, 4);
    hit += near.filter(x => top.has(x)).length / 4; n++;
  }
  assert.ok(hit / n >= 0.7, 'Zentrum 4 unter 4: ' + (hit / n).toFixed(2));
});

test('Zentrum steht fest, auch wenn die Physik läuft', () => {
  const L = base.layout, c = L.idx.indexOf(byTitle('Arrival'));
  const st = W.physics(world, L, byTitle('Arrival'), base.pos);
  assert.deepEqual([st.pos[2 * c], st.pos[2 * c + 1]], [base.pos[2 * c], base.pos[2 * c + 1]]);
});

// ---------- Schritt 8 ----------
test('Gewicht hebt Facette und Facettengruppe', () => {
  const sh0 = world.shape([]), sh = world.shape([{ key: 'genres', op: '≈', value: 'Fantasy', kind: 'weight', strength: 1 }]);
  const q = k => world.facets.findIndex(f => f.key === k);
  assert.equal(sh.groupFactor.inhalt, 1 + world.params.group_boost);
  // Themen gehören zur selben Gruppe wie Genres: steigen mit, Regie (andere Gruppe) nicht
  assert.ok(sh.w[q('tags')] > sh0.w[q('tags')]);
  assert.equal(sh.w[q('directors')], sh0.w[q('directors')]);
  assert.ok(sh.w[q('genres')] / sh.w[q('tags')] > sh0.w[q('genres')] / sh0.w[q('tags')]); // die Facette selbst stärker
  assert.ok(sh.share.inhalt > sh0.share.inhalt);
  assert.ok(sh.weightShare > 0); // das Gewicht ist selbst eine sichtbare Facette
});

test('Gewichte formen die Geometrie: Fantasy rückt zusammen und ans Zentrum, Zentrum bleibt stehen', () => {
  const ci = byTitle('Arrival'), cpos = base.idx.indexOf(ci);
  const conds = [{ key: 'genres', op: '≈', value: 'Fantasy', kind: 'weight', strength: 2 }];
  const st = W.build(world, { idx: ALL, conds, center: ci, prev: posMap(base) });
  assert.equal(W.countOverlaps(st.pos, st.m, world.params), 0);
  assert.ok(Math.hypot(st.pos[2 * cpos] - base.pos[2 * cpos], st.pos[2 * cpos + 1] - base.pos[2 * cpos + 1]) < 1e-9, 'Zentrum bewegt');
  const fan = ALL.filter(i => FILMS[i].genres.includes('Fantasy'));
  // sichtbar ist die Nachbarschaft: Fantasy unter den 8 nächsten auf der Karte (Messung: ★★ von 0 auf 7)
  const near8 = s => ALL.filter(i => i !== cpos).sort((a, b) => geo(s, a, cpos) - geo(s, b, cpos)).slice(0, 8).filter(i => FILMS[i].genres.includes('Fantasy')).length;
  assert.ok(near8(st) >= near8(base) + 4, `Fantasy unter den 8 nächsten: vorher ${near8(base)}, nachher ${near8(st)}`);
  // Distanzen selbst: Fantasy-Filme untereinander näher als vorher
  const md = (s) => { let t = 0, c = 0; for (const a of fan) for (const b of fan) if (a < b) { t += s.D[a * s.m + b]; c++; } return t / c; };
  assert.ok(md(st) < md(base));
});

test('Kontinuität: die Welt gleitet aus dem alten Zustand, Regionen bleiben in der Nähe', () => {
  const ci = byTitle('Der Pate'), b0 = W.build(world, { idx: ALL, conds: [], center: ci });
  const conds = [{ key: 'year', op: '≈', value: 1995, kind: 'weight', strength: 2 }];
  const warm = W.build(world, { idx: ALL, conds, center: ci, prev: posMap(b0) });
  const cold = W.build(world, { idx: ALL, conds, center: ci });
  // Regionen: Schwerpunkte der Erstgenres
  const reg = {}; FILMS.forEach((f, i) => { const g = f.format === 'Animation' ? 'Animation' : f.genres[0]; (reg[g] = reg[g] || []).push(i); });
  const shift = (a, b, align) => { let s = 0, n = 0; for (const L of Object.values(reg)) { if (L.length < 8) continue;
    const c = p => [L.reduce((x, i) => x + p.pos[2 * i], 0) / L.length, L.reduce((x, i) => x + p.pos[2 * i + 1], 0) / L.length];
    const A = c(a), B = c(b); s += Math.hypot(A[0] - B[0] - align[0], A[1] - B[1] - align[1]); n++; } return s / n; };
  const k = b0.idx.indexOf(ci);
  const dWarm = shift(warm, b0, [0, 0]);
  const dCold = shift(cold, b0, [cold.pos[2 * k] - b0.pos[2 * k], cold.pos[2 * k + 1] - b0.pos[2 * k + 1]]);
  assert.ok(dWarm < dCold, `Regionen wandern warm ${(dWarm / BOX[0]).toFixed(1)} vs. kalt ${(dCold / BOX[0]).toFixed(1)} Knotenbreiten`);
});

test('Dieselbe Konfiguration ergibt dieselbe Lage (Spur zurück, Ausgangswelt)', () => {
  const ci = byTitle('Arrival');
  const L1 = W.layout(world, { idx: ALL, conds: [], center: ci });
  const L2 = W.layout(world, { idx: ALL, conds: [], center: ci, reuse: L1.base });
  assert.deepEqual(Array.from(L2.anchor), Array.from(L1.anchor));
});

// ---------- Schritt 9 ----------
test('Mutant „Matrix, aber Fantasy“: geänderte Ausprägungen als Gewicht holen Fantasy heran', () => {
  const matrix = FILMS[byTitle('Matrix')];
  const mut = { ...JSON.parse(JSON.stringify(matrix)), id: 999001, kind: 'mutant', base: matrix.id, title: 'Matrix, aber Fantasy', genres: ['Fantasy', 'Action'] };
  const items = [...FILMS, mut], wm = W.createWorld(kb, items), idx = items.map((_, i) => i), c = items.length - 1;
  const fantasyTop = conds => { const { D } = wm.distances(idx, conds, c), m = idx.length;
    return idx.filter(i => i !== c).sort((a, b) => D[c * m + a] - D[c * m + b]).slice(0, 8).filter(i => items[i].genres.includes('Fantasy')).length; };
  // so baut die Vorschau die Gewichte: hinzugefügt ≈, entfernt ≠, je ein Stern
  const auto = [{ key: 'genres', op: '≈', value: 'Fantasy', kind: 'weight', strength: 1, auto: 'mutant' },
    { key: 'genres', op: '≠', value: 'Science-Fiction', kind: 'weight', strength: 1, auto: 'mutant' }];
  const without = fantasyTop([]), withW = fantasyTop(auto);
  assert.ok(withW >= without + 3, `Fantasy unter den 8 nächsten: ohne ${without}, mit Gewicht ${withW}`);
  assert.ok(v3.includes('function autoConds('), 'Vorschau setzt die Gewichte automatisch');
});

// ---------- Schritt 10 ----------
test('Wegweiser: Abstecher ohne MMR, weit draußen, mit Brücke', () => {
  const c = FILMS[byTitle('Reservoir Dogs')];
  const signs = kb.signposts(c, [], { n: 3, far: 32 });
  assert.ok(signs.length >= 1 && signs.length <= 3);
  const all = kb.neighbours(c, [], { k: Infinity });
  for (const s of signs) {
    assert.ok(all.findIndex(r => r.item === s.item) >= 32, 'liegt weit draußen');
    assert.ok(s.bridge.length > 0);
  }
  assert.equal(kb.signposts(c, [], { n: 0 }).length, 0);
  assert.ok(!/curate\(/.test(v3.slice(v3.indexOf('/* @kubun-world end */'))), 'Vorschau nutzt keine MMR-Auswahl mehr');
});

test('Seltenheit für Land, Sprache, Format: Schalter, Standard aus', () => {
  const kr = K.createKubun(FILMS, loadSchema(), { sim: k => (k === 'genres' ? sim : null), rarity: true });
  const lang = kr.facets.find(f => f.key === 'language'), lang0 = kb.facets.find(f => f.key === 'language');
  const p = FILMS.filter(f => f.language === 'Englisch').length / FILMS.length;
  assert.ok(Math.abs(kr.facetDelta(lang, 'Englisch', 'Englisch') - p * p) < 1e-9); // Übereinstimmung zählt 1 − p²
  assert.equal(kb.facetDelta(lang0, 'Englisch', 'Englisch'), 0);                    // ohne Schalter unverändert
  assert.ok(kr.facetDelta(lang, 'Japanisch', 'Japanisch') < 0.01);                  // seltene Sprache fast voll
});

test('Vorschau v3 ist gebaut und enthält Kern und Welt-Modul', () => {
  assert.equal(render(v3), v3, 'npm run build ausführen');
  assert.ok(v3.includes('@kubun-world begin'));
  assert.ok(!html.includes('@kubun-world begin'), 'die Live-Fassung bleibt ohne Welt-Modul');
  assert.ok(v3.includes('function computeHalos('), 'Höfe um das Zentrum');
  assert.ok(v3.includes('data-float'), 'Schweben ist abschaltbar');
});

test('Himmelsrichtungen verschieben Regionen, ohne sie auf eine Linie zu ziehen', () => {
  const ci = byTitle('Arrival');
  const pole = i => [FILMS[i].genres.includes('Science-Fiction') ? 1 : 0, null];
  const st = W.build(world, { idx: ALL, conds: [], center: ci, poles: pole });
  assert.equal(st.legalized, 0, 'kein Stau, den die Legalisierung auflösen müsste');
  const sf = ALL.filter(i => FILMS[i].genres.includes('Science-Fiction')), rest = ALL.filter(i => !FILMS[i].genres.includes('Science-Fiction'));
  const mx = L => L.reduce((x, i) => x + st.pos[2 * i], 0) / L.length;
  assert.ok(mx(sf) > mx(rest), 'Science-Fiction liegt weiter östlich');
  const xs = sf.map(i => st.pos[2 * i]); assert.ok(Math.max(...xs) - Math.min(...xs) > 4 * 2 * world.params.radius, 'die Region bleibt breit');
});
