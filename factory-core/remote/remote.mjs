// Remote builds: sync a project to a build host over ssh+rsync, run a command there, stream output, fetch results back.
// Hosts come only from a local, untracked config (never from the repo): --hosts / $GAME_FACTORY_HOSTS /
// $XDG_CONFIG_HOME/game-factory/hosts.json / ~/.config/game-factory/hosts.json. Shape (see docs/REMOTE-BUILDS.md):
//   { "<name>": { "ssh": "user@host", "os": "linux|macos", "cores": 24, "opts": ["-o", "Port=2222"], "dir": "rel/or/abs" },
//     "<name>": { "local": true, "os": "linux" } }
// Every ssh call uses BatchMode=yes and ConnectTimeout=8. An unreachable host is skipped (code 75) after one probe, never retried.
// No shell sees user values except the remote command itself, which is single-quoted for the remote `bash -lc`.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, basename, dirname, isAbsolute } from 'node:path';

export const UNREACHABLE = 75; // EX_TEMPFAIL, same as tools/remote/rexec.sh in the games that pioneered this
export const REMOTE_BASE = '.cache/game-factory/remote';
// Never synced: VCS, deps, build output, trackers, agent installs, engine/language caches. .gitignore files are honoured too.
export const EXCLUDES = ['.git/', 'node_modules/', 'out/', 'dist/', 'target/', '.tracker/', '.godot/', '.import/', '.venv/', 'venv/',
  '__pycache__/', '.cache/', '.parcel-cache/', '.next/', '.turbo/', 'coverage/', '/.claude/', '/.agents/', '/.cursor/', '/.opencode/', '/.pi/', '*.pyc', '.DS_Store'];
const SSH_BASE = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8'];
const NAME = /^[A-Za-z0-9_.-]+$/;

// POSIX shell single-quote (plain words pass through unchanged).
export const shq = (s) => (/^[A-Za-z0-9_\/.,:=@+%-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);
// One argument is a shell command line the user wrote (`-- "npm ci && npm test"`); several are an argv, quoted word by word.
export const commandLine = (argv) => (argv.length === 1 ? argv[0] : argv.map(shq).join(' '));

export function hostsFile(explicit) {
  if (explicit) return resolve(explicit);
  if (process.env.GAME_FACTORY_HOSTS) return resolve(process.env.GAME_FACTORY_HOSTS);
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'game-factory', 'hosts.json');
}

