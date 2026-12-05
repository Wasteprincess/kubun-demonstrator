// Tests für Konzept v1, Abschnitt 13, Schritte 4 und 5:
//  4 Begründung je Eintrag (drei größte Anteile) und Skelett-Ansicht
//  5 MMR gegen Klone und Abstecher am Kartenrand mit Regler „Abenteuerlust“
// Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadSchema } from '../tools/build.mjs';

const require = createRequire(import.meta.url);
const K = require('../core/kubun-core.js');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const FILMS = JSON.parse(html.match(/const FILMS = (\[.*?\]);\n/s)[1]);
const byTitle = t => FILMS.find(f => f.title === t);
const round = (x, n = 2) => Math.round(x * 10 ** n) / 10 ** n;
const kb = K.createKubun(FILMS, loadSchema());

// ---------- Schritt 4: Begründung ----------
test('Begründung: drei größte Anteile, absteigend, exakt aus dem Modell', () => {
  const a = byTitle('Inception'), b = byTitle('Tenet');
  const e = kb.explain(a, b), x = kb.distance(a, b);
  assert.equal(e.top.length, 3);
  for (let i = 1; i < e.top.length; i++) assert.ok(e.top[i - 1].share >= e.top[i].share);
  // Anteile sind die Beiträge w_f · (1 − δ_f) / Σ w · (1 − δ) aus der Distanz selbst, keine Schätzung
  for (const t of e.top) assert.equal(t.share, x.contrib[t.key]);
  const all = Object.values(x.contrib).reduce((s, v) => s + v, 0);
  assert.equal(round(all, 9), 1);
  // keine Facette außerhalb der Top 3 hat einen größeren Anteil
  const rest = Object.entries(x.contrib).filter(([k]) => !e.top.some(t => t.key === k)).map(([, v]) => v);
  assert.ok(rest.every(v => v <= e.top[2].share + 1e-12));
  // gleiche Regie steht bei zwei Nolan-Filmen in den Gründen
  assert.ok(e.top.some(t => t.key === 'directors'), 'Regie unter den Gründen');
});

test('Begründung: Rechenbeispiel von Hand (zwei Facetten)', () => {
  const s = { core: 2, groups: { a: { weight: 0.75 }, b: { weight: 0.25 } }, properties: [
    { key: 'year', type: 'int', tau: 10, group: 'a', label: 'Jahr' },
    { key: 'g', type: 'links', group: 'b', label: 'Genres', idf: false }] };
  const A = { year: 2000, g: ['x'] }, B = { year: 2010, g: ['x'] };
  const k = K.createKubun([A, B], s);
  // Jahr: δ = 1 − e^−1 = 0,632, Nähe 0,75 · 0,368 = 0,276; Genres: δ = 0, Nähe 0,25 → Anteile 52,5 % und 47,5 %
  const e = k.explain(A, B);
  assert.deepEqual(e.top.map(t => t.key), ['year', 'g']);
  assert.equal(round(e.top[0].share, 3), 0.525);
  assert.equal(round(e.top[1].share, 3), 0.475);
});

test('Skelett: alle Facetten mit Gruppe, Gewicht, τ bzw. α/β, δ und Anteil', () => {
  const a = byTitle('Arrival'), b = byTitle('Dune');
  const sk = kb.skeleton(a, b);
  assert.equal(sk.rows.length, kb.facets.length);
  assert.equal(round(sk.rows.reduce((s, r) => s + r.w, 0), 9), 1);
  const year = sk.rows.find(r => r.key === 'year');
  assert.equal(year.tau, 10); assert.equal(year.groupLabel, 'Zeit');
  const gen = sk.rows.find(r => r.key === 'genres');
  assert.equal(gen.alpha, 0.8); assert.equal(gen.beta, 0.2); assert.equal(gen.idf, true);
  for (const r of sk.rows) if (r.delta != null) assert.equal(round(r.sim + r.delta, 12), 1);
  assert.equal(round(sk.d, 12), round(kb.distance(a, b).d, 12));
  assert.equal(sk.curation.status, 'vorläufig');
});

// ---------- Schritt 5: MMR und Abstecher ----------
test('Regler „Abenteuerlust“: Start ⅓ ergibt 10 % Abstecher und λr = 0,8 (vorläufig)', () => {
  const s = loadSchema();
  assert.equal(s.serendipity.detour_share, 0.1);
  assert.equal(s.serendipity.status, 'vorläufig');
  const a0 = kb.adventure();
  assert.equal(round(a0.t, 6), round(1 / 3, 6));
  assert.equal(round(a0.detourShare, 6), 0.1);
  assert.equal(round(a0.lambdaR, 6), 0.8);
  assert.deepEqual(kb.adventure(0), { t: 0, detourShare: 0, lambdaR: 1 });
  const a1 = kb.adventure(1); assert.equal(round(a1.detourShare, 6), 0.3); assert.equal(round(a1.lambdaR, 6), 0.4);
  assert.equal(kb.adventure(5).t, 1, 'Regler bleibt in [0, 1]');
});

