// remote.* and tools/remote/run-remote.mjs against the "local" host only: no network, no ssh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildRegistry } from '../factory-core/index.mjs';
import { scratchDir } from '../factory-core/scratch.mjs';
import { shq, commandLine, loadHosts, pickHosts, checkRel, overallCode, rsyncPushArgs, suggestions } from '../factory-core/remote/remote.mjs';

const haveRsync = spawnSync('rsync', ['--version']).status === 0;
const base = mkdtempSync(join(scratchDir({ create: true }), 'remote-test-'));
process.on('exit', () => rmSync(base, { recursive: true, force: true }));
const work = join(base, 'work');
const hostsPath = join(base, 'hosts.json');
writeFileSync(hostsPath, JSON.stringify({ local: { local: true, os: 'linux', dir: work } }));
const project = join(base, 'game');
mkdirSync(join(project, 'src'), { recursive: true }); mkdirSync(join(project, 'node_modules', 'x'), { recursive: true }); mkdirSync(join(project, '.git'));
writeFileSync(join(project, 'src', 'a.txt'), 'hello');
writeFileSync(join(project, 'node_modules', 'x', 'big.js'), 'x');
writeFileSync(join(project, 'secret.log'), 'nope');
writeFileSync(join(project, '.gitignore'), '*.log\n');
const reg = buildRegistry();
const CLI = new URL('../tools/remote/run-remote.mjs', import.meta.url).pathname;

test('quoting, command lines and fetch-path checks', () => {
  assert.equal(shq('plain-word_1.2'), 'plain-word_1.2');
  assert.equal(shq("it's $(x)"), `'it'\\''s $(x)'`);
  assert.equal(commandLine(['npm ci && npm test']), 'npm ci && npm test');
  assert.equal(commandLine(['echo', 'a b', '$HOME']), `echo 'a b' '$HOME'`);
  assert.equal(checkRel('out/shots/'), 'out/shots');
  for (const bad of ['/etc', '../x', 'a/../../b', '']) assert.throws(() => checkRel(bad), /fetch path/);
  assert.equal(overallCode([{ skipped: true, code: 75 }]), 75);
  assert.equal(overallCode([{ skipped: true, code: 75 }, { skipped: false, code: 0 }]), 0);
  assert.equal(overallCode([{ skipped: false, code: 0 }, { skipped: false, code: 3 }]), 3);
  assert.ok(suggestions({ os: 'macos' }, {}).some((s) => /brew install node@22/.test(s)));
});

test('hosts config validation rejects option injection and unknown hosts', () => {
  const f = join(base, 'bad.json');
  writeFileSync(f, JSON.stringify({ evil: { ssh: '-oProxyCommand=x' } }));
  assert.throws(() => loadHosts(f), /needs "ssh"/);
  writeFileSync(f, JSON.stringify({ a: { ssh: 'b@c', opts: 'x' } }));
  assert.throws(() => loadHosts(f), /opts/);
  assert.throws(() => loadHosts(join(base, 'missing.json')), /no hosts config/);
  const { hosts } = loadHosts(hostsPath);
  assert.deepEqual(pickHosts(hosts, 'all').map((h) => h.name), ['local']);
  assert.throws(() => pickHosts(hosts, ['nope']), /unknown host/);
  const remote = { name: 'r', ssh: 'u@h', opts: [], local: false };
  const args = rsyncPushArgs(remote, project, '.cache/game-factory/remote/game');
  assert.ok(args.includes('--exclude=.git/') && args.includes('--exclude=node_modules/') && args.includes('--filter=:- .gitignore'));
  assert.ok(args.some((a) => a.includes('BatchMode=yes') && a.includes('ConnectTimeout=8')));
  assert.equal(args.at(-1), 'u@h:.cache/game-factory/remote/game/');
});

