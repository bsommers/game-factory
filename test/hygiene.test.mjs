import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);

test('factory-core has no machine-specific /datanapps paths (use scratchDir())', () => {
  const bad = walk(join(root, 'factory-core')).filter((f) => readFileSync(f, 'utf8').includes('/datanapps'));
  assert.deepEqual(bad, []);
});

test('no __pycache__ or .pyc files are tracked', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n');
  assert.deepEqual(tracked.filter((f) => /__pycache__|\.pyc$/.test(f)), []);
});
