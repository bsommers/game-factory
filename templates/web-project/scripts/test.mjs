#!/usr/bin/env node
// Recursive test runner: finds every **/*.test.mjs under test/ without relying on shell globs
// (npm runs scripts with `sh`, which expands test/**/*.test.mjs to only one directory level — RN-05).
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('..', import.meta.url)));
const testDir = join(root, 'test');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.test.mjs')) out.push(p);
  }
  return out;
}

let files;
try { files = walk(testDir).sort(); } catch (e) {
  console.error('test.mjs: cannot read test/:', e.message); process.exitCode = 2; process.exit();
}
if (!files.length) { console.error('test.mjs: no *.test.mjs under test/'); process.exitCode = 2; process.exit(); }

const r = spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit' });
process.exitCode = r.status == null ? 1 : r.status;
