// RN-01: guide/library CLIs must not truncate large --json output when piped to a slow reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const FACT = fileURLToPath(new URL('..', import.meta.url));
const factory = join(FACT, 'bin/factory.mjs');

test('guide route --json survives a slow pipe (no 8KB truncate)', async () => {
  const child = spawn(process.execPath, [factory,'guide', 'route', 'boss fight with hydra in godot 3d', '--json'], { cwd: FACT, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  // Slow reader: pause between chunks so a premature process.exit would cut the pipe at ~8KB.
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (buf) => {
      out += buf;
      child.stdout.pause();
      setTimeout(() => child.stdout.resume(), 5);
    });
    child.stderr.on('data', (b) => { err += b; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}: ${err.slice(0, 400)}`))));
  });
  assert.ok(out.length > 9000, `expected >9KB JSON, got ${out.length}`);
  const j = JSON.parse(out);
  assert.equal(j.ok, true);
  assert.ok(j.data?.ranked?.length || j.data?.text || j.data?.steps);
});
