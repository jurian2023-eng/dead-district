// Verifies the PUBLIC production build: no debug hook, relative asset paths (GitHub Pages sub-path).
import { readFileSync, readdirSync } from 'node:fs';
const fail = (m) => { console.error('check:public FAILED – ' + m); process.exit(1); };
const html = readFileSync('dist/index.html', 'utf8');
if (/(src|href)="\/(?!\/)/.test(html)) fail('absolute asset path in dist/index.html (breaks /dead-district/ sub-path)');
for (const f of readdirSync('dist/assets').filter((f) => f.endsWith('.js'))) {
  if (readFileSync('dist/assets/' + f, 'utf8').includes('__DD__')) fail(`debug hook __DD__ found in ${f}`);
}
console.log('check:public OK – no debug hook, relative asset paths');