test('MMR gegen Klone: um Inception weniger Nolan-Filme unter den ersten 8, Relevanz bleibt vorn', () => {
  const c = byTitle('Inception');
  const isNolan = r => r.item.directors.includes('Christopher Nolan');
  const plain = kb.neighbours(c, [], { k: 8 });
  const cur = kb.curate(c, [], { k: 24, adventure: 0 });     // λr = 1: reine Relevanz
  assert.deepEqual(cur.picks.slice(0, 8).map(r => r.item.id), plain.map(r => r.item.id), 'λr = 1 ist die normale Rangliste');
  const mmr = kb.curate(c, [], { k: 24 }).picks.slice(0, 8);  // λr = 0,8
  const nPlain = plain.filter(isNolan).length, nMmr = mmr.filter(isNolan).length;
  assert.ok(nPlain >= 6, `ohne MMR ${nPlain} Nolan-Filme`);
  assert.ok(nMmr <= nPlain - 2, `mit MMR ${nMmr} statt ${nPlain}`);
  assert.equal(mmr[0].item.id, plain[0].item.id, 'der ähnlichste bleibt vorn');
  // jeder MMR-Treffer stammt aus der Kandidatenmenge und ist eindeutig
  assert.equal(new Set(mmr.map(r => r.item.id)).size, 8);
});

test('MMR respektiert Filter und Magnete', () => {
  const c = byTitle('Der Pate');
  const filt = { key: 'year', op: '>', value: 1990, kind: 'filter' };
  const cur = kb.curate(c, [filt], { k: 20 });
  for (const r of [...cur.picks, ...cur.detours]) assert.ok(r.item.year > 1990);
  const mag = { key: 'year', op: '≈', value: 2015, kind: 'weight', strength: 3 };
  const pulled = kb.curate(c, [mag], { k: 20, adventure: 0 }).picks;
  const plain = kb.curate(c, [], { k: 20, adventure: 0 }).picks;
  const mean = l => l.reduce((s, r) => s + r.item.year, 0) / l.length;
  assert.ok(mean(pulled) > mean(plain) + 5);
});

test('Abstecher: 10 % der Plätze, weit weg und mit benannter Brücke', () => {
  const k = 20;
  let withTwo = 0;
  for (const c of FILMS) {
    const cur = kb.curate(c, [], { k });
    assert.ok(cur.detours.length <= Math.round(0.1 * k));
    assert.ok(cur.picks.length + cur.detours.length <= k);
    if (cur.detours.length === 2) withTwo++;
    const ranked = kb.neighbours(c, [], { k: Infinity }).map(r => r.item);
    const picked = new Set(cur.picks.map(r => r.item));
    for (const d of cur.detours) {
      assert.ok(!picked.has(d.item), 'kein Abstecher ist zugleich regulär ausgewählt');
      assert.ok(ranked.indexOf(d.item) >= 4 * k, 'liegt außerhalb der Kandidatenmenge (weit weg)');
      const b = d.bridge[0];
      if (Array.isArray(c[b.key])) {
        assert.ok(c[b.key].includes(b.value) && d.item[b.key].includes(b.value), 'teilt den Wert wirklich');
        assert.ok(kb.facets.find(f => f.key === b.key).count.get(b.value) <= Math.max(2, 0.05 * FILMS.length), 'seltener Wert');
      } else assert.ok(d.dist.parts[b.key] <= 0.1, 'Einzelwert sehr nah');
    }
  }
  assert.ok(withTwo / FILMS.length > 0.85, `nur ${withTwo} Zentren mit vollen Abstecher-Plätzen`);
});

test('Abstecher: Beispiel Reservoir Dogs → Das Piano über Harvey Keitel; Regler 0 schaltet ab, 1 öffnet', () => {
  const c = byTitle('Reservoir Dogs');
  const open = kb.curate(c, [], { k: 24, adventure: 1 });
  const piano = open.detours.find(d => d.item.title === 'Das Piano');
  assert.ok(piano, 'Das Piano ist Abstecher');
  assert.deepEqual([piano.bridge[0].key, piano.bridge[0].value], ['cast', 'Harvey Keitel']);
  assert.equal(kb.curate(c, [], { k: 24, adventure: 0 }).detours.length, 0);
  assert.equal(open.detours.length, Math.round(0.3 * 24));
  // Vielfalt: die ersten Abstecher nutzen verschiedene Brücken
  const firstBridges = open.detours.slice(0, 3).map(d => d.bridge[0].key + '=' + d.bridge[0].value);
  assert.equal(new Set(firstBridges).size, firstBridges.length);
});

test('index.html nutzt Begründung, Skelett, MMR und Regler', () => {
  for (const s of ['kb.explain(', 'kb.skeleton(', 'kb.curate(', 'id="advRange"', 'Abstecher'])
    assert.ok(html.includes(s), s);
});
