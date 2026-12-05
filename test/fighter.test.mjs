import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRegistry, FACTORY_ROOT } from '../factory-core/index.mjs';
import { resolveSelection } from '../factory-core/webtools/modules.mjs';
// The engine and CPU unit tests live with the template (they ship into games); run them here too.
import '../templates/web-project/test/lib/fighter2d.test.mjs';
import '../templates/web-project/test/lib/fighter-cpu.test.mjs';

const reg = buildRegistry(), call = (n, i) => reg.call(n, { project: FACTORY_ROOT, ...i });
const EX = 'spec/v4/examples/fighter2d';
const brawler = () => JSON.parse(readFileSync(join(FACTORY_ROOT, EX, 'brawler.json'), 'utf8'));

test('fighter.*: registered with envelope shape', async () => {
  assert.ok(reg.has('fighter.validate') && reg.has('fighter.simulate'));
  const r = await call('fighter.validate', { input: `${EX}/brawler.json` });
  assert.deepEqual(Object.keys(r).sort(), ['data', 'error', 'next', 'ok']);
});
test('fighter.validate: shipped examples (and the example-game sample) are valid', async () => {
  const r = await call('fighter.validate', { fighters: [`${EX}/brawler.json`, `${EX}/zoner.json`, 'examples/super-mamsclub-fighter/sample-fighter.json'] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.data.fighters.map((f) => f.moves), [22, 23, 22]);
});
test('fighter.validate: roster files (array / {id: def}) expand; duplicate ids are errors', async () => {
  const d = mkdtempSync(join(tmpdir(), 'fighter-')), b = brawler();
  try {
    writeFileSync(join(d, 'roster.json'), JSON.stringify({ a: b, z: { ...b, id: 'other' } }));
    const r = await reg.call('fighter.validate', { project: d, input: 'roster.json' });
    assert.equal(r.ok, true, JSON.stringify(r.error)); assert.equal(r.data.fighters.length, 2);
    writeFileSync(join(d, 'dup.json'), JSON.stringify([b, b]));
    const r2 = await reg.call('fighter.validate', { project: d, input: 'dup.json' });
    assert.equal(r2.error.code, 'BAD_INPUT'); assert.match(r2.error.details.join('\n'), /duplicate fighter id/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('fighter.validate: schema and semantic errors with BAD_INPUT; paths jailed', async () => {
  const shape = brawler(); shape.normals.stand.lp.startup = 0; shape.normals.stand.lp.level = 'sideways'; delete shape.throw;
  const rs = await call('fighter.validate', { fighters: [shape] });
  const txt = rs.error.details.join('\n');
  assert.equal(rs.error.code, 'BAD_INPUT'); assert.match(txt, /startup/); assert.match(txt, /level/); assert.match(txt, /throw/);
  const sem = brawler(); sem.normals.stand.lp.pose = 'moonwalk'; sem.normals.crouch.lp.id = sem.normals.stand.lp.id; sem.normals.stand.hk.hits = 99;
  const r = await call('fighter.validate', { fighters: [sem] });
  const t2 = r.error.details.join('\n');
  assert.match(t2, /not in vocabulary/); assert.match(t2, /duplicate move id/); assert.match(t2, /hits must be/);
  const custom = await call('fighter.validate', { fighters: [sem], poses: ['moonwalk', 'jab', 'grab'] }); // custom vocabulary: other errors remain
  assert.equal(custom.ok, false); assert.doesNotMatch(custom.error.details.join('\n'), /"moonwalk" not in/);
  const bc = brawler(); bc.specials[0].command = '999P';
  assert.match((await call('fighter.validate', { fighters: [bc] })).error.details.join('\n'), /command/);
  assert.equal((await call('fighter.validate', {})).error.code, 'BAD_INPUT');
  assert.equal((await call('fighter.validate', { input: `${EX}/nope.json` })).error.code, 'NOT_FOUND');
  assert.equal((await call('fighter.validate', { input: '../outside.json' })).error.code, 'BAD_INPUT');
});
test('fighter.simulate: CPU-vs-CPU matrix is deterministic and well formed', async () => {
  const a = await call('fighter.simulate', { input: `${EX}/duel.json`, seeds: 2, maxSeconds: 120 });
  assert.equal(a.ok, true, JSON.stringify(a.error));
  assert.equal(a.data.mode, 'matrix'); assert.deepEqual(a.data.ids, ['brawler', 'zoner']); assert.equal(a.data.games, 2);
  assert.equal(a.data.matrix[0][0], null);
  assert.equal(Math.round((a.data.matrix[0][1] + a.data.matrix[1][0]) * 1000), 1000);
  assert.ok(a.data.frameData.brawler.length > 18 && a.data.frameDataMarkdown.zoner.startsWith('| Input'));
  const b = await call('fighter.simulate', { input: `${EX}/duel.json`, seeds: 2, maxSeconds: 120 });
  assert.equal(a.data.hash, b.data.hash);
  assert.equal((await call('fighter.simulate', { fighters: [`${EX}/brawler.json`] })).error.code, 'BAD_INPUT');
});
test('fighter.simulate: scripted duel lands a jab, logs a hit and hashes the events', async () => {
  const jab = { at: 5, input: { lp: true } };
  const args = { fighters: [`${EX}/brawler.json`, `${EX}/zoner.json`], script: { A: [{ at: 1, to: 100, input: { x: 1 } }, { at: 110, input: { lp: true } }] }, frames: 160 };
  const r = await call('fighter.simulate', args);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.mode, 'script'); assert.ok(r.data.counts.hit >= 1, JSON.stringify(r.data.counts)); assert.ok(r.data.damage[0] > 0);
  assert.equal(r.data.hash, (await call('fighter.simulate', args)).data.hash);
  assert.notEqual(r.data.hash, (await call('fighter.simulate', { ...args, script: { brawler: [jab] } })).data.hash);
  assert.equal((await call('fighter.simulate', { ...args, script: { Q: [jab] } })).error.code, 'BAD_INPUT');
  assert.equal((await call('fighter.simulate', { ...args, fighters: [...args.fighters, `${EX}/brawler.json`] })).error.code, 'BAD_INPUT');
});
test('lib selection: fighter2d / fighter-cpu are opt-in, pulled by 3d and all, and the CPU pulls the engine', () => {
  assert.ok(!resolveSelection({}).libs.includes('fighter2d'));
  assert.ok(resolveSelection({ libs: ['fighter2d'] }).libs.includes('fighter2d'));
  assert.ok(resolveSelection({ libs: ['fighter-cpu'] }).libs.includes('fighter2d'));
  for (const l of ['3d', 'all']) assert.ok(['fighter2d', 'fighter-cpu'].every((x) => resolveSelection({ libs: [l] }).libs.includes(x)));
});

// ---------------- generic tools (tools/web -> <game>/tools) ----------------
const tool = (name, args, cwd = FACTORY_ROOT) => spawnSync(process.execPath, [join(FACTORY_ROOT, 'tools/web', name), ...args], { cwd, encoding: 'utf8' });
test('tools/web/fighter-balance.mjs: --roster JSON or JS module -> deterministic matrix; bad input exits 2', () => {
  const d = mkdtempSync(join(tmpdir(), 'fbal-'));
  try {
    const defs = ['brawler', 'zoner'].map((n) => JSON.parse(readFileSync(join(FACTORY_ROOT, EX, `${n}.json`), 'utf8')));
    writeFileSync(join(d, 'roster.json'), JSON.stringify(defs));
    writeFileSync(join(d, 'roster.mjs'), `export const ROSTER = ${JSON.stringify(Object.fromEntries(defs.map((x) => [x.id, x])))};\nexport const ROSTER_IDS = ['zoner', 'brawler'];\n`);
    const a = tool('fighter-balance.mjs', ['--roster', join(d, 'roster.json'), '--seeds', '2', '--max-t', '120', '--json']);
    assert.equal(a.status, 0, a.stderr); const ja = JSON.parse(a.stdout);
    assert.deepEqual(ja.ids, ['brawler', 'zoner']); assert.equal(ja.games, 2);
    const b = tool('fighter-balance.mjs', ['--roster', join(d, 'roster.mjs'), '--seeds', '2', '--max-t', '120', '--json']);
    assert.equal(b.status, 0, b.stderr); assert.deepEqual(JSON.parse(b.stdout).ids, ['zoner', 'brawler']);
    assert.equal(tool('fighter-balance.mjs', ['--roster', join(d, 'roster.json'), '--seeds', '2', '--max-t', '120']).stdout.includes('overall'), true);
    assert.equal(tool('fighter-balance.mjs', []).status, 2);
    assert.equal(tool('fighter-balance.mjs', ['--roster', join(FACTORY_ROOT, EX, 'brawler.json')]).status, 2);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('tools/web/fighter-frame-data.mjs: writes markdown, --check detects staleness', () => {
  const d = mkdtempSync(join(tmpdir(), 'ffd-'));
  try {
    const out = join(d, 'FRAME.md'), roster = join(FACTORY_ROOT, EX, 'zoner.json');
    assert.equal(tool('fighter-frame-data.mjs', ['--roster', roster, '--out', out]).status, 0);
    const md = readFileSync(out, 'utf8'); assert.match(md, /## Example Zoner \(`zoner`\)/); assert.match(md, /\| 63214P \| Command Grab/);
    assert.equal(tool('fighter-frame-data.mjs', ['--roster', roster, '--out', out, '--check']).status, 0);
    writeFileSync(out, md + 'x');
    assert.equal(tool('fighter-frame-data.mjs', ['--roster', roster, '--out', out, '--check']).status, 1);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('tools/web/build-pages.mjs: --check validates, a build assembles site + play/ + md/', () => {
  const d = mkdtempSync(join(tmpdir(), 'pages-'));
  try {
    mkdirSync(join(d, 'tools')); mkdirSync(join(d, 'docs/site'), { recursive: true }); mkdirSync(join(d, 'src'));
    cpSync(join(FACTORY_ROOT, 'tools/web/build-pages.mjs'), join(d, 'tools/build-pages.mjs'));
    writeFileSync(join(d, 'package.json'), '{"name":"x"}');
    writeFileSync(join(d, 'index.html'), '<script type="module" src="src/main.js"></script>');
    const run = (a) => spawnSync(process.execPath, ['tools/build-pages.mjs', ...a], { cwd: d, encoding: 'utf8' });
    assert.equal(run(['--check']).status, 1); // missing src/main.js and docs/site/index.html
    writeFileSync(join(d, 'src/main.js'), ''); writeFileSync(join(d, 'docs/site/index.html'), '<h1>site</h1>'); writeFileSync(join(d, 'README.md'), '# x');
    assert.equal(run(['--check']).status, 0);
    assert.equal(run([]).status, 0);
    for (const f of ['out/pages/index.html', 'out/pages/play/index.html', 'out/pages/play/src/main.js', 'out/pages/md/README.md', 'out/pages/.nojekyll']) assert.ok(existsSync(join(d, f)), f);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('guide.route sends a fighting-game goal to make-versus-fighter and the fighter-2.5d style', async () => {
  const r = await reg.call('guide.route', { goal: 'make a 2.5d versus fighting game with special moves and frame data' });
  assert.ok(r.ok); const txt = JSON.stringify(r.data);
  assert.match(txt, /make-versus-fighter/); assert.match(txt, /fighter\.(validate|simulate)/); assert.match(txt, /fighter-2\.5d/);
});
