import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, truncateSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildRegistry } from '../factory-core/index.mjs';
import { RISK } from '../factory-core/risk.mjs';
import { STAGES } from '../factory-core/meshy/mcp-capabilities.mjs';

const SCRATCH = process.env.FACTORY_TEST_TMP || (existsSync('/datanapps/claude-tmp') ? '/datanapps/claude-tmp' : tmpdir());
const tmp = () => mkdtempSync(join(existsSync(SCRATCH) ? SCRATCH : tmpdir(), 'fmeshymcp-'));
const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'meshy-mcp', 'meshy_output');
const reg = buildRegistry(), call = (n, i) => reg.call(n, i);
const KNIGHT = '20261201_101500_blue_knight_a1b2c3d4', CRATE = '20261202_090000_wooden_crate_e5f6a7b8';
const sha = (b) => createHash('sha256').update(b).digest('hex');

// A project with the fixture tree copied to assets/_incoming/meshy/meshy_output.
function project() {
  const p = tmp(), inc = join(p, 'assets', '_incoming', 'meshy', 'meshy_output');
  mkdirSync(dirname(inc), { recursive: true }); cpSync(FIX, inc, { recursive: true });
  return { p, inc, dir: 'assets/_incoming/meshy' };
}
const manifest = (p) => JSON.parse(readFileSync(join(p, 'assets', 'models', 'manifest.json'), 'utf8'));

test('risk classes and registration', () => {
  assert.equal(RISK['meshy.mcp-intake'], 'write');
  assert.equal(RISK['meshy.mcp-doctor'], 'read');
  assert.ok(reg.has('meshy.mcp-intake') && reg.has('meshy.mcp-doctor'));
});

test('mcp-intake: plan is required and validated', async () => {
  const { p, dir } = project();
  assert.equal((await call('meshy.mcp-intake', { dir, project: p })).error.code, 'BAD_INPUT');
  assert.equal((await call('meshy.mcp-intake', { dir, project: p, plan: 'gold' })).error.code, 'BAD_INPUT');
  assert.equal((await call('meshy.mcp-intake', { dir: 'nope', project: p, plan: 'pro' })).error.code, 'NOT_FOUND');
  assert.equal((await call('meshy.mcp-intake', { dir, project: p, plan: 'pro', out: '../x' })).error.code, 'BAD_INPUT');
});

test('mcp-intake: dryRun picks the best stage per folder and writes nothing', async () => {
  const { p, dir } = project();
  const r = await call('meshy.mcp-intake', { dir, project: p, plan: 'pro', dryRun: true });
  assert.ok(r.ok, JSON.stringify(r.error));
  assert.equal(r.data.dryRun, true);
  assert.deepEqual(r.data.imported.map((x) => [x.folder, x.file, x.id]), [[KNIGHT, 'animated.glb', 'blue_knight_a1b2c3d4'], [CRATE, 'refined.glb', 'wooden_crate_e5f6a7b8']]);
  assert.equal(r.data.imported[0].jobId, 'a1b2c3d4-0000-4000-8000-000000000004');
  assert.equal(r.data.imported[0].sourceSha256, sha(readFileSync(join(FIX, KNIGHT, 'animated.glb'))));
  assert.deepEqual(r.data.errors.map((e) => e.folder), ['20261203_120000_broken_99999999']);
  assert.match(r.data.errors[0].error, /not valid JSON/);
  assert.deepEqual(r.data.skipped, [{ folder: '20261204_080000_images_only_12345678', reason: 'no GLB' }]);
  assert.equal(existsSync(join(p, 'assets', 'models')), false);
});

