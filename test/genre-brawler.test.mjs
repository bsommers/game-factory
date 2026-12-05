import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildRegistry } from '../factory-core/index.mjs';

const reg = buildRegistry();
const root = mkdtempSync(join(tmpdir(), 'genre-brawler-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));

test('project.new schema lists genre brawler-2.5d; CLI help mentions it', () => {
  const cap = reg.list ? reg.list().find((c) => c.name === 'project.new') : null;
  const schema = (cap || buildRegistry().capabilities?.find?.((c) => c.name === 'project.new'))?.inputSchema;
  assert.ok(schema?.properties.genre?.enum.includes('brawler-2.5d'));
  const help = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/factory.mjs', import.meta.url)), '--help'], { encoding: 'utf8' });
  assert.match(help.stdout, /--genre brawler-2\.5d/);
});

test('unknown genre is BAD_INPUT and leaves no directory', async () => {
  const dir = join(root, 'bad');
  const r = await reg.call('project.new', { dir, web: true, genre: 'nope' });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'BAD_INPUT'); assert.equal(existsSync(dir), false);
  const g = await reg.call('project.new', { dir: join(root, 'godot'), genre: 'brawler-2.5d' });
  assert.equal(g.ok, false); assert.equal(g.error.code, 'BAD_INPUT');
});

test('--genre brawler-2.5d scaffolds a playable game that passes its own tests and botplay, with the style applied', async () => {
  const dir = join(root, 'brawl');
  const r = await reg.call('project.new', { dir, title: 'Brawl Test', web: true, solo: true, genre: 'brawler-2.5d' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  for (const f of ['src/lib/brawler25d.js', 'src/lib/view25d.js', 'src/lib/vec-toon.js', 'src/lib/biped-rig.js', 'src/render/renderer.js', 'src/sim/game.js', 'src/levels/level01.json', 'docs/GENRE.md', 'config/style.json', 'test/lib/brawler25d.test.mjs', 'src/ui/fit.js', 'src/ui/touch.js', 'tools/record-demo.mjs', 'tools/model-to-sheet.mjs']) assert.ok(existsSync(join(dir, f)), f);
  assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).game.genre, 'brawler-2.5d');
  assert.equal(JSON.parse(readFileSync(join(dir, 'factory.config.json'), 'utf8')).style.id, 'toon-2.5d-brawler');
  assert.doesNotMatch(readFileSync(join(dir, 'src/main.js'), 'utf8'), /__NAME__/);
  // responsive fit: the page has the hint/fullscreen elements, the entry point installs it, the renderer owns the backing store, the boss camera is wired
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /viewport-fit=cover[\s\S]*id="rotate-hint"/);
  assert.match(readFileSync(join(dir, 'style.css'), 'utf8'), /touch-gutter/);
  assert.match(readFileSync(join(dir, 'src/main.js'), 'utf8'), /installResponsive\(/);
  assert.match(readFileSync(join(dir, 'src/render/renderer.js'), 'utf8'), /setBacking\(/);
  assert.match(readFileSync(join(dir, 'src/sim/game.js'), 'utf8'), /bossCameraStep\(/);
  const t = spawnSync(process.execPath, ['scripts/test.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(t.status, 0, (t.stdout + t.stderr).slice(-1500));
  const b = spawnSync(process.execPath, ['tools/botplay.mjs', '--level', 'level01', '--seeds', '1,2,3,4,5'], { cwd: dir, encoding: 'utf8' });
  assert.equal(b.status, 0, b.stdout + b.stderr); assert.match(b.stdout, /cleared 5\/5/);
});

test('--genre with --menu none still strips the menu from the overlay main.js', async () => {
  const dir = join(root, 'nomenu');
  const r = await reg.call('project.new', { dir, title: 'No Menu', web: true, solo: true, genre: 'brawler-2.5d', menu: 'none' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const m = readFileSync(join(dir, 'src/main.js'), 'utf8');
  assert.doesNotMatch(m, /createStartMenu/); assert.match(m, /startGame\(\);/);
});
