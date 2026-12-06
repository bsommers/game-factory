// Core capabilities wrapping the original factory commands: project.*, kits.*, swarm.*, docs.*.
// Subprocesses use execFile with argument arrays only (no shell, no string interpolation of inputs).
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, basename, dirname } from 'node:path';
import { ok, fail } from '../registry.mjs';
import { LANG_IDS, GENERIC, templateDir } from '../languages/index.mjs';
import { scaffoldFromTemplate, scaffoldWeb, scaffoldGodot, scaffoldGodotGenre, syncProject, GENRES, GENRE_IDS } from '../languages/scaffold.mjs';
import { applyStyle } from '../styles/index.mjs';
import { resolveSelection, syncModules, parseWith } from '../webtools/modules.mjs';
import { swarmify, solo } from '../webtools/mode.mjs';
import { scratchDir } from '../scratch.mjs';

const FACT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const KITS = join(FACT, 'templates/web-project/src');
const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const str = (description) => ({ type: 'string', description });
const SAFE = /^[^\0]+$/;

export function run(cmd, args, { cwd, env, timeout = 600000 } = {}) {
  return new Promise((res) => execFile(cmd, args, { cwd, env: { ...process.env, ...env }, timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
    res({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr), spawnError: err && typeof err.code === 'string' ? err.code : null })));
}
const tail = (s, n = 6000) => (s.length > n ? '...' + s.slice(-n) : s);
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

function kitList() {
  const rows = [];
  for (const [dir, kind] of [['kits', 'kit'], ['lib', 'engine']]) {
    const base = join(KITS, dir); if (!existsSync(base)) continue;
    for (const f of readdirSync(base).sort()) {
      if (f === 'examples' || f === 'index.js' || f.endsWith('.md')) continue;
      const p = join(base, f); const name = f.replace(/\.js$/, '');
      rows.push({ name, kind, path: `src/${dir}/${f}`, files: isDir(p) ? readdirSync(p).length : 1 });
    }
  }
  return rows;
}
/** project.new may scaffold into an existing directory that holds only dot-entries (e.g. an installed .claude/). Returns a problem string, or '' if OK. */
export function existingDirProblem(dir) {
  if (!existsSync(dir)) return '';
  if (!statSync(dir).isDirectory()) return `${dir} exists and is not a directory`;
  const names = readdirSync(dir);
  const loud = names.filter((n) => !n.startsWith('.'));
  if (loud.length) return `${dir} exists and is not empty (${loud.slice(0, 3).join(', ')}${loud.length > 3 ? ', ...' : ''}); only a directory holding nothing but dotfiles/dot-dirs can be scaffolded into`;
  if (names.includes('.gitignore')) return `${dir} already has a .gitignore that scaffolding would overwrite`;
  if (names.includes('.git')) {
    try { execFileSync('git', ['-C', dir, 'rev-parse', '--verify', '-q', 'HEAD'], { stdio: 'ignore' }); return `${dir} is a git repo with commits`; } catch { /* no commits: fine */ }
  }
  return '';
}
const projectOf = (i) => resolve(i.project || '.');

