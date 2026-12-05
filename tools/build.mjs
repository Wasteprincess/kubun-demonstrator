// Bettet core/kubun-core.js, schemas/filme.yaml und schemas/meta/*.yaml in index.html ein.
// Aufruf: npm run build        schreibt index.html neu
//         node tools/build.mjs --check   meldet nur, ob index.html aktuell ist (für die Tests)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import yaml from 'js-yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');

export function loadSchema(file = 'schemas/filme.yaml') { return yaml.load(read(file)); }
// Meta-Kubuns (von Hand kuratierte Ähnlichkeitstabellen), Schlüssel = id, z. B. {genre: {...}}
export function loadMeta() {
  const out = {};
  for (const f of readdirSync(join(ROOT, 'schemas/meta')).filter(f => f.endsWith('.yaml')).sort()) {
    const doc = yaml.load(read('schemas/meta/' + f));
    if (doc.curation && doc.curation.date instanceof Date) doc.curation.date = doc.curation.date.toISOString().slice(0, 10);
    out[doc.id] = doc;
  }
  return out;
}

const CORE_BEGIN = '/* @kubun-core begin: generiert aus core/kubun-core.js, hier nicht bearbeiten */';
const CORE_END = '/* @kubun-core end */';
const SCHEMA_BEGIN = '/* @schema begin: generiert aus schemas/filme.yaml, hier nicht bearbeiten */';
const SCHEMA_END = '/* @schema end */';
const META_BEGIN = '/* @meta begin: generiert aus schemas/meta/*.yaml, hier nicht bearbeiten */';
const META_END = '/* @meta end */';

export function render(html) {
  const core = read('core/kubun-core.js').trim();
  const schema = JSON.stringify(loadSchema());
  const coreBlock = `<script>${CORE_BEGIN}\n${core}\n${CORE_END}</script>`;
  const schemaBlock = `const KUBUN_SCHEMA = ${SCHEMA_BEGIN}${schema}${SCHEMA_END};`;

  // Kern
  if (html.includes(CORE_BEGIN)) {
    html = html.replace(new RegExp('<script>' + esc(CORE_BEGIN) + '[\\s\\S]*?' + esc(CORE_END) + '</script>'), () => coreBlock);
  } else {
    const re = /<script>\/\* Kubun core[\s\S]*?<\/script>/;
    if (!re.test(html)) throw new Error('alter Kern-Block nicht gefunden');
    html = html.replace(re, () => coreBlock);
  }
  // Schema
  if (html.includes(SCHEMA_BEGIN)) {
    html = html.replace(new RegExp('const KUBUN_SCHEMA = ' + esc(SCHEMA_BEGIN) + '[\\s\\S]*?' + esc(SCHEMA_END) + ';'), () => schemaBlock);
  } else {
    const re = /const SCHEMA = \[[\s\S]*?\];\nconst SECTIONS = \[[\s\S]*?\];/;
    if (!re.test(html)) throw new Error('alter Schema-Block nicht gefunden');
    html = html.replace(re, () => `${schemaBlock}\nconst SCHEMA = KUBUN_SCHEMA.properties;\nconst SECTIONS = KUBUN_SCHEMA.sections;`);
  }
  // Meta-Kubuns
  const metaBlock = `const KUBUN_META = ${META_BEGIN}${JSON.stringify(loadMeta())}${META_END};`;
  if (html.includes(META_BEGIN)) {
    html = html.replace(new RegExp('const KUBUN_META = ' + esc(META_BEGIN) + '[\\s\\S]*?' + esc(META_END) + ';'), () => metaBlock);
  } else {
    const anchor = 'const SCHEMA = KUBUN_SCHEMA.properties;';
    if (!html.includes(anchor)) throw new Error('Anker für Meta-Block nicht gefunden');
    html = html.replace(anchor, () => metaBlock + '\n' + anchor);
  }
  return html;
}
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const html = read('index.html');
  const out = render(html);
  if (process.argv.includes('--check')) {
    if (out !== html) { console.error('index.html ist nicht aktuell: npm run build'); process.exit(1); }
    console.log('index.html ist aktuell');
  } else { writeFileSync(join(ROOT, 'index.html'), out); console.log(out === html ? 'unverändert' : 'index.html aktualisiert'); }
}