test('mcp-intake: include overrides the stage order', async () => {
  const { p, dir } = project();
  const r = await call('meshy.mcp-intake', { dir, project: p, plan: 'free', include: ['preview'], dryRun: true });
  assert.deepEqual(r.data.imported.map((x) => x.file), ['preview.glb', 'preview.glb']);
  const r2 = await call('meshy.mcp-intake', { dir, project: p, plan: 'free', include: ['rigged', 'refined'], dryRun: true });
  assert.deepEqual(r2.data.imported.map((x) => x.file), ['rigged.glb', 'refined.glb']);
  assert.ok(r2.data.skipped.some((s) => /no GLB for stages rigged, refined/.test(s.reason)));
  assert.deepEqual(STAGES, ['animated', 'rigged', 'remeshed', 'retextured', 'refined', 'model', 'preview']);
  assert.equal((await call('meshy.mcp-intake', { dir, project: p, plan: 'free', include: ['bogus'] })).error.code, 'BAD_INPUT');
});

test('mcp-intake: imports via meshy.import with meshy-mcp provenance, then is idempotent by sha256', async () => {
  const { p, dir } = project();
  const r = await call('meshy.mcp-intake', { dir, project: p, plan: 'free', visibility: 'public' });
  assert.ok(r.ok, JSON.stringify(r.error));
  assert.deepEqual(r.data.imported.map((x) => x.path), ['assets/models/blue_knight_a1b2c3d4.glb', 'assets/models/wooden_crate_e5f6a7b8.glb']);
  assert.ok(r.next.includes('meshy.verify {input:"assets/models/blue_knight_a1b2c3d4.glb"}'));
  const e = manifest(p).models.find((m) => m.id === 'blue_knight_a1b2c3d4');
  assert.deepEqual(e.provenance, { source: 'meshy-mcp', plan: 'free', visibility: 'public', jobId: 'a1b2c3d4-0000-4000-8000-000000000004', sourceFile: `${KNIGHT}/animated.glb`,
    sourceSha256: sha(readFileSync(join(FIX, KNIGHT, 'animated.glb'))), prompt: 'blue knight', createdAt: '2026-12-01T11:00:00.000Z' });
  assert.equal(e.license.id, 'CC-BY-4.0');
  assert.equal(e.clips.length, 3);
  const before = readFileSync(join(p, 'assets', 'models', 'manifest.json'), 'utf8');
  const again = await call('meshy.mcp-intake', { dir, project: p, plan: 'free', visibility: 'public' });
  assert.deepEqual(again.data.imported, []);
  assert.deepEqual(again.data.skipped.filter((s) => /already imported/.test(s.reason)).map((s) => s.folder), [KNIGHT, CRATE]);
  assert.equal(readFileSync(join(p, 'assets', 'models', 'manifest.json'), 'utf8'), before);
  // The verify step the intake points at passes on the imported file.
  assert.ok((await call('meshy.verify', { input: 'assets/models/blue_knight_a1b2c3d4.glb', project: p })).ok);
});

test('mcp-intake: accepts the meshy_output dir itself and a custom out', async () => {
  const { p } = project();
  const r = await call('meshy.mcp-intake', { dir: 'assets/_incoming/meshy/meshy_output', project: p, plan: 'pro', out: 'assets/chars', include: ['animated'] });
  assert.ok(r.ok);
  assert.deepEqual(r.data.imported.map((x) => x.path), ['assets/chars/blue_knight_a1b2c3d4.glb']);
  assert.equal(JSON.parse(readFileSync(join(p, 'assets', 'chars', 'manifest.json'), 'utf8')).models[0].license.id, 'Meshy-paid');
});

