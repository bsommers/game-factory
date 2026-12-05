#!/usr/bin/env node
// Rebuild the placeholder fighter GLBs from their procedural specs: assets/models/specs/<id>.json -> assets/models/<id>.glb.
//   npm run models [-- red blue]      (no ids = every spec). Uses tools/3d/build-character-glb.mjs + the vendored three.js.
// Keep each GLB small (spec "detail" 0.3..1 scales the mesh density; the test fails above 500 KB). To use a real rigged model
// instead, drop the GLB in assets/models/ and point the manifest entry at it (docs/GENRE.md "Real models").
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const specs = join(root, 'assets/models/specs');
const ids = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(specs).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
let bad = 0;
for (const id of ids) {
  const out = join(root, 'assets/models', id + '.glb');
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(root, 'tools/3d/three-node-loader.mjs')).href, join(root, 'tools/3d/build-character-glb.mjs'), join(specs, id + '.json'), out],
    { cwd: root, encoding: 'utf8' });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr);
  if (r.status !== 0) { bad++; continue; }
  const kb = statSync(out).size / 1024;
  if (kb > 500) { console.error(`${id}.glb is ${kb.toFixed(0)} KB (> 500 KB): lower "detail" in its spec`); bad++; }
}
process.exit(bad ? 1 : 0);