test('remote.run on the local host syncs (with excludes), runs, fetches, returns the exit code', { skip: !haveRsync && 'rsync not installed' }, async () => {
  const r = await reg.call('remote.run', { project, hosts: ['local'], hostsFile: hostsPath, env: ['GREETING=hi there'],
    command: ['sh', '-c', 'mkdir -p out/shots && cat src/a.txt > out/shots/copy.txt && echo "$GREETING $GF_REMOTE_HOST" && ls -A'] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const res = r.data.results[0];
  assert.equal(res.code, 0); assert.equal(res.workDir, join(work, 'game'));
  assert.match(res.output, /hi there local/);
  assert.doesNotMatch(res.output, /node_modules|\.git\b|secret\.log/, 'excluded paths must not be synced');
  // fetch back
  const f = await reg.call('remote.run', { project, hosts: ['local'], hostsFile: hostsPath, command: ['true'], fetch: ['out/shots'] });
  assert.equal(f.ok, true); assert.deepEqual(f.data.results[0].fetched, ['out/shots']);
  assert.equal(readFileSync(join(project, 'out', 'shots', 'copy.txt'), 'utf8'), 'hello');
  assert.ok(existsSync(join(project, '.tracker', 'events', 'remote-local.jsonl')));
  // failing command propagates its code
  const bad = await reg.call('remote.run', { project, hosts: ['local'], hostsFile: hostsPath, command: ['exit 7'] });
  assert.equal(bad.ok, false); assert.equal(bad.data.code, 7); assert.equal(bad.error.code, 'TASK_FAILED');
  // bad inputs
  assert.equal((await reg.call('remote.run', { project, hosts: ['local'], hostsFile: hostsPath, command: ['true'], fetch: ['../x'] })).error.code, 'BAD_INPUT');
  assert.equal((await reg.call('remote.run', { project, hosts: ['local'], hostsFile: hostsPath, command: ['true'], env: ['1BAD=x'] })).error.code, 'BAD_INPUT');
  assert.equal((await reg.call('remote.run', { project, hosts: ['ghost'], hostsFile: hostsPath, command: ['true'] })).error.code, 'NOT_FOUND');
  assert.equal((await reg.call('remote.run', { project, hosts: ['local'], command: [] })).error.code, 'BAD_INPUT');
});

test('remote.doctor reports the local host with tool versions', async () => {
  const d = await reg.call('remote.doctor', { hostsFile: hostsPath });
  assert.equal(d.ok, true); assert.deepEqual(d.data.reachable, ['local']);
  const h = d.data.hosts[0];
  assert.match(h.tools.node, /^v\d+/); assert.ok(h.cores >= 1);
});

test('run-remote.mjs CLI: prefixes output, parallel fan-out, usage errors', { skip: !haveRsync && 'rsync not installed' }, () => {
  const run = (...a) => spawnSync(process.execPath, [CLI, '--hosts', hostsPath, ...a], { encoding: 'utf8' });
  const r = run('--host', 'local', '--project', project, '--parallel', '--no-track', '--', 'echo', 'from remote');
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^\[local\] from remote$/m);
  assert.equal(run('--host', 'local', '--project', project, '--', 'exit 4').status, 4);
  assert.equal(run('--host', 'local').status, 2, 'no command');
  assert.equal(run('--bogus').status, 2);
  const d = run('--doctor', '--json');
  assert.equal(d.status, 0); assert.equal(JSON.parse(d.stdout)[0].reachable, true);
});

test('remote sync skips agent folders only at the project root, so generated skills/<client>/.claude ships', () => {
  const a = rsyncPushArgs({ local: true }, '/p', '/w');
  for (const d of ['.claude', '.agents', '.cursor', '.opencode', '.pi']) {
    assert.ok(a.includes(`--exclude=/${d}/`), `${d} anchored to the root`);
    assert.ok(!a.includes(`--exclude=${d}/`), `${d} not excluded at every depth`);
  }
  for (const f of ['tools/remote/rexec.sh', 'tools/remote/ragent.sh']) {
    const s = readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8');
    assert.doesNotMatch(s, /--exclude \.(claude|agents|cursor|opencode|pi)\//, `${f} excludes agent folders at every depth`);
  }
});