export function loadHosts(file) {
  const f = hostsFile(file);
  if (!existsSync(f)) throw Object.assign(new Error(`no hosts config at ${f} (copy tools/remote/hosts.example.json there)`), { code: 'NOT_FOUND' });
  let raw; try { raw = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { throw Object.assign(new Error(`bad JSON in ${f}: ${e.message}`), { code: 'BAD_INPUT' }); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Object.assign(new Error(`${f}: expected an object of hosts`), { code: 'BAD_INPUT' });
  const hosts = {};
  for (const [name, h] of Object.entries(raw)) {
    if (name.startsWith('_')) continue; // comments
    const bad = (m) => { throw Object.assign(new Error(`${f}: host "${name}": ${m}`), { code: 'BAD_INPUT' }); };
    if (!NAME.test(name)) bad('name must match [A-Za-z0-9_.-]+');
    if (!h || typeof h !== 'object') bad('expected an object');
    if (!h.local && (typeof h.ssh !== 'string' || !/^[A-Za-z0-9_.@:\[\]-]+$/.test(h.ssh) || h.ssh.startsWith('-'))) bad('needs "ssh": "[user@]host" or "local": true');
    if (h.opts !== undefined && (!Array.isArray(h.opts) || !h.opts.every((o) => typeof o === 'string'))) bad('"opts" must be an array of strings');
    if (h.dir !== undefined && (typeof h.dir !== 'string' || /(^|\/)\.\.(\/|$)/.test(h.dir))) bad('"dir" must be a path without ..');
    hosts[name] = { name, local: !!h.local, ssh: h.ssh || null, os: h.os || 'linux', cores: h.cores || null, opts: h.opts || [], dir: h.dir || null };
  }
  return { file: f, hosts };
}

// "all" | "a,b" | ["a","b"] -> host records (unknown names are an error).
export function pickHosts(all, sel) {
  const names = [].concat(sel ?? []).flatMap((s) => String(s).split(',')).map((s) => s.trim()).filter(Boolean);
  if (!names.length) throw Object.assign(new Error('no host selected (use a host name or "all")'), { code: 'BAD_INPUT' });
  if (names.includes('all')) return Object.values(all);
  const unknown = names.filter((n) => !all[n]);
  if (unknown.length) throw Object.assign(new Error(`unknown host(s): ${unknown.join(', ')}; configured: ${Object.keys(all).join(', ') || 'none'}`), { code: 'NOT_FOUND' });
  return [...new Set(names)].map((n) => all[n]);
}

export const sshArgs = (h) => {
  const cm = join(homedir(), '.ssh', 'cm');
  try { mkdirSync(cm, { recursive: true, mode: 0o700 }); } catch { /* ControlMaster is an optimisation only */ }
  // One persistent connection per host: bursts of fresh ssh connections have been refused by sshd rate limits.
  return [...SSH_BASE, '-o', 'ControlMaster=auto', '-o', `ControlPath=${cm}/%r@%h:%p`, '-o', 'ControlPersist=10m', ...h.opts];
};
export const projectName = (dir, slot) => { const n = basename(resolve(dir)).replace(/[^A-Za-z0-9_.-]/g, '_'); return slot ? `${n}-${slot}` : n; };
// Where the project copy lives on the host: remote paths are relative to the login home; local ones are absolute.
export function workDir(h, name) {
  const base = h.dir ? h.dir.replace(/^~\//, '') : REMOTE_BASE;
  return h.local ? join(isAbsolute(base) ? base : join(homedir(), base), name) : `${base.replace(/\/+$/, '')}/${name}`;
}
export function rsyncPushArgs(h, project, wdir) {
  const a = ['-a', '--delete', ...EXCLUDES.map((e) => `--exclude=${e}`), '--filter=:- .gitignore'];
  if (!h.local) a.push('-e', ['ssh', ...sshArgs(h)].map(shq).join(' '));
  return [...a, resolve(project) + '/', h.local ? wdir + '/' : `${h.ssh}:${wdir}/`];
}
export function checkRel(p) {
  if (typeof p !== 'string' || !p || isAbsolute(p) || p.split(/[\\/]/).includes('..')) throw Object.assign(new Error(`fetch path must be project-relative without "..": ${p}`), { code: 'BAD_INPUT' });
  return p.replace(/\/+$/, '');
}

// spawn without a shell; streams lines to onLine(stream, line); resolves {code, out}.
export function exec(cmd, args, { cwd, onLine, timeoutMs, input } = {}) {
  return new Promise((res) => {
    let out = '', killed = false, child;
    try { child = spawn(cmd, args, { cwd, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }); } catch (e) { return res({ code: 127, out: e.message }); }
    const t = timeoutMs ? setTimeout(() => { killed = true; child.kill('SIGTERM'); }, timeoutMs) : null;
    const pipe = (s, name) => { let buf = ''; s.setEncoding('utf8'); s.on('data', (d) => { out += d; if (out.length > 200000) out = out.slice(-100000); buf += d; const ls = buf.split('\n'); buf = ls.pop(); ls.forEach((l) => onLine?.(name, l)); }); s.on('end', () => { if (buf) onLine?.(name, buf); }); };
    pipe(child.stdout, 'stdout'); pipe(child.stderr, 'stderr');
    if (input !== undefined) child.stdin.end(input);
    child.on('error', (e) => { out += e.message; });
    child.on('close', (code, sig) => { if (t) clearTimeout(t); res({ code: killed ? 124 : code ?? (sig ? 128 : 1), out }); });
  });
}

export async function reachable(h) {
  if (h.local) return { ok: true };
  const r = await exec('ssh', [...sshArgs(h), h.ssh, 'true'], { timeoutMs: 20000 });
  return r.code === 0 ? { ok: true } : { ok: false, reason: (r.out.trim().split('\n').pop() || `ssh exit ${r.code}`).slice(0, 300) };
}

function track(project, host, state, msg) {
  try {
    const d = join(resolve(project), '.tracker', 'events'); mkdirSync(d, { recursive: true });
    appendFileSync(join(d, `remote-${host}.jsonl`), JSON.stringify({ t: new Date().toISOString(), agent: `remote-${host}`, state, pct: state === 'start' ? 0 : 100, msg: msg.slice(0, 200), host, remote: true }) + '\n');
  } catch { /* tracking is best effort */ }
}

// Sync, run, fetch on one host. Never throws for host problems: returns {host, code, skipped, ...}.
export async function runOnHost(h, { project, command, fetch = [], env = [], slot, onLine, timeoutMs, fetchPrefix = '', trackEvents = true }) {
  const t0 = Date.now(), name = projectName(project, slot), wdir = workDir(h, name);
  const emit = (s, l) => onLine?.(h.name, s, l);
  const probe = await reachable(h);
  if (!probe.ok) return { host: h.name, code: UNREACHABLE, skipped: true, reason: probe.reason, workDir: wdir, fetched: [], ms: Date.now() - t0 };
  const ssh = ['ssh', ...sshArgs(h), h.ssh];
  if (h.local) mkdirSync(wdir, { recursive: true });
  else { const m = await exec('ssh', [...ssh.slice(1), `mkdir -p ${shq(wdir)}`], { timeoutMs: 30000 }); if (m.code) return { host: h.name, code: m.code, skipped: false, reason: `mkdir failed: ${m.out.trim()}`, workDir: wdir, fetched: [], ms: Date.now() - t0 }; }
  const push = await exec('rsync', rsyncPushArgs(h, project, wdir), { onLine: emit });
  if (push.code) return { host: h.name, code: push.code, skipped: false, reason: `rsync push failed (exit ${push.code}; rsync must be installed on both ends)`, workDir: wdir, fetched: [], output: push.out.slice(-4000), ms: Date.now() - t0 };
  const exports = ['GF_REMOTE=1', `GF_REMOTE_HOST=${h.name}`, ...env].map((kv) => { const i = kv.indexOf('='); return `${kv.slice(0, i)}=${shq(kv.slice(i + 1))}`; }).join(' ');
  const line = commandLine(command);
  if (trackEvents) track(project, h.name, 'start', `${h.name}: ${line}`);
  const r = h.local
    ? await exec('bash', ['-lc', `export ${exports}; ${line}`], { cwd: wdir, onLine: emit, timeoutMs })
    : await exec('ssh', [...ssh.slice(1), `cd ${shq(wdir)} && export ${exports} && exec bash -lc ${shq(line)}`], { onLine: emit, timeoutMs });
  if (trackEvents) track(project, h.name, r.code === 0 ? 'done' : 'failed', `${h.name} exit ${r.code} after ${Math.round((Date.now() - t0) / 1000)}s: ${line}`);
  const fetched = [];
  for (const rel of fetch) {
    const dest = join(resolve(project), fetchPrefix, rel); mkdirSync(dirname(dest), { recursive: true });
    const src = h.local ? join(wdir, rel) : `${h.ssh}:${wdir}/${rel}`;
    const args = ['-a', ...(h.local ? [] : ['-e', ['ssh', ...sshArgs(h)].map(shq).join(' ')]), src, dirname(dest) + '/'];
    const f = await exec('rsync', args);
    if (f.code === 0) fetched.push(join(fetchPrefix, rel)); else emit('stderr', `fetch ${rel}: not copied (rsync exit ${f.code})`);
  }
  return { host: h.name, code: r.code, skipped: false, workDir: wdir, fetched, output: r.out.slice(-4000), ms: Date.now() - t0 };
}

// Fan out over hosts (in parallel or one by one). Multi-host fetches land in out/remote/<host>/<path> so hosts never clobber each other.
export async function runRemote({ hosts, project, command, fetch = [], env = [], slot, parallel = false, onLine, timeoutMs, trackEvents }) {
  for (const kv of env) if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(kv)) throw Object.assign(new Error(`env must be KEY=value: ${kv}`), { code: 'BAD_INPUT' });
  if (slot !== undefined && slot !== null && !NAME.test(slot)) throw Object.assign(new Error('slot must match [A-Za-z0-9_.-]+'), { code: 'BAD_INPUT' });
  const rels = fetch.map(checkRel);
  const one = (h) => runOnHost(h, { project, command, fetch: rels, env, slot, onLine, timeoutMs, trackEvents, fetchPrefix: hosts.length > 1 ? join('out', 'remote', h.name) : '' });
  const results = parallel ? await Promise.all(hosts.map(one)) : await hosts.reduce(async (acc, h) => [...(await acc), await one(h)], Promise.resolve([]));
  return { results, code: overallCode(results) };
}
// 0 if every reachable host passed; first failing code otherwise; 75 if no host was reachable.
export function overallCode(results) {
  const ran = results.filter((r) => !r.skipped);
  if (!ran.length) return UNREACHABLE;
  return ran.find((r) => r.code !== 0)?.code ?? 0;
}

// Probe one host: reachability, OS, cores, and tool versions. Read-only on the host.
const PROBE = `echo "os=$(uname -s) $(uname -m)"
echo "cores=$( (nproc || sysctl -n hw.ncpu) 2>/dev/null)"
v() { k=$1; shift; for c in "$@"; do if command -v "$c" >/dev/null 2>&1 || [ -x "$c" ]; then echo "$k=$("$c" --version 2>&1 | head -n1)"; return; fi; done; echo "$k="; }
v node node; v npm npm; v git git; v rsync rsync
v chrome google-chrome google-chrome-stable chromium chromium-browser "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "/Applications/Chromium.app/Contents/MacOS/Chromium"
v ffmpeg ffmpeg; v godot godot godot4 /Applications/Godot.app/Contents/MacOS/Godot; v blender blender /Applications/Blender.app/Contents/MacOS/Blender`;

export function suggestions(h, tools) {
  const s = [];
  const nodeMajor = Number((tools.node || '').match(/v?(\d+)/)?.[1] || 0);
  if (nodeMajor < 22) s.push(h.os === 'macos' ? 'install Node 22+: brew install node@22 && brew link --overwrite --force node@22' : 'install Node 22+ (nodejs.org tarball, nvm, or the prov-vms game-dev profile)');
  if (!tools.rsync) s.push(h.os === 'macos' ? 'brew install rsync' : 'install rsync (apt install rsync)');
  if (!tools.git) s.push(h.os === 'macos' ? 'xcode-select --install' : 'install git');
  if (!tools.chrome) s.push(h.os === 'macos' ? 'brew install --cask google-chrome (headless screenshots)' : 'install chromium or google-chrome (headless screenshots)');
  return s;
}

export async function doctorHost(h) {
  const t0 = Date.now();
  const probe = await reachable(h);
  if (!probe.ok) return { host: h.name, reachable: false, reason: probe.reason, os: h.os, ms: Date.now() - t0 };
  const r = h.local ? await exec('bash', ['-lc', PROBE], { timeoutMs: 30000 }) : await exec('ssh', [...sshArgs(h), h.ssh, `bash -lc ${shq(PROBE)}`], { timeoutMs: 30000 });
  const kv = Object.fromEntries(r.out.split('\n').map((l) => l.match(/^([a-z]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim() || null]));
  const tools = { node: kv.node, npm: kv.npm, git: kv.git, rsync: kv.rsync, chrome: kv.chrome, ffmpeg: kv.ffmpeg, godot: kv.godot, blender: kv.blender };
  return { host: h.name, reachable: true, os: h.os, uname: kv.os, cores: Number(kv.cores) || null, tools, suggestions: suggestions(h, tools), ms: Date.now() - t0 };
}
export const doctor = (hosts) => Promise.all(hosts.map(doctorHost));
