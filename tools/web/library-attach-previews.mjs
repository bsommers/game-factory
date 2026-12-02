#!/usr/bin/env node
// Attach preview PNGs to assets already in a game-factory asset library (library.add with plain GLB files adds no preview).
//   node tools/library-attach-previews.mjs <libraryDir> <previewDir> [--prefix dumb-bunny.]
// For asset id <prefix><name> it copies <previewDir>/<name>.png to assets/<id>/preview.png, rewrites files[] + hash with the
// library's own fingerprint() (tools/library/format.mjs), sets "preview", then the caller runs `validate-cli.mjs index`.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [lib, prevDir, ...rest] = process.argv.slice(2);
if (!lib || !prevDir) { console.error('usage: library-attach-previews.mjs <libraryDir> <previewDir> [--prefix p]'); process.exit(2); }
const prefix = rest[0] === '--prefix' ? rest[1] : '';
const fmt = await import(pathToFileURL(path.resolve(lib, 'tools/library/format.mjs')).href);
let n = 0;
for (const id of fs.readdirSync(path.join(lib, 'assets'))) {
  const dir = path.join(lib, 'assets', id), descPath = path.join(dir, 'asset.json');
  if (!fs.existsSync(descPath) || !id.startsWith(prefix)) continue;
  const png = path.join(prevDir, id.slice(prefix.length) + '.png');
  if (!fs.existsSync(png)) { console.log('no preview for', id); continue; }
  fs.copyFileSync(png, path.join(dir, 'preview.png'));
  const d = JSON.parse(fs.readFileSync(descPath, 'utf8'));
  const { files, hash } = fmt.fingerprint(dir, [...d.files.map((f) => f.path).filter((p) => p !== 'preview.png'), 'preview.png']);
  Object.assign(d, { files, hash, preview: 'preview.png' });
  fs.writeFileSync(descPath, JSON.stringify(d, null, 2) + '\n'); n++;
}
console.log(`attached ${n} previews`);
