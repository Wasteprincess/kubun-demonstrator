/* kubun-core v2 – Ähnlichkeit und Magnete für Kubun
 * Konzept: "Kubun Ähnlichkeitsalgorithmus Konzept v1" (Greta Hoffmann, 05.12.2026), Abschnitte 3.1 bis 3.6.
 * Vorgänger: Re-Implementierung nach R. Martin, Masterarbeit KIT 2019, Kap. 3.3.
 *
 *  - Gower-Mittel über die Facetten, die bei beiden Einträgen belegt sind (Gower 1971)
 *  - fehlende Werte fallen aus Zähler und Nenner; Abdeckung c(a, b) zeigt, wie viel Gewicht verglichen wurde
 *  - Zahlen und Daten: 1 − e^(−|a − b| / τ) statt Min-Max
 *  - Listen: gerichteter Tversky-Index (Tversky 1977), Zentrum als Bezugspunkt, Seltenheitsgewicht ln(N / n_x)
 *  - Karte: symmetrische Fassung ½ · (d(a → b) + d(b → a))
 *  - Magnete abgestuft: score = d(z → b) + λ · Σ stärke_c · (1 − sat_c(b)) / |C|
 *
 * Reine Funktionen, kein DOM. Läuft im Browser (window.KubunCore) und in Node (module.exports).
 */
