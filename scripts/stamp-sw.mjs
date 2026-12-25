// Writes the list of files to keep offline, and a version from their contents, into docs/sw.js.
// Run after any change under docs/: node scripts/stamp-sw.mjs   (--check only reports)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = fileURLToPath(new URL('../docs/', import.meta.url));
const files = readdirSync(docs, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name).slice(docs.length).replaceAll('\\', '/'))
  .filter((f) => f !== 'sw.js' && !f.startsWith('.') && !f.endsWith('.txt')).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(docs, f)));
const sw = readFileSync(join(docs, 'sw.js'), 'utf8');
const next = sw.replace(/\/\* files \*\/[\s\S]*?\/\* end \*\//, `/* files */\nconst VERSION = '${hash.digest('hex').slice(0, 12)}';\nconst FILES = ${JSON.stringify(['./', ...files], null, 2)};\n/* end */`);
if (process.argv.includes('--check')) {
  if (next !== sw) { console.error('docs/sw.js is out of date. Run: node scripts/stamp-sw.mjs'); process.exit(1); }
} else writeFileSync(join(docs, 'sw.js'), next);
