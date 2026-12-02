#!/usr/bin/env node
// Render preview PNGs of GLB files (headless Chrome via tools/shot.mjs + tools/3d/glb-preview.html). Files must live under the repo.
//   node tools/3d/glb-preview.mjs out/creatures/*.glb [--size 512x512] [--yaw 35] [--outdir dir]   -> <name>.png next to each GLB
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const size = opt('size', '512x512'), yaw = opt('yaw', '35'), outdir = opt('outdir', null);
let fail = 0;
for (const f of args) {
  const abs = path.resolve(f), rel = path.relative(path.join(root, 'tools/3d'), abs).split(path.sep).join('/');
  const out = outdir ? path.join(outdir, path.basename(f, '.glb') + '.png') : abs.replace(/\.glb$/i, '.png');
  const r = spawnSync(process.execPath, [path.join(root, 'tools/shot.mjs'), '--url', `/tools/3d/glb-preview.html?src=${encodeURIComponent(rel)}&yaw=${yaw}`,
    '--out', out, '--size', size, '--wait-for', 'window.__ready === true', '--eval', 'window.__error || "ok"'], { encoding: 'utf8', cwd: root });
  const ok = r.status === 0 && /"eval": "ok"/.test(r.stdout); if (!ok) fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${path.relative(root, out)}${ok ? '' : ' ' + (r.stdout + r.stderr).slice(-300)}`);
}
process.exit(fail ? 1 : 0);