(function (root) {
  'use strict';

  const VERSION = 2;

  // ---------- Ratcliff/Obershelp (nur noch für die Suche, nicht für die Ähnlichkeit) ----------
  function lcs(a, b) {
    let best = 0, ai = 0, bi = 0;
    const prev = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      let diag = 0;
      for (let j = 1; j <= b.length; j++) {
        const tmp = prev[j];
        if (a[i - 1] === b[j - 1]) {
          prev[j] = diag + 1;
          if (prev[j] > best) { best = prev[j]; ai = i - best; bi = j - best; }
        } else prev[j] = 0;
        diag = tmp;
      }
    }
    return { len: best, ai, bi };
  }
  function matches(a, b) {
    if (!a.length || !b.length) return 0;
    const m = lcs(a, b);
    if (m.len === 0) return 0;
    return m.len + matches(a.slice(0, m.ai), b.slice(0, m.bi)) +
      matches(a.slice(m.ai + m.len), b.slice(m.bi + m.len));
  }
  function ratcliff(a, b) {
    a = String(a).toLowerCase(); b = String(b).toLowerCase();
    if (!a.length && !b.length) return 1;
    return (2 * matches(a, b)) / (a.length + b.length);
  }

  // ---------- Bausteine ----------
  const NUMERIC = { int: true, float: true };
  const COMPARABLE = { int: true, float: true, range: true, enum: true, bool: true, links: true, kubunlink: true };

  // τ-Kern: 0 bei gleichen Werten, 1 − 1/e bei einem Abstand von τ
  function kernel(diff, tau) { return 1 - Math.exp(-Math.abs(diff) / tau); }

  // Gerichteter Tversky-Index S(A → B), f summiert Gewichte der Werte
  function tversky(A, B, alpha, beta, f) {
    const setB = new Set(B), setA = new Set(A);
    let inter = 0, onlyA = 0, onlyB = 0, nInter = 0;
    for (const x of setA) { if (setB.has(x)) { inter += f(x); nInter++; } else onlyA += f(x); }
    for (const y of setB) if (!setA.has(y)) onlyB += f(y);
    const den = inter + alpha * onlyA + beta * onlyB;
    if (den <= 0) return nInter > 0 ? 1 : 0; // nur Werte ohne Informationsgehalt
    return inter / den;
  }

  // Startwert für τ, wenn das Schema keinen nennt: Median der Abstände zum nächsten Nachbarn (Konzept 3.2)
  function suggestTau(values) {
    const u = [...new Set(values.filter(v => typeof v === 'number' && isFinite(v)))].sort((a, b) => a - b);
    if (u.length < 2) return 1;
    const nn = u.map((v, i) => Math.min(i > 0 ? v - u[i - 1] : Infinity, i < u.length - 1 ? u[i + 1] - v : Infinity));
    nn.sort((a, b) => a - b);
    return nn[Math.floor(nn.length / 2)] || 1;
  }

  // Schema normalisieren: Objekt im kubun-kosmos-Format (properties, groups) oder alte Liste [{key, type, compare}]
  function normaliseSchema(schema) {
    if (Array.isArray(schema)) {
      return { core: 1, properties: schema.map(p => p.compare === undefined ? p : Object.assign({}, p, { weight: p.compare ? 1 : 0 })), groups: null, defaults: {}, magnet: {} };
    }
    return Object.assign({ groups: null, defaults: {}, magnet: {} }, schema);
  }

  // ---------- Kubun ----------
  function createKubun(items, schemaIn) {
    const schema = normaliseSchema(schemaIn);
    const props = schema.properties;
    const groups = schema.groups;
    const linkDefaults = Object.assign({ alpha: 0.8, beta: 0.2, idf: true }, (schema.defaults || {}).links);
    const LAMBDA = (schema.magnet && schema.magnet.lambda != null) ? schema.magnet.lambda : 0.5;
    const N = Math.max(1, items.length);

    function isMissing(p, v) {
      if (v === null || v === undefined || v === '') return true;
      if (p.empty_values && p.empty_values.some(e => e === v)) return true;
      if (p.type === 'links' || p.type === 'kubunlink') return !Array.isArray(v) || v.length === 0;
      if (NUMERIC[p.type]) return typeof v !== 'number' || !isFinite(v); // 0 ist ein gültiger Wert
      if (p.type === 'range') return !Array.isArray(v) || v.length !== 2 || v.some(x => typeof x !== 'number' || !isFinite(x));
      return false;
    }

    // Gewichte: Gruppe × Anteil. Fehlt "share", teilen sich die übrigen Facetten den Rest der Gruppe gleichmäßig.
    const facets = [];
    for (const p of props) {
      if (!COMPARABLE[p.type] || p.weight === 0 || p.compare === false) continue;
      facets.push(Object.assign({}, p));
    }
    if (groups) {
      for (const g of Object.keys(groups)) {
        const mem = facets.filter(f => f.group === g);
        const fixed = mem.filter(f => f.share != null).reduce((s, f) => s + f.share, 0);
        const free = mem.filter(f => f.share == null);
        for (const f of mem) f.w = groups[g].weight * (f.share != null ? f.share : Math.max(0, 1 - fixed) / free.length);
      }
      for (const f of facets) if (f.w == null) throw new Error('Kubun-Schema: Facette "' + f.key + '" hat keine gültige Gruppe');
    } else for (const f of facets) f.w = f.weight != null ? f.weight : 1;
    const W_ALL = facets.reduce((s, f) => s + f.w, 0) || 1;

    // Parameter je Facette: τ, Tversky, Seltenheit
    for (const f of facets) {
      if (NUMERIC[f.type] || f.type === 'range') {
        if (!(f.tau > 0)) {
          const vals = [];
          for (const it of items) { const v = it[f.key]; if (!isMissing(f, v)) { if (f.type === 'range') vals.push(v[0], v[1]); else vals.push(v); } }
          f.tau = suggestTau(vals); f.tauSuggested = true;
        }
      }
      if (f.type === 'links' || f.type === 'kubunlink') {
        f.alpha = f.alpha != null ? f.alpha : linkDefaults.alpha;
        f.beta = f.beta != null ? f.beta : linkDefaults.beta;
        f.idf = f.idf != null ? f.idf : linkDefaults.idf;
        const cnt = new Map();
        for (const it of items) { const v = it[f.key]; if (!isMissing(f, v)) for (const x of new Set(v)) cnt.set(x, (cnt.get(x) || 0) + 1); }
        f.count = cnt;
        f.weightOf = f.idf ? (x => Math.log(N / Math.max(1, cnt.get(x) || 0))) : (() => 1);
      }
      if (f.type === 'enum' && Array.isArray(f.order)) f.rank = new Map(f.order.map((v, i) => [v, i]));
    }

    // Distanz einer Facette, gerichtet a → b, 0 bis 1
    function facetDelta(f, va, vb) {
      switch (f.type) {
        case 'int': case 'float': return kernel(va - vb, f.tau);
        case 'range': {
          const lo = Math.max(va[0], vb[0]), hi = Math.min(va[1], vb[1]);
          const uni = Math.max(va[1], vb[1]) - Math.min(va[0], vb[0]);
          // überlappend: halbe Jaccard-Distanz der Intervalle; getrennt: ab 0,5 mit dem Randabstand über τ
          if (hi >= lo) return uni > 0 ? 0.5 * (1 - (hi - lo) / uni) : 0;
          return 0.5 + 0.5 * kernel(lo - hi, f.tau);
        }
        case 'enum':
          if (f.rank && f.rank.has(va) && f.rank.has(vb)) return Math.abs(f.rank.get(va) - f.rank.get(vb)) / Math.max(1, f.order.length - 1);
          return va === vb ? 0 : 1;
        case 'bool': return va === vb ? 0 : 1;
        case 'links': case 'kubunlink': return 1 - tversky(va, vb, f.alpha, f.beta, f.weightOf);
      }
      return 1;
    }

    // Gower-Mittel. dir: 'ab' (gerichtet, Zentrum a), 'sym' (Mittel beider Richtungen, für die Karte)
    function gower(a, b, dir) {
      let num = 0, den = 0; const parts = {};
      for (const f of facets) {
        const va = a[f.key], vb = b[f.key];
        if (isMissing(f, va) || isMissing(f, vb)) { parts[f.key] = null; continue; }
        let d = facetDelta(f, va, vb);
        if (dir === 'sym' && (f.type === 'links' || f.type === 'kubunlink')) d = 0.5 * (d + facetDelta(f, vb, va));
        d = Math.min(1, Math.max(0, d));
        parts[f.key] = d; num += f.w * d; den += f.w;
      }
      const dist = den > 0 ? num / den : 1;
      // Anteil jeder Facette an der Nähe: w_f · (1 − δ_f) / Σ w · (1 − δ)
      let close = 0; const contrib = {};
      for (const f of facets) if (parts[f.key] != null) close += f.w * (1 - parts[f.key]);
      for (const f of facets) contrib[f.key] = parts[f.key] == null || close <= 0 ? 0 : f.w * (1 - parts[f.key]) / close;
      return { d: dist, norm: dist, total: dist, parts, contrib, coverage: den / W_ALL, sparse: den / W_ALL < 0.5 };
    }
    const distance = (a, b) => gower(a, b, 'ab');
    const distanceSym = (a, b) => gower(a, b, 'sym');

    // ---------- Bedingungen ----------
    // cond: {key, op, value, kind: 'weight' | 'filter', strength: 1..3}
    const propOf = k => props.find(p => p.key === k);
    const facetOf = k => facets.find(f => f.key === k);
    function tauOf(key) {
      const f = facetOf(key); if (f && f.tau) return f.tau;
      const p = propOf(key); if (p && p.tau) return p.tau;
      return suggestTau(items.map(it => it[key]));
    }

    // Erfüllungsgrad 0 bis 1 (Konzept 3.6)
    function satisfaction(cond, item) {
      const p = propOf(cond.key); if (!p) return 0;
      const v = item[cond.key];
      if (isMissing(p, v)) return cond.op === '≠' ? 1 : 0;
      if (NUMERIC[p.type]) {
        const x = Number(cond.value);
        switch (cond.op) {
          case '≈': return Math.exp(-Math.abs(v - x) / tauOf(cond.key));
          case '=': return v === x ? 1 : 0;
          case '≠': return v !== x ? 1 : 0;
          case '<': return v < x ? 1 : 0;
          case '>': return v > x ? 1 : 0;
          case '≤': return v <= x ? 1 : 0;
          case '≥': return v >= x ? 1 : 0;
        }
        return 0;
      }
      if (p.type === 'links' || p.type === 'kubunlink') { // ohne Meta-Kubun nur exakte Treffer
        const has = v.includes(cond.value);
        return cond.op === '≠' ? (has ? 0 : 1) : (has ? 1 : 0);
      }
      if (p.type === 'enum' && cond.op !== '≠') {
        const f = facetOf(cond.key);
        if (f) return 1 - facetDelta(f, v, cond.value); // geordnete Enums laufen weich aus
      }
      const eq = v === cond.value;
      return cond.op === '≠' ? (eq ? 0 : 1) : (eq ? 1 : 0);
    }
    // Harte Fassung für Filter und das Token-Modell
    function condMet(cond, item) {
      const p = propOf(cond.key);
      if (p && NUMERIC[p.type] && cond.op === '≈') return satisfaction(cond, item) >= Math.exp(-1) - 1e-12; // innerhalb von τ
      return satisfaction(cond, item) >= 1 - 1e-12;
    }
    const strengthOf = c => Math.min(3, Math.max(1, Math.round(c.strength || 1)));
    // Magnet-Zuschlag λ · Σ stärke · (1 − sat) / |C|
    function magnetTerm(item, magnets) {
      if (!magnets.length) return 0;
      let s = 0; for (const c of magnets) s += strengthOf(c) * (1 - satisfaction(c, item));
      return LAMBDA * s / magnets.length;
    }
    // Zug Richtung Zentrum für die Karte: gewichteter Erfüllungsgrad 0 bis 1
    function magnetPull(item, magnets) {
      if (!magnets.length) return 0;
      let s = 0, n = 0; for (const c of magnets) { const k = strengthOf(c); s += k * satisfaction(c, item); n += k; }
      return s / n;
    }

    // model: 'magnet' (abgestuft, v2) | 'token' (Stufen, MA 2019)
    function neighbours(center, conds, opts) {
      opts = opts || {};
      const k = opts.k || 20, model = opts.model || 'magnet';
      const magnets = conds.filter(c => c.kind !== 'filter');
      const filters = conds.filter(c => c.kind === 'filter');
      const out = []; let excluded = 0;
      for (const it of items) {
        if (it === center) continue;
        if (filters.length && !filters.every(f => condMet(f, it))) { excluded++; continue; }
        const d = distance(center, it);
        const sat = magnets.map(c => satisfaction(c, it));
        const met = magnets.map(c => condMet(c, it));
        const tokens = met.filter(Boolean).length;
        const bonus = model === 'magnet' ? magnetTerm(it, magnets) : 0;
        out.push({ item: it, dist: d, sat, met, tokens, bonus, score: d.d + bonus });
      }
      if (model === 'token') out.sort((a, b) => (b.tokens - a.tokens) || (a.score - b.score));
      else out.sort((a, b) => a.score - b.score);
      const res = out.slice(0, k); res.excluded = excluded; res.weights = magnets.length;
      return res;
    }

    return {
      version: VERSION, items, schema, facets, comparable: facets, weightTotal: W_ALL, lambda: LAMBDA,
      isMissing: (key, v) => { const p = propOf(key); return p ? isMissing(p, v) : true; },
      facetDelta, distance, distanceSym, satisfaction, condMet, magnetTerm, magnetPull, neighbours, tauOf
    };
  }

  const api = { VERSION, createKubun, ratcliff, tversky, kernel, suggestTau };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KubunCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
