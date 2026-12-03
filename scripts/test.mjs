#!/usr/bin/env node
// Root test runner. Recursive walk, no shell globs (Node 24 changed `--test <dir>` handling).
//   (no flag)  every test      --fast  skip Godot-backed files      --godot  only Godot-backed files
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv.includes('--fast') ? 'fast' : process.argv.includes('--godot') ? 'godot' : 'all';
const isGodot = (f) => /(^|\/)(godot[^/]*|parity)\.test\.mjs$/.test(f);
const walk = (d, rel = '') => readdirSync(join(d, rel), { withFileTypes: true }).flatMap((e) => {
  const r = rel ? `${rel}/${e.name}` : e.name;
  return e.isDirectory() ? (e.name === 'helpers' || e.name === 'node_modules' ? [] : walk(d, r)) : e.name.endsWith('.test.mjs') ? [r] : [];
});
const files = walk(join(root, 'test')).sort().filter((f) => mode === 'all' || (mode === 'godot') === isGodot(f)).map((f) => join('test', f));
if (!files.length) { console.error('no test files selected'); process.exit(1); }
console.error(`# ${mode}: ${files.length} test files`);
const r = spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit' });
process.exitCode = r.status ?? 1;
