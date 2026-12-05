import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { buildRegistry } from '../factory-core/index.mjs';

const reg = buildRegistry();
const root = mkdtempSync(join(tmpdir(), 'swarm-mode-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
const mk = async (name, input = {}) => { const dir = join(root, name); const r = await reg.call('project.new', { dir, title: 'Mode Test', web: true, ...input }); assert.equal(r.ok, true, JSON.stringify(r.error)); return dir; };
const pkg = (d) => JSON.parse(readFileSync(join(d, 'package.json'), 'utf8'));
const ids = async (d) => (await reg.call('guide.check', { project: d })).data.findings.map((f) => f.id);

test('project.swarmify turns a solo game into a swarm game, keeps author files, and is idempotent', async () => {
  const d = await mk('s2w', { solo: true });
  writeFileSync(join(d, 'docs/NOTES.md'), 'mine');
  const r = await reg.call('project.swarmify', { project: d }); assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(pkg(d).game?.solo, undefined); assert.ok(pkg(d).scripts.plan && pkg(d).scripts.tracker);
  for (const f of ['tools/swarm-tracker/bin', 'docs/swarm/SWARM.md', 'docs/PLAYBOOK.md', 'docs/CHECKPOINT.md']) assert.ok(existsSync(join(d, f)), f);
  assert.equal(existsSync(join(d, 'docs/SOLO.md')), false);
  assert.match(readFileSync(join(d, '.gitignore'), 'utf8'), /docs\/swarm\/prompts\//);
  assert.match(readFileSync(join(d, 'AGENTS.md'), 'utf8'), /npm run tracker/);
  assert.equal(readFileSync(join(d, 'docs/NOTES.md'), 'utf8'), 'mine');
  writeFileSync(join(d, 'docs/swarm/SWARM.md'), 'edited manifest');
  const again = await reg.call('project.swarmify', { project: d });
  assert.equal(again.ok, true); assert.equal(readFileSync(join(d, 'docs/swarm/SWARM.md'), 'utf8'), 'edited manifest', 'never overwrites');
  assert.equal(readFileSync(join(d, 'AGENTS.md'), 'utf8').split('npm run tracker').length - 1, 1, 'swarm block added once');
  assert.ok((await ids(d)).includes('no-contract'), 'swarm game is asked for a contract');
});

test('project.solo turns a swarm game solo without deleting what the author wrote', async () => {
  const d = await mk('w2s');
  writeFileSync(join(d, 'docs/swarm/SWARM.md'), 'my manifest');
  const r = await reg.call('project.solo', { project: d }); assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(pkg(d).game.solo, true); assert.equal(pkg(d).scripts.plan, undefined);
  assert.equal(existsSync(join(d, 'tools/swarm-tracker')), false);
  assert.equal(readFileSync(join(d, 'docs/swarm/SWARM.md'), 'utf8'), 'my manifest');
  assert.ok(r.data.kept.includes('docs/swarm/SWARM.md'));
  assert.doesNotMatch(readFileSync(join(d, 'AGENTS.md'), 'utf8'), /npm run tracker/);
  const back = await reg.call('project.swarmify', { project: d }); assert.equal(back.ok, true);
  assert.equal(readFileSync(join(d, 'docs/swarm/SWARM.md'), 'utf8'), 'my manifest');
  assert.ok(existsSync(join(d, 'tools/swarm-tracker/bin')));
});

test('a fresh solo scaffold has no swarm advice and has no warnings once a style is applied; npm test still passes', async () => {
  const d = await mk('fresh', { solo: true });
  const found = await ids(d);
  assert.ok(!found.some((i) => ['no-tracker', 'no-contract', 'no-manifest'].includes(i)), found.join());
  const rec = await reg.call('styles.recommend', { idea: 'pixel platformer' });
  const style = rec.data.styles?.[0]?.id || rec.data.recommendations?.[0]?.id || rec.data.ranked?.[0]?.id;
  assert.ok(style, JSON.stringify(rec.data).slice(0, 200));
  assert.equal((await reg.call('styles.apply', { project: d, style })).ok, true);
  const c = await reg.call('guide.check', { project: d });
  assert.deepEqual([c.data.counts.error, c.data.counts.warn], [0, 0], c.data.text);
  assert.ok(c.data.findings.every((f) => !/tracker|swarm|manifest|contract/i.test(f.id + f.message)), c.data.text);
  assert.equal(spawnSync('npm', ['test'], { cwd: d, encoding: 'utf8', shell: process.platform === 'win32' }).status, 0);
});

test('swarmify/solo reject non-web directories', async () => {
  const d = mkdtempSync(join(root, 'plain-'));
  for (const n of ['project.swarmify', 'project.solo']) assert.equal((await reg.call(n, { project: d })).error.code, 'NOT_FOUND');
});
