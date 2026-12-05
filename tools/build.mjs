// Bettet core/kubun-core.js und schemas/filme.yaml in index.html ein.
// Aufruf: npm run build        schreibt index.html neu
//         node tools/build.mjs --check   meldet nur, ob index.html aktuell ist (für die Tests)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import yaml from 'js-yaml';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');

export function loadSchema(file = 'schemas/filme.yaml') { return yaml.load(read(file)); }

const CORE_BEGIN = '/* @kubun-core begin: generiert aus core/kubun-core.js, hier nicht bearbeiten */';
const CORE_END = '/* @kubun-core end */';
const SCHEMA_BEGIN = '/* @schema begin: generiert aus schemas/filme.yaml, hier nicht bearbeiten */';
const SCHEMA_END = '/* @schema end */';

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
