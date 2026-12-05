import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildRegistry } from '../factory-core/index.mjs';

const W = fileURLToPath(new URL('../tools/web/', import.meta.url));
const chrome = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].some((n) => ['/usr/bin/', '/usr/local/bin/'].some((d) => existsSync(d + n)));
const root = mkdtempSync(join(tmpdir(), 'vsheet-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
const run = (tool, ...args) => spawnSync(process.execPath, [W + tool, ...args], { encoding: 'utf8', timeout: 120000 });

test('usage errors exit 2/3 without Chrome', () => {
  assert.equal(run('vector-sheet.mjs').status, 2);
  assert.equal(run('vector-sheet.mjs', '--module', '/nonexistent/x.js', '--out', root).status, 3);
  assert.equal(run('model-to-sheet.mjs').status, 2);
  assert.equal(run('model-to-sheet.mjs', '--model', '/nonexistent/x.glb', '--out', root).status, 3);
});

test('vector-sheet: empty CHARS is graceful; a module with relative imports renders sheets + contact sheet', { skip: !chrome }, () => {
  const repo = join(root, 'game'); mkdirSync(join(repo, 'src'), { recursive: true });
  writeFileSync(join(repo, 'package.json'), '{}');
  writeFileSync(join(repo, 'src/empty.js'), 'export const CHARS = [];\n');
  writeFileSync(join(repo, 'src/shape.js'), 'export const body = (g, h) => { g.fillStyle = "#c33"; g.fillRect(-10, -h, 20, h); };\n');
  writeFileSync(join(repo, 'src/chars.js'), `import { body } from './shape.js';
export const CHARS = [{ id: 'box', name: 'Box', height: 80, width: 30, draw(g, a) { body(g, 80 + (a.pose === 'jump' ? 10 * Math.sin(a.phase * 3.14) : 0)); } },
  { id: 'bad', name: 'Bad', height: 40, width: 20, draw() { throw new Error('boom'); } }];\n`);
  const e = run('vector-sheet.mjs', '--module', join(repo, 'src/empty.js'), '--out', join(root, 'o0'));
  assert.equal(e.status, 0, e.stdout + e.stderr); assert.match(e.stdout, /no characters/);
  const r = run('vector-sheet.mjs', '--module', join(repo, 'src/chars.js'), '--out', join(root, 'o1'), '--ids', 'box', '--poses', 'idle,jump', '--frames', '4');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const meta = JSON.parse(readFileSync(join(root, 'o1/box.sheet.json'), 'utf8'));
  assert.deepEqual(Object.keys(meta.poses), ['idle', 'jump']); assert.equal(meta.poses.jump.row, 1); assert.equal(meta.poses.idle.frames, 4);
  assert.ok(meta.frameW > 0 && meta.frameH >= 80 && meta.anchorX > 0 && meta.anchorY > 0);
  const png = readFileSync(join(root, 'o1/box.sheet.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG'); assert.equal(png.readUInt32BE(16), meta.frameW * 4); assert.equal(png.readUInt32BE(20), meta.frameH * 2);
  assert.ok(existsSync(join(root, 'o1/contact.png')));
  const bad = run('vector-sheet.mjs', '--module', join(repo, 'src/chars.js'), '--out', join(root, 'o2'), '--ids', 'bad', '--poses', 'idle', '--frames', '1');
  assert.equal(bad.status, 1); assert.match(bad.stderr, /boom/);
});

test('web scaffold ships vector-sheet, model-to-sheet and rexec', async () => {
  const dir = join(root, 'scaf'); const r = await buildRegistry().call('project.new', { dir, title: 'S', web: true });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  for (const f of ['tools/vector-sheet.mjs', 'tools/model-to-sheet.mjs', 'tools/remote/rexec.sh']) assert.ok(existsSync(join(dir, f)), f);
});

test('rexec: no host configured fails clearly; host comes from factory.config.json', { skip: process.platform === 'win32' && 'rexec.sh needs bash' }, () => {
  const dir = join(root, 'rx'); mkdirSync(join(dir, 'tools/remote'), { recursive: true });
  writeFileSync(join(dir, 'tools/remote/rexec.sh'), readFileSync(new URL('../tools/remote/rexec.sh', import.meta.url)));
  const env = { ...process.env }; delete env.REXEC_HOST;
  const a = spawnSync('bash', [join(dir, 'tools/remote/rexec.sh'), '--', 'true'], { encoding: 'utf8', env });
  assert.equal(a.status, 2); assert.match(a.stderr, /no build host/);
  writeFileSync(join(dir, 'factory.config.json'), '{"remote":{"host":"nohost.invalid"}}');
  const b = spawnSync('bash', [join(dir, 'tools/remote/rexec.sh'), '--', 'true'], { encoding: 'utf8', env });
  assert.equal(b.status, 75); assert.match(b.stderr, /nohost\.invalid unreachable/);
});
