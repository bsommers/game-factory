import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { buildRegistry } from '../factory-core/index.mjs';
import { CORE_LIBS, libCatalog, resolveSelection } from '../factory-core/webtools/modules.mjs';

const reg = buildRegistry();
const root = mkdtempSync(join(tmpdir(), 'kits-add-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
const mk = async (name, input = {}) => { const dir = join(root, name); const r = await reg.call('project.new', { dir, title: 'Mod Test', web: true, solo: true, ...input }); assert.equal(r.ok, true, JSON.stringify(r.error)); return dir; };
const libs = (d) => readdirSync(join(d, 'src/lib')).filter((f) => f.endsWith('.js') && f !== 'index.js').map((f) => f.slice(0, -3)).sort();
const npmTest = (d) => { const t = spawnSync('npm', ['test'], { cwd: d, encoding: 'utf8', shell: process.platform === 'win32' }); return t; };

test('resolveSelection: core libs always, dependencies resolved, unknown names rejected', () => {
  assert.deepEqual(resolveSelection({}).libs.sort(), [...CORE_LIBS].sort());
  const r = resolveSelection({ kits: ['fx'], libs: ['bvh'] });
  assert.ok(r.kits.includes('art') && r.libs.includes('collision3d'));
  assert.ok(resolveSelection({ libs: ['3d'] }).libs.length > CORE_LIBS.length);
  assert.throws(() => resolveSelection({ libs: ['nope'] }), /unknown lib/);
  assert.throws(() => resolveSelection({ kits: ['nope'] }), /unknown kit/);
});

test('default scaffold ships the 2D lib core only', async () => {
  const d = await mk('default');
  assert.deepEqual(libs(d), [...CORE_LIBS].sort());
  assert.equal(existsSync(join(d, 'test/lib/collision3d.test.mjs')), false);
  const idx = readFileSync(join(d, 'src/lib/index.js'), 'utf8');
  assert.match(idx, /collision2d/); assert.doesNotMatch(idx, /collision3d|bvh|mesh/);
  const t = npmTest(d); assert.equal(t.status, 0, (t.stdout + t.stderr).slice(-800));
});

test('--with libs=bvh pulls collision3d and its barrel entry', async () => {
  const d = await mk('bvh', { with: 'libs=bvh' });
  assert.ok(libs(d).includes('bvh') && libs(d).includes('collision3d'));
  // 3D lib tests read factory-root spec/ and are never shipped into games (same as before this change)
  assert.equal(existsSync(join(d, 'test/lib/bvh.test.mjs')), false);
  assert.match(readFileSync(join(d, 'src/lib/index.js'), 'utf8'), /collision3d/);
  assert.equal(npmTest(d).status, 0);
  const bad = await reg.call('project.new', { dir: join(root, 'bad'), title: 'x', web: true, libs: ['nope'] });
  assert.equal(bad.ok, false); assert.equal(bad.error.code, 'BAD_INPUT'); assert.equal(existsSync(join(root, 'bad')), false);
});

test('kits.add adds kits and libs to an existing game, additively, and tests still pass', async () => {
  const d = await mk('add');
  assert.equal(existsSync(join(d, 'src/kits')), false);
  const r = await reg.call('kits.add', { project: d, kits: ['fx'], libs: ['mesh-io'] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(readdirSync(join(d, 'src/kits')).filter((x) => x.endsWith('-kit')).sort(), ['art-kit', 'fx-kit']);
  assert.ok(libs(d).includes('mesh'));
  assert.match(readFileSync(join(d, 'src/kits/index.js'), 'utf8'), /fx-kit/);
  assert.ok(existsSync(join(d, 'test/kits/fx-kit.test.mjs')));
  const r2 = await reg.call('kits.add', { project: d, kits: ['audio'] });
  assert.equal(r2.ok, true); assert.deepEqual(r2.data.kits, ['art', 'audio', 'fx']);
  assert.ok(libs(d).includes('mesh'), 'earlier adds are kept');
  assert.equal(r2.data.added.libs.length, 0);
  const t = npmTest(d); assert.equal(t.status, 0, (t.stdout + t.stderr).slice(-800));
});

test('kits.add rejects bad input and non-web projects', async () => {
  const d = await mk('rej');
  assert.equal((await reg.call('kits.add', { project: d, libs: ['zzz'] })).error.code, 'BAD_INPUT');
  assert.equal((await reg.call('kits.add', { project: d })).error.code, 'BAD_INPUT');
  assert.equal((await reg.call('kits.add', { project: join(root, 'missing') })).error.code, 'NOT_FOUND');
});

test('every template lib is in the catalog and the template barrel only names real files', () => {
  const cat = libCatalog();
  assert.ok(CORE_LIBS.every((l) => l in cat));
  const idx = readFileSync(new URL('../templates/web-project/src/lib/index.js', import.meta.url), 'utf8');
  for (const m of idx.matchAll(/from '\.\/([a-z0-9-]+)\.js'/g)) assert.ok(m[1] in cat, m[1]);
});

test('parseWith: several keys per --with (comma, semicolon, space); unknown keys rejected', async () => {
  const { parseWith } = await import('../factory-core/webtools/modules.mjs');
  assert.deepEqual(parseWith('kits=all,libs=3d'), { kits: ['all'], libs: ['3d'] });
  assert.deepEqual(parseWith('kits=all;libs=fighter2d,fighter-cpu'), { kits: ['all'], libs: ['fighter2d', 'fighter-cpu'] });
  assert.deepEqual(parseWith('kits=art,audio libs=bvh'), { kits: ['art', 'audio'], libs: ['bvh'] });
  assert.deepEqual(parseWith('audio,fx'), { kits: ['audio', 'fx'], libs: [] });
  assert.deepEqual(parseWith(undefined), { kits: [], libs: [] });
  assert.throws(() => parseWith('kits=all,colors=red'), /unknown --with key/);
});

test('project.new --with "kits=audio,libs=fighter2d" scaffolds both (was: one key only) and the fighter tests pass', async () => {
  const d = await mk('withmulti', { with: 'kits=audio,libs=fighter2d' });
  assert.ok(existsSync(join(d, 'src/kits/audio-kit')));
  assert.ok(libs(d).includes('fighter2d') && existsSync(join(d, 'test/lib/fighter2d.test.mjs')));
  assert.match(readFileSync(join(d, 'src/lib/index.js'), 'utf8'), /fighter2d/);
  const t = spawnSync(process.execPath, ['--test', 'test/lib/fighter2d.test.mjs'], { cwd: d, encoding: 'utf8' });
  assert.equal(t.status, 0, t.stdout.slice(-800));
  const bad = await reg.call('project.new', { dir: join(root, 'withbad'), title: 'X', web: true, with: 'kits=all,bogus=1' });
  assert.equal(bad.error.code, 'BAD_INPUT'); assert.equal(existsSync(join(root, 'withbad')), false);
});