test('mcp-intake: symlinks escaping dir, traversal names and oversize files are refused', async () => {
  const { p, inc, dir } = project();
  const outside = tmp(); writeFileSync(join(outside, 'secret.glb'), readFileSync(join(FIX, KNIGHT, 'animated.glb')));
  mkdirSync(join(outside, 'evil'), { recursive: true }); writeFileSync(join(outside, 'evil', 'animated.glb'), readFileSync(join(FIX, CRATE, 'refined.glb')));
  // 1. folder symlink pointing outside
  symlinkSync(join(outside, 'evil'), join(inc, '20261205_000000_evil_link_00000000'));
  // 2. GLB symlink pointing outside (in an otherwise valid folder)
  const f2 = join(inc, '20261206_000000_link_file_11111111'); mkdirSync(f2);
  symlinkSync(join(outside, 'secret.glb'), join(f2, 'animated.glb'));
  // 3. metadata with a traversal file name
  const f3 = join(inc, '20261207_000000_traversal_22222222'); mkdirSync(f3);
  writeFileSync(join(f3, 'metadata.json'), JSON.stringify({ root_task_id: 't', tasks: [{ task_id: 't', stage: 'animated', status: 'SUCCEEDED', files: ['../../../../secret.glb', '..\\x.glb'] }] }));
  // 4. sparse file over 200 MB
  const f4 = join(inc, '20261208_000000_huge_33333333'); mkdirSync(f4);
  writeFileSync(join(f4, 'animated.glb'), ''); truncateSync(join(f4, 'animated.glb'), 200 * 1024 * 1024 + 1);
  // 5. metadata.json symlinked from outside
  const f5 = join(inc, '20261209_000000_meta_link_44444444'); mkdirSync(f5);
  writeFileSync(join(outside, 'metadata.json'), '{}'); symlinkSync(join(outside, 'metadata.json'), join(f5, 'metadata.json'));
  const r = await call('meshy.mcp-intake', { dir, project: p, plan: 'pro', dryRun: true });
  assert.ok(r.ok, JSON.stringify(r.error));
  const reasons = Object.fromEntries(r.data.skipped.map((s) => [s.folder, s.reason]));
  assert.equal(reasons['20261205_000000_evil_link_00000000'], 'symlink escapes dir');
  assert.match(reasons['20261206_000000_link_file_11111111'], /animated\.glb: symlink escapes dir/);
  assert.equal(r.data.skipped.filter((s) => s.folder === '20261207_000000_traversal_22222222' && /unsafe file name/.test(s.reason)).length, 2);
  assert.match(reasons['20261208_000000_huge_33333333'], /over the 200 MB limit/);
  assert.match(r.data.errors.find((e) => e.folder === '20261209_000000_meta_link_44444444').error, /escapes dir/);
  assert.deepEqual(r.data.imported.map((x) => x.folder), [KNIGHT, CRATE]);
  rmSync(outside, { recursive: true, force: true });
});

// ---- doctor ----
const FAKE = 'msy_TESTTESTTESTTESTTEST_fake-key';
function home() {
  const d = tmp(), key = join(d, '.meshy-api-key.env'), wrap = join(d, 'meshy-mcp.sh');
  writeFileSync(key, `MESHY_API_KEY=${FAKE}\n`); chmodSync(key, 0o600);
  writeFileSync(wrap, '#!/bin/sh\nexit 0\n'); chmodSync(wrap, 0o755);
  return { d, key, wrap };
}
const status = (res) => Object.fromEntries(res.data.checks.map((c) => [c.id, c.status]));
const noKey = (res) => { const s = JSON.stringify(res); assert.ok(!s.includes(FAKE) && !s.includes('TESTTEST'), 'key content leaked'); };

test('mcp-doctor: a good setup passes and never echoes the key', async () => {
  const { d, key, wrap } = home();
  const settings = join(d, 'settings.json');
  writeFileSync(settings, JSON.stringify({ permissions: { ask: ['mcp__meshy__*'], deny: [`Read(~/.meshy-api-key.env)`], allow: ['mcp__meshy__meshy_list_tasks'] } }));
  const r = await call('meshy.mcp-doctor', { keyFile: key, wrapper: wrap, settings });
  noKey(r);
  assert.ok(r.ok && r.data.ok, JSON.stringify(r.data.checks));
  const WIN = process.platform === 'win32'; // no uid, POSIX modes or exec bit on Windows: those checks warn
  assert.deepEqual(status(r), { 'key-file': 'pass', 'key-owner': WIN ? 'warn' : 'pass', 'key-mode': WIN ? 'warn' : 'pass', 'key-format': 'pass', wrapper: WIN ? 'warn' : 'pass', 'settings-spend': 'pass', 'settings-key-read': 'pass' });
  chmodSync(key, 0o400);
  const r2 = await call('meshy.mcp-doctor', { keyFile: key, wrapper: wrap }); noKey(r2);
  assert.equal(r2.data.ok, true);
});