export const capabilities = [
  { name: 'project.new', summary: 'Scaffold a new game repo (web = zero-dep browser game with kits and tracker; otherwise a Godot project). Same as `factory new`.',
    inputSchema: obj({ dir: str('target directory (must not exist)'), title: str('game title'), web: { type: 'boolean', description: 'browser (Canvas/ES-module) game instead of Godot (alias for lang js)' }, lang: { type: 'string', enum: LANG_IDS, description: `language: ${LANG_IDS.join('|')} (default gdscript)` },
      with: { type: 'string', description: 'web only: opt-in extras, e.g. "kits=art,audio", "libs=collision3d,bvh" or several keys "kits=all,libs=3d" / "kits=all;libs=fighter2d" (kits: art,character,audio,fx,docs,raytrace,all; libs: any src/lib module, 3d, all; default: no kits and the 2D lib core only)' },
      kits: { type: 'array', items: { type: 'string' }, description: 'web only: kit names to copy (same as with "kits=a,b")' },
      libs: { type: 'array', items: { type: 'string' }, description: 'web only: extra engine libs beyond the 2D core, e.g. ["collision3d","bvh"], "3d" or "all" (same as with "libs=a,b")' },
      genre: { type: 'string', enum: GENRE_IDS, description: `genre overlay that starts the game from a genre template and applies its style. Web genres need web:true; Godot genres (engine godot) take no web/lang and overlay the godot-action3d scaffold: ${GENRE_IDS.map((g) => `${g} [${GENRES[g].engine}] (${GENRES[g].summary})`).join('; ')}` },
      menu: { type: 'string', enum: ['default', 'none'], description: 'web only: start/pause menu (src/ui/startmenu.js, docs/MENU.md). "default" (on) or "none" (main.js starts the game directly; no menu files or tests)' },
      solo: { type: 'boolean', description: 'web only: single-author game, no swarm tracker/SWARM.md/PLAYBOOK (guide.check treats swarm gaps as info)' } }, ['dir']),
    outputSchema: out,
    handler: async (i) => {
      const dir = resolve(i.dir), title = i.title || 'My Game';
      const ex = existingDirProblem(dir); if (ex) return fail('EXISTS', ex);
      const lang = i.lang || (i.web ? 'js' : 'gdscript');
      const GG = i.genre && GENRES[i.genre]?.engine === 'godot' ? GENRES[i.genre] : null;
      if (GG) { // Godot genre: godot-action3d base + overlay + style
        if (lang !== 'gdscript') return fail('BAD_INPUT', `genre "${i.genre}" is a Godot genre; drop web/lang (got lang ${lang})`);
        if (i.solo || i.with || i.kits || i.libs || i.menu) return fail('BAD_INPUT', 'solo/with/kits/libs/menu apply to web games only');
        try {
          const r = scaffoldGodotGenre({ dir, title, genre: i.genre });
          const st = applyStyle({ project: dir, style: GG.style, yes: true });
          const styleNote = st.ok ? `, style ${GG.style} applied` : `, style ${GG.style} NOT applied: ${st.error?.message}`;
          return ok({ dir, title, kind: 'godot', genre: i.genre, log: r.log + styleNote }, [`read docs/GENRE.md in the game (skill ${GG.skill})`, `cd ${dir} && tools/install_godot.sh && tools/run_tests.sh`, `godot.test {project:"${dir}/game"}`, `guide.check {project:"${dir}"}`]);
        } catch (e) {
          if (e?.code === 'BAD_INPUT') return fail('BAD_INPUT', e.message);
          return fail('FAILED', e.message || String(e));
        }
      }
      if (!LANG_IDS.includes(lang)) return fail('BAD_INPUT', `unknown lang "${lang}"; valid: ${LANG_IDS.join(', ')}`, { valid: LANG_IDS });
      if (i.web && i.lang && i.lang !== 'js') return fail('BAD_INPUT', `web:true means lang js, conflicts with lang "${i.lang}"`);
      if (GENERIC.includes(lang)) {
        const tdir = templateDir(lang);
        if (!isDir(tdir)) return fail('NOT_FOUND', `template for lang "${lang}" not found at ${tdir} (not implemented yet)`);
        try { scaffoldFromTemplate({ templateDir: tdir, dir, title }); } catch (e) { return fail('FAILED', e.message); }
        return ok({ dir, title, kind: lang, log: `created ${lang} game ${dir}` }, [`project.run {project:"${dir}", task:"test"}`, `guide.check {project:"${dir}"}`]);
      }
      const web = lang === 'js';
      if ((i.solo || i.with || i.kits || i.libs || i.menu || i.genre) && !web) return fail('BAD_INPUT', 'solo/with/kits/libs/menu/genre apply to web games only (lang js)');
      try {
        if (web) {
          if (i.genre && !GENRES[i.genre]) return fail('BAD_INPUT', `unknown genre "${i.genre}"; valid: ${GENRE_IDS.join(', ')}`, { valid: GENRE_IDS });
          const G = i.genre ? GENRES[i.genre] : null;
          const w = parseWith(i.with); // "kits=all,libs=3d", "kits=a;libs=b", "kits=a libs=b"
          const withKits = [...(i.kits || []), ...(G?.kits || []), ...w.kits], withLibs = [...(i.libs || []), ...(G?.libs || []), ...w.libs];
          // Validate before creating the dir (BAD_INPUT must leave no partial tree).
          const sel = resolveSelection({ kits: withKits, libs: withLibs });
          const r = scaffoldWeb({ dir, title, kits: sel.kits, libs: sel.libs, solo: !!i.solo, menu: i.menu || 'default', genre: i.genre || null });
          let styleNote = '';
          if (G) { const st = applyStyle({ project: dir, style: G.style, yes: true }); styleNote = st.ok ? `, style ${G.style} applied` : `, style ${G.style} NOT applied: ${st.error?.message}`; }
          return ok({ dir, title, kind: 'web', genre: i.genre || null, log: r.log + (i.genre ? ` (genre ${i.genre}${styleNote})` : '') }, [...(G ? [`cd ${dir} && npm run verify`, `read docs/GENRE.md in the game (skill ${G.skill})`] : []), `project.run {project:"${dir}", task:"test"}`, `styles.recommend {idea}`, `guide.check {project:"${dir}"}`]);
        }
        const r = scaffoldGodot({ dir, title });
        return ok({ dir, title, kind: 'godot', log: r.log }, [`guide.check {project:"${dir}"}`]);
      } catch (e) {
        if (e?.code === 'BAD_INPUT') return fail('BAD_INPUT', e.message);
        return fail('FAILED', e.message || String(e));
      }
    } },
  { name: 'project.sync', summary: 'Refresh tools/ and swarm/ in an existing game repo from this factory.',
    inputSchema: obj({ dir: str('game repo directory') }, ['dir']), outputSchema: out,
    handler: async (i) => {
      const dir = resolve(i.dir); if (!isDir(dir)) return fail('NOT_FOUND', `${dir} is not a directory`);
      try {
        const r = syncProject(dir);
        return ok({ dir, log: r.log });
      } catch (e) {
        return fail('FAILED', e.message || String(e));
      }
    } },
  { name: 'project.run', summary: 'Run a project task without a shell: test (npm test or tools/run_tests.sh), plan (swarm-plan), check-imports, shot (tools/shot.mjs|.sh, extra args), build (tools/build.sh, extra args).',
    inputSchema: obj({ project: str('project directory (default .)'), task: { enum: ['test', 'plan', 'check-imports', 'shot', 'build'] }, args: { type: 'array', items: { type: 'string' }, description: 'extra arguments for shot/build' } }, ['task']), outputSchema: out,
    handler: async (i) => {
      const p = projectOf(i); if (!isDir(p)) return fail('NOT_FOUND', `${p} is not a directory`);
      const has = (f) => existsSync(join(p, f)); const extra = i.args || [];
      let cmd, args, env = { TRACKER_ROOT: p };
      const kind = has('Cargo.toml') ? 'rust' : has('go.mod') ? 'go' : has('pyproject.toml') ? 'python' : null;
      if (kind === 'rust') {
        if (process.env.CARGO_TARGET_DIR) env.CARGO_TARGET_DIR = process.env.CARGO_TARGET_DIR;
        else env.CARGO_TARGET_DIR = join(scratchDir(), 'cargo-target', basename(p));
      }
      const steps = kind && ({ test: { rust: [['cargo', ['test']]], go: [['go', ['vet', './...']], ['go', ['test', './...']]], python: [['python3', ['-m', 'pytest', '-q']]] },
        build: { rust: [['cargo', ['build', '--release', ...extra]]], go: [['go', ['build', './...', ...extra]]], python: [['python3', ['-m', 'compileall', '-q', '.']]] },
        'check-imports': { rust: [['cargo', ['check']]], go: [['go', ['vet', './...']]], python: [['python3', ['-m', 'compileall', '-q', '.']]] } })[i.task]?.[kind];
      if (steps) {
        const runs = [];
        for (const [c, a] of steps) {
          const r = await run(process.platform === 'win32' && c === 'python3' ? 'python' : c, a, { cwd: p, env });
          if (r.spawnError) return fail('NOT_FOUND', `cannot run ${c}: ${r.spawnError}`);
          runs.push(r); if (r.code) break;
        }
        const last = runs[runs.length - 1];
        const data = { task: i.task, kind, exitCode: last.code, stdout: tail(runs.map((r) => r.stdout).join('')), stderr: tail(runs.map((r) => r.stderr).join(''), 2000) };
        return last.code ? { ok: false, data, error: { code: 'TASK_FAILED', message: `${i.task} exited ${last.code}` }, next: [] } : ok(data);
      }
      if (i.task === 'test') [cmd, args] = has('package.json') ? ['npm', ['test', '--silent']] : ['sh', ['tools/run_tests.sh']];
      else if (i.task === 'plan') [cmd, args] = ['node', ['tools/swarm-tracker/bin/swarm-plan.mjs']];
      else if (i.task === 'check-imports') [cmd, args] = ['node', ['tools/check-imports.mjs']];
      else if (i.task === 'shot') [cmd, args] = has('tools/shot.mjs') ? ['node', ['tools/shot.mjs', ...extra]] : ['sh', ['tools/shot.sh', ...extra]];
      else [cmd, args] = ['sh', ['tools/build.sh', ...extra]];
      if (process.platform === 'win32' && cmd === 'npm') { // npm is npm.cmd/npm.ps1 on Windows, which execFile cannot start; run its JS entry with node
        const cli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
        if (existsSync(cli)) { args = [cli, ...args]; cmd = process.execPath; }
      }
      const r = await run(cmd, args, { cwd: p, env });
      if (r.spawnError) return fail('NOT_FOUND', `cannot run ${cmd}: ${r.spawnError}`);
      const data = { task: i.task, exitCode: r.code, stdout: tail(r.stdout), stderr: tail(r.stderr, 2000) };
      return r.code ? { ok: false, data, error: { code: 'TASK_FAILED', message: `${i.task} exited ${r.code}` }, next: [] } : ok(data);
    } },
  { name: 'project.swarmify', summary: 'Convert a web game to swarm mode: adds the tracker, plan/tracker npm scripts, SWARM.md, PLAYBOOK, CHECKPOINT and gitignore entries, and clears game.solo. Never overwrites existing files.',
    inputSchema: obj({ project: str('web game directory') }, ['project']), outputSchema: out,
    handler: (i) => { const p = projectOf(i); if (!existsSync(join(p, 'package.json')) || !isDir(join(p, 'src'))) return fail('NOT_FOUND', `${p} is not a web game scaffold`); const r = swarmify(p); return ok({ project: p, ...r }, ['docs.learnings {}', `guide.check {project:"${p}"}`, 'guide.plan {goal, out: "docs/swarm/SWARM.md"}']); } },
  { name: 'project.solo', summary: 'Convert a web game to solo mode: marks game.solo, removes the generated tracker copy and plan/tracker scripts, and keeps every file the author wrote (SWARM.md, PLAYBOOK, ARCHITECTURE).',
    inputSchema: obj({ project: str('web game directory') }, ['project']), outputSchema: out,
    handler: (i) => { const p = projectOf(i); if (!existsSync(join(p, 'package.json')) || !isDir(join(p, 'src'))) return fail('NOT_FOUND', `${p} is not a web game scaffold`); const r = solo(p); return ok({ project: p, ...r }, [`guide.check {project:"${p}"}`, `project.swarmify {project:"${p}"}`]); } },
  { name: 'kits.list', summary: 'List the content kits and gameplay engines that `factory new --web` copies into a project.',
    inputSchema: obj({}), outputSchema: out, handler: () => ok({ kits: kitList() }, ['kits.show {name}']) },
  { name: 'kits.show', summary: 'Show one kit or engine: its files and its section of docs/KITS.md.',
    inputSchema: obj({ name: str('kit name, e.g. art-kit') }, ['name']), outputSchema: out,
    handler: (i) => {
      const k = kitList().find((x) => x.name === i.name); if (!k) return fail('NOT_FOUND', `no kit "${i.name}"`, { available: kitList().map((x) => x.name) });
      const p = join(KITS, k.path.replace(/^src\//, '')); const files = isDir(p) ? readdirSync(p).sort() : [basename(p)];
      const md = existsSync(join(FACT, 'docs/KITS.md')) ? readFileSync(join(FACT, 'docs/KITS.md'), 'utf8') : '';
      const m = md.match(new RegExp(`^## ${k.name}\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm'));
      return ok({ ...k, files, docs: m ? m[1].trim() : null });
    } },
  { name: 'kits.add', summary: 'Add kits and/or engine libs to an existing web game: copies the module, its tests and examples, resolves dependencies (character/fx need art; bvh needs collision3d) and regenerates the barrels. Additive only.',
    inputSchema: obj({ project: str('web game directory'), kits: { type: 'array', items: { type: 'string' }, description: 'kit names, e.g. ["audio","fx"] or "all"' }, libs: { type: 'array', items: { type: 'string' }, description: 'lib names, e.g. ["collision3d","bvh"], "3d" or "all"' } }, ['project']), outputSchema: out,
    handler: (i) => {
      const p = projectOf(i);
      if (!isDir(join(p, 'src/lib')) || !existsSync(join(p, 'package.json'))) return fail('NOT_FOUND', `${p} is not a web game scaffold (no src/lib and package.json)`);
      if (!(i.kits || []).length && !(i.libs || []).length) return fail('BAD_INPUT', 'give kits and/or libs');
      let sel; try { sel = resolveSelection({ kits: i.kits || [], libs: i.libs || [] }); } catch (e) { return fail('BAD_INPUT', e.message); }
      const r = syncModules(p, sel, { prune: false });
      return ok({ project: p, added: r.added, kits: r.kits, libs: r.libs }, [`project.run {project:"${p}", task:"test"}`, 'docs.learnings {}']);
    } },
  { name: 'swarm.plan', summary: 'Generate per-agent prompts and .tracker/plan.json from a swarm manifest (swarm-plan.mjs).',
    inputSchema: obj({ project: str('project directory (default .)'), manifest: str('manifest path (default docs/swarm/SWARM.md)'), out: str('prompts directory'), phase: str('phase states, e.g. p1=active,p0=done') }), outputSchema: out,
    handler: async (i) => {
      const p = projectOf(i); const args = [join(FACT, 'swarm/bin/swarm-plan.mjs')];
      for (const [f, k] of [['--manifest', 'manifest'], ['--out', 'out'], ['--phase', 'phase']]) if (i[k]) args.push(f, i[k]);
      const r = await run('node', args, { cwd: p, env: { TRACKER_ROOT: p } });
      return r.code ? fail('FAILED', (r.stderr || r.stdout).trim()) : ok({ project: p, log: r.stdout.trim() }, [`swarm.next {project:"${p}"}`]);
    } },
  { name: 'swarm.next', summary: 'Show running/done agents and which to launch next under concurrency and model-tier caps. Never launches anything.',
    inputSchema: obj({ project: str('project directory (default .)'), cap: { type: 'integer', minimum: 1 }, fable: { type: 'integer', minimum: 0 }, opus: { type: 'integer', minimum: 0 } }), outputSchema: out,
    handler: async (i) => {
      const p = projectOf(i); if (!existsSync(join(p, '.tracker/plan.json'))) return fail('NOT_FOUND', 'no .tracker/plan.json; run swarm.plan first');
      const args = [join(FACT, 'swarm/bin/swarm-next.mjs')]; for (const k of ['cap', 'fable', 'opus']) if (i[k] !== undefined) args.push('--' + k, String(i[k]));
      const r = await run('node', args, { env: { TRACKER_ROOT: p } });
      return r.code ? fail('FAILED', r.stderr.trim()) : ok({ text: r.stdout.trim() });
    } },
  { name: 'swarm.track', summary: 'Append a progress event for an agent (start|progress|done|blocked|failed|note), or record a check.',
    inputSchema: obj({ project: str('project directory (default .)'), agent: str('agent id'), state: { enum: ['start', 'progress', 'done', 'blocked', 'failed', 'note'] }, pct: { type: 'integer', minimum: 0, maximum: 100 }, message: str('what happened') }, ['agent', 'state']), outputSchema: out,
    handler: async (i) => {
      const p = projectOf(i); const args = [join(FACT, 'swarm/bin/track.mjs'), i.agent, i.state]; if (i.pct !== undefined) args.push(String(i.pct)); args.push(i.message || '');
      const r = await run('node', args, { env: { TRACKER_ROOT: p } });
      return r.code ? fail('BAD_INPUT', r.stderr.trim()) : ok({ agent: i.agent, state: i.state, pct: i.pct ?? null });
    } },
  { name: 'swarm.status', summary: 'Read tracker events: latest state and percent per agent, plus the newest events (same data the SSE stream pushes).',
    inputSchema: obj({ project: str('project directory (default .)'), since: str('ISO time; only events after it'), limit: { type: 'integer', minimum: 1, maximum: 500 } }), outputSchema: out,
    handler: (i) => ok(readEvents(projectOf(i), i.since, i.limit || 50)) },
  { name: 'docs.learnings', summary: 'Return docs/LEARNINGS*.md (mistakes and fixes from past games), optionally one game.',
    inputSchema: obj({ game: { enum: ['factory', 'pawfall', 'catxzzon'] } }), outputSchema: out,
    handler: (i) => {
      const f = { factory: 'LEARNINGS.md', pawfall: 'LEARNINGS-PAWFALL.md', catxzzon: 'LEARNINGS-CATXZZON.md' };
      const names = i.game ? [f[i.game]] : Object.values(f);
      const docs = names.filter((n) => existsSync(join(FACT, 'docs', n))).map((n) => ({ file: `docs/${n}`, text: readFileSync(join(FACT, 'docs', n), 'utf8') }));
      return docs.length ? ok({ docs }) : fail('NOT_FOUND', 'no learnings docs');
    } },
];

// Shared by swarm.status and the HTTP SSE stream.
export function readEvents(project, since, limit = 50) {
  const dir = join(project, '.tracker/events'); const agents = {}; let all = [];
  if (existsSync(dir)) for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl'))) {
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean)) {
      let e; try { e = JSON.parse(line); } catch { continue; }
      e.agent = e.agent || f.replace(/\.jsonl$/, ''); all.push(e);
      const a = agents[e.agent] || (agents[e.agent] = { state: 'queued', pct: 0, msg: '', t: null });
      if (e.state !== 'note') { a.state = ['start', 'progress'].includes(e.state) ? 'running' : e.state; }
      if (e.pct != null) a.pct = e.pct; a.msg = e.msg; a.t = e.t;
    }
  }
  all.sort((a, b) => (a.t < b.t ? -1 : 1)); if (since) all = all.filter((e) => e.t > since);
  return { agents, events: all.slice(-limit) };
}

export function registerCore(registry) {
  for (const c of capabilities) { if (registry.register) registry.register(c); else throw new TypeError('registerCore: need a registry'); }
  return registry;
}
export { FACT };
