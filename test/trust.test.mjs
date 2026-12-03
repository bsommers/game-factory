import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildRegistry } from '../factory-core/index.mjs';
import { RISK, RISKS } from '../factory-core/risk.mjs';
import { createPolicy, parseRisks } from '../factory-core/policy.mjs';
import { createApp } from '../api/server.mjs';
import { createHandler } from '../mcp/server.mjs';

const base = mkdtempSync(join(tmpdir(), 'trust-'));
process.on('exit', () => rmSync(base, { recursive: true, force: true }));
const allowed = join(base, 'allowed'), outside = join(base, 'outside'); mkdirSync(allowed); mkdirSync(outside);
const names = buildRegistry().list().map((c) => c.name);

test('every capability has an explicit risk class', () => {
  assert.deepEqual(names.filter((n) => !RISK[n]), [], 'add to factory-core/risk.mjs');
  assert.ok(Object.values(RISK).every((r) => RISKS.includes(r)));
  assert.ok(buildRegistry().describe().every((c) => RISKS.includes(c.risk)));
});

test('root jail rejects paths outside the roots, relative escapes and symlinks; allows inside', async () => {
  const reg = buildRegistry().setPolicy(createPolicy({ roots: [allowed] }));
  const bad = await reg.call('project.new', { dir: join(outside, 'g'), title: 'x' });
  assert.equal(bad.error.code, 'FORBIDDEN');
  assert.equal((await reg.call('guide.check', { project: join(allowed, '..', 'outside') })).error.code, 'FORBIDDEN');
  symlinkSync(outside, join(allowed, 'link'));
  assert.equal((await reg.call('guide.check', { project: join(allowed, 'link') })).error.code, 'FORBIDDEN');
  assert.equal((await reg.call('guide.check', { project: join(allowed, 'link', 'new') })).error.code, 'FORBIDDEN');
  writeFileSync(join(allowed, 'package.json'), '{}');
  assert.notEqual((await reg.call('guide.check', { project: allowed })).error?.code, 'FORBIDDEN');
  assert.equal((await reg.call('kits.list', {})).ok, true, 'no path fields, no jail effect');
});

test('risk allowlist blocks exec/net/write capabilities', async () => {
  const reg = buildRegistry().setPolicy(createPolicy({ allowRisks: ['read'] }));
  for (const n of ['project.run', 'meshy.status', 'project.new']) assert.equal((await reg.call(n, { project: allowed, dir: join(allowed, 'z') })).error.code, 'FORBIDDEN', n);
  assert.equal((await reg.call('kits.list', {})).ok, true);
  assert.throws(() => parseRisks('read,bogus'), /unknown risk/);
});

test('no policy = unchanged behaviour', async () => {
  assert.notEqual((await buildRegistry().call('guide.check', { project: outside })).error?.code, 'FORBIDDEN');
});

const post = (url, path, body, headers = {}) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
test('HTTP: roots, risk allowlist, bearer token, x-risk in openapi', async () => {
  const srv = createApp({ roots: [allowed], allowRisks: ['read', 'write'], token: 's3cret' });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal((await post(url, '/api/kits.list', {})).status, 401);
    assert.equal((await post(url, '/api/kits.list', {}, { authorization: 'Bearer wrong' })).status, 401);
    const auth = { authorization: 'Bearer s3cret' };
    assert.equal((await post(url, '/api/kits.list', {}, auth)).status, 200);
    assert.equal((await post(url, '/api/guide.check', { project: outside }, auth)).status, 403);
    assert.equal((await post(url, '/api/project.run', { project: allowed, task: 'test' }, auth)).status, 403);
    assert.equal((await fetch(url + '/healthz')).status, 200);
    const spec = await (await fetch(url + '/openapi.json', { headers: auth })).json();
    assert.equal(spec.paths['/api/project.run'].post['x-risk'], 'exec');
  } finally { srv.close(); }
});

test('MCP: tool annotations carry risk; policy applies to tools/call', async () => {
  const reg = buildRegistry().setPolicy(createPolicy({ roots: [allowed] }));
  const h = createHandler(reg);
  const list = (await h({ id: 1, method: 'tools/list' })).result.tools;
  assert.equal(list.find((t) => t.name === 'kits_list').annotations.readOnlyHint, true);
  assert.equal(list.find((t) => t.name === 'project_run').annotations.destructiveHint, true);
  const r = await h({ id: 2, method: 'tools/call', params: { name: 'guide_check', arguments: { project: outside } } });
  assert.equal(r.result.isError, true); assert.equal(r.result.structuredContent.error.code, 'FORBIDDEN');
});