test('mcp-doctor: wrong mode, symlink, bad prefix, extra lines, missing file each fail without leaking', async () => {
  const cases = [
    ['mode 644', ({ key }) => chmodSync(key, 0o644), 'key-mode'],
    ['symlink', ({ d, key }) => { const real = join(d, 'real.env'); writeFileSync(real, `MESHY_API_KEY=${FAKE}\n`); chmodSync(real, 0o600); rmSync(key); symlinkSync(real, key); }, 'key-file'],
    ['bad prefix', ({ key }) => writeFileSync(key, 'MESHY_API_KEY=sk_TESTTESTTESTTESTTEST\n'), 'key-format'],
    ['wrong var', ({ key }) => writeFileSync(key, `OTHER=${FAKE}\n`), 'key-format'],
    ['extra lines', ({ key }) => writeFileSync(key, `MESHY_API_KEY=${FAKE}\nMESHY_API_KEY=${FAKE}\n`), 'key-format'],
    ['comment line', ({ key }) => writeFileSync(key, `# key\nMESHY_API_KEY=${FAKE}\n`), 'key-format'],
    ['crlf', ({ key }) => writeFileSync(key, `MESHY_API_KEY=${FAKE}\r\n`), 'key-format'],
    ['short', ({ key }) => writeFileSync(key, 'MESHY_API_KEY=msy_TESTTEST\n'), 'key-format'],
    ['missing', ({ key }) => rmSync(key), 'key-file'],
    ['wrapper not executable', ({ wrap }) => chmodSync(wrap, 0o644), 'wrapper'],
    ['wrapper missing', ({ wrap }) => rmSync(wrap), 'wrapper'],
  ];
  for (const [name, mutate, id] of cases) {
    if (process.platform === 'win32' && (id === 'key-mode' || name === 'wrapper not executable')) continue; // POSIX modes do not exist on Windows
    const h = home(); mutate(h);
    const r = await call('meshy.mcp-doctor', { keyFile: h.key, wrapper: h.wrap });
    noKey(r);
    assert.equal(r.ok, true, name);
    assert.equal(r.data.ok, false, name);
    assert.equal(status(r)[id], 'fail', `${name}: ${JSON.stringify(r.data.checks)}`);
    assert.ok(r.next.some((n) => n.startsWith(`fix: ${id}:`)), name);
  }
});

test('mcp-doctor: settings must gate spending tools and deny reading the key', async () => {
  const { d, key, wrap } = home(), settings = join(d, 'settings.json');
  const run = async (perm) => { writeFileSync(settings, JSON.stringify({ permissions: perm })); const r = await call('meshy.mcp-doctor', { keyFile: key, wrapper: wrap, settings }); noKey(r); return r; };
  let r = await run({});
  assert.equal(status(r)['settings-spend'], 'fail'); assert.equal(status(r)['settings-key-read'], 'fail');
  r = await run({ allow: ['mcp__meshy__meshy_text_to_3d'], ask: ['mcp__meshy__*'], deny: ['Read(//abs/path/.meshy-api-key.env)'] });
  assert.equal(status(r)['settings-spend'], 'fail'); assert.match(r.data.checks.find((c) => c.id === 'settings-spend').detail, /permissions\.allow/);
  assert.equal(status(r)['settings-key-read'], 'pass');
  r = await run({ ask: ['mcp__meshy__meshy_text_to_3d'], deny: ['Read(~/.meshy-api-key.env)'] });
  assert.equal(status(r)['settings-spend'], 'fail'); assert.match(r.data.checks.find((c) => c.id === 'settings-spend').detail, /meshy_rig/);
  r = await run({ deny: ['mcp__meshy', 'Read(**/.meshy-api-key.env)'] });
  assert.equal(r.data.ok, true);
  writeFileSync(settings, '{ nope');
  r = await call('meshy.mcp-doctor', { keyFile: key, wrapper: wrap, settings });
  assert.equal(status(r).settings, 'fail');
});
