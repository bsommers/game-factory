#!/usr/bin/env node
// GitHub Pages assembler (zero deps, generic for game-factory web games; copied into games as tools/build-pages.mjs).
//   node tools/build-pages.mjs [--out out/pages] [--check]
//   docs/site/**                          -> <out>/            (landing + docs site)
//   index.html, style.css, src/, assets/, vendor/ -> <out>/play/  (the playable game, served as-is, no build step)
//   README.md, ARCHITECTURE.md, docs/*.md -> <out>/md/         (raw markdown for the site's doc viewer)
// --check: verify inputs exist and every play/ file referenced by index.html resolves; writes nothing.
// Config (optional) in package.json "pages": { "play": [extra paths], "exclude": [path prefixes] }.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const OUT = resolve(ROOT, opt('--out', 'out/pages'));
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const cfg = pkg.pages || {};
const PLAY = ['index.html', 'style.css', 'src', 'assets', 'vendor', ...(cfg.play || [])].filter((p) => existsSync(join(ROOT, p)));
const EXCLUDE = ['assets/source', 'assets-cache', ...(cfg.exclude || [])];
const SITE = join(ROOT, 'docs/site');

const errors = [];
if (!existsSync(join(ROOT, 'index.html'))) errors.push('index.html missing');
if (!existsSync(join(SITE, 'index.html'))) errors.push('docs/site/index.html missing (landing page)');
// every local src/href in the game's index.html must resolve
const html = existsSync(join(ROOT, 'index.html')) ? readFileSync(join(ROOT, 'index.html'), 'utf8') : '';
for (const m of html.matchAll(/(?:src|href)="(\.?\/?[^":#?]+)"/g)) {
  const p = m[1].replace(/^\.\//, '');
  if (/^(https?:|data:|mailto:)/.test(p) || p.startsWith('/')) continue;
  if (!existsSync(join(ROOT, p))) errors.push(`index.html references missing ${p}`);
}
if (errors.length) { console.error(errors.map((e) => `build-pages: ${e}`).join('\n')); process.exit(1); }
if (flag('--check')) { console.log(`build-pages: ok (${PLAY.length} play roots)`); process.exit(0); }

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(SITE, OUT, { recursive: true });
const skip = (src) => { const r = relative(ROOT, src); return EXCLUDE.some((e) => r === e || r.startsWith(e + '/')) || /(^|\/)\.[^/]+$/.test(r) && !r.endsWith('.nojekyll'); };
for (const p of PLAY) cpSync(join(ROOT, p), join(OUT, 'play', p), { recursive: true, filter: (s) => !skip(s) });
const md = ['README.md', 'ARCHITECTURE.md', ...(existsSync(join(ROOT, 'docs')) ? readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`) : [])];
for (const f of md) if (existsSync(join(ROOT, f))) { mkdirSync(dirname(join(OUT, 'md', f)), { recursive: true }); cpSync(join(ROOT, f), join(OUT, 'md', f)); }
writeFileSync(join(OUT, '.nojekyll'), '');
let files = 0, bytes = 0;
const walk = (d) => { for (const e of readdirSync(d)) { const p = join(d, e), s = statSync(p); if (s.isDirectory()) walk(p); else { files++; bytes += s.size; } } };
walk(OUT);
console.log(`build-pages: ${relative(ROOT, OUT)} (${files} files, ${(bytes / 1048576).toFixed(1)} MB)`);
