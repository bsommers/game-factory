// meshy.mcp-intake / meshy.mcp-doctor: offline bridge to the Meshy MCP server's output tree and local setup.
// intake reads <dir>/meshy_output/<project folder>/{metadata.json, <stage>.glb} and hands the best GLB per folder to meshy.import.
// doctor checks the key file, wrapper and Claude settings WITHOUT returning or logging the key. No network.
import { accessSync, constants, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { ok, fail } from '../registry.mjs';

const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const rel = (project, p) => (relative(project, p) || p).split(sep).join('/');
const sha = (b) => createHash('sha256').update(b).digest('hex');

export const STAGES = ['animated', 'rigged', 'remeshed', 'retextured', 'refined', 'model', 'preview'];
export const MAX_GLB_BYTES = 200 * 1024 * 1024;
const MAX_META_BYTES = 1024 * 1024;
const plainName = (f) => typeof f === 'string' && f.length > 0 && f.length < 256 && !/[\\/\0]/.test(f) && f !== '.' && f !== '..';
const idFor = (folder) => (folder.replace(/^\d{8}_\d{6}_/, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'meshy_model');
const expandHome = (p) => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

// Real path of p if it stays inside root (after following symlinks), else null.
function safeReal(root, p) { try { const r = realpathSync(p); return inside(root, r) ? r : null; } catch { return null; } }

function readMeta(root, folderAbs) {
  const p = join(folderAbs, 'metadata.json');
  if (!existsSync(p)) return { meta: null };
  const real = safeReal(root, p); if (!real) throw new Error('metadata.json is a symlink that escapes dir');
  const st = statSync(real); if (!st.isFile()) throw new Error('metadata.json is not a regular file');
  if (st.size > MAX_META_BYTES) throw new Error(`metadata.json is larger than ${MAX_META_BYTES} bytes`);
  let meta; try { meta = JSON.parse(readFileSync(real, 'utf8')); } catch (e) { throw new Error(`metadata.json is not valid JSON (${e.message})`); }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error('metadata.json is not an object');
  return { meta };
}

// Candidate GLBs of one folder, best first: stage order (default STAGES or `include`), then newest task.
function candidates(folderAbs, meta, order) {
  const byFile = new Map(), bad = [];
  const tasks = Array.isArray(meta?.tasks) ? meta.tasks : [];
  for (const t of tasks) {
    if (!t || typeof t !== 'object' || (t.status && t.status !== 'SUCCEEDED')) continue;
    for (const f of Array.isArray(t.files) ? t.files : []) {
      if (typeof f !== 'string' || !f.toLowerCase().endsWith('.glb')) continue;
      if (!plainName(f)) { bad.push(f); continue; }
      const stage = typeof t.stage === 'string' ? t.stage : f.replace(/\.glb$/i, '');
      const prev = byFile.get(f);
      if (!prev || String(t.created_at || '') >= String(prev.createdAt || '')) byFile.set(f, { file: f, stage, jobId: t.task_id, prompt: t.prompt, createdAt: t.created_at });
    }
  }
  // GLBs on disk that metadata does not list: stage from the file name (<stage>.glb).
  let names = []; try { names = readdirSync(folderAbs); } catch { /* unreadable: no candidates */ }
  for (const f of names) if (/\.glb$/i.test(f) && !byFile.has(f)) byFile.set(f, { file: f, stage: f.replace(/\.glb$/i, ''), jobId: meta?.root_task_id, prompt: undefined, createdAt: undefined });
  const rank = (s) => { const k = order.indexOf(s); return k < 0 ? Infinity : k; };
  const list = [...byFile.values()].filter((c) => rank(c.stage) !== Infinity)
    .sort((a, b) => rank(a.stage) - rank(b.stage) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || a.file.localeCompare(b.file));
  return { list, bad };
}

function importedShas(project, outDir) {
  const p = join(resolve(project, outDir), 'manifest.json'), m = new Map();
  if (!existsSync(p)) return m;
  let models = []; try { models = JSON.parse(readFileSync(p, 'utf8')).models || []; } catch { /* unreadable manifest: import rewrites it */ }
  // Match the source bytes (provenance.sourceSha256) or the stored file itself (sha256, when copied unchanged).
  for (const e of models) for (const h of [e?.provenance?.sourceSha256, e?.sha256]) if (typeof h === 'string' && !m.has(h)) m.set(h, e.id);
  return m;
}

// Credit-spending tools of @meshy-ai/meshy-mcp-server (0.6.x). Read-only ones (list_*, get_task_status,
// check_balance, download_model, cancel_task) are not listed.
export const SPENDING_TOOLS = ['text_to_3d', 'text_to_3d_refine', 'image_to_3d', 'multi_image_to_3d', 'text_to_image', 'image_to_image', 'remesh', 'retexture', 'rig', 'animate', 'text_to_motion', 'creative_lab', 'convert', 'resize', 'uv_unwrap', 'repair_printability', 'process_multicolor', 'auto_split'].map((t) => `meshy_${t}`);
const KEY_LINE = /^MESHY_API_KEY=msy_[A-Za-z0-9_-]{16,}$/;
const MAX_KEY_FILE = 4096;

export function doctorChecks({ keyFile, wrapper, settings } = {}) {
  const checks = [], add = (id, status, detail) => checks.push({ id, status, detail });
  const kf = resolve(expandHome(keyFile || '~/.meshy-api-key.env'));
  const shown = keyFile || '~/.meshy-api-key.env';
  let st = null; try { st = lstatSync(kf); } catch { /* missing */ }
  if (!st) add('key-file', 'fail', `${shown} not found; create it with one line MESHY_API_KEY=msy_... and chmod 600`);
  else if (st.isSymbolicLink()) add('key-file', 'fail', `${shown} is a symlink; replace it with a regular file`);
  else if (!st.isFile()) add('key-file', 'fail', `${shown} is not a regular file`);
  else {
    add('key-file', 'pass', `${shown} is a regular file`);
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    if (uid === null) add('key-owner', 'warn', 'cannot check the owner on this platform');
    else add('key-owner', st.uid === uid ? 'pass' : 'fail', st.uid === uid ? 'owned by the current user' : `owned by uid ${st.uid}, not the current user (${uid})`);
    const mode = st.mode & 0o777;
    if (process.platform === 'win32') add('key-mode', 'warn', 'POSIX file modes do not exist on Windows; protect the file with NTFS ACLs');
    else add('key-mode', mode === 0o600 || mode === 0o400 ? 'pass' : 'fail', mode === 0o600 || mode === 0o400 ? `mode ${mode.toString(8)}` : `mode ${mode.toString(8)}; run chmod 600 ${shown}`);
    if (st.size > MAX_KEY_FILE) add('key-format', 'fail', `file is ${st.size} bytes; expected one short line`);
    else {
      // The content is only tested, never copied into a detail.
      let text = ''; try { text = readFileSync(kf, 'utf8'); } catch { add('key-format', 'fail', 'could not read the file'); }
      if (text || st.size === 0) {
        const lines = text.split('\n'); if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
        if (text.includes('\r')) add('key-format', 'fail', 'CRLF line endings; save with LF');
        else if (lines.length !== 1 || !lines[0]) add('key-format', 'fail', `${lines.filter(Boolean).length} non-empty line(s), ${lines.length} total; expected exactly one line MESHY_API_KEY=msy_...`);
        else if (!lines[0].startsWith('MESHY_API_KEY=')) add('key-format', 'fail', 'the line does not start with MESHY_API_KEY=');
        else if (!lines[0].startsWith('MESHY_API_KEY=msy_')) add('key-format', 'fail', 'the key does not start with the msy_ prefix');
        else if (!KEY_LINE.test(lines[0])) add('key-format', 'fail', 'the key has unexpected characters or is shorter than 16 characters after msy_');
        else add('key-format', 'pass', 'one line MESHY_API_KEY=msy_<redacted>');
      }
    }
  }
  const wf = resolve(expandHome(wrapper || '~/src/fun/meshy-mcps/bin/meshy-mcp.sh')), wshown = wrapper || '~/src/fun/meshy-mcps/bin/meshy-mcp.sh';
  let ws = null; try { ws = statSync(wf); } catch { /* missing */ }
  if (!ws || !ws.isFile()) add('wrapper', 'fail', `${wshown} not found (the MCP launcher that loads the key file)`);
  else if (process.platform === 'win32') add('wrapper', 'warn', `${wshown} exists; the executable bit does not apply on Windows`);
  else { let x = true; try { accessSync(wf, constants.X_OK); } catch { x = false; } add('wrapper', x ? 'pass' : 'fail', x ? `${wshown} is executable` : `${wshown} is not executable; chmod +x it`); }
  if (settings) {
    const sf = resolve(expandHome(settings)); let s = null;
    try { s = JSON.parse(readFileSync(sf, 'utf8')); } catch (e) { add('settings', 'fail', `${settings}: ${existsSync(sf) ? 'not valid JSON' : 'not found'}`); }
    if (s) {
      const perm = s.permissions || {}, arr = (k) => (Array.isArray(perm[k]) ? perm[k].filter((x) => typeof x === 'string') : []);
      const ask = arr('ask'), deny = arr('deny'), allow = arr('allow');
      const covers = (list, tool) => list.some((r) => r === `mcp__meshy__${tool}` || r === 'mcp__meshy__*' || r === 'mcp__meshy');
      const open = SPENDING_TOOLS.filter((t) => !covers(ask, t) && !covers(deny, t));
      const allowed = SPENDING_TOOLS.filter((t) => covers(allow, t) && !covers(deny, t));
      if (allowed.length) add('settings-spend', 'fail', `credit-spending tools in permissions.allow: ${allowed.join(', ')}; move them to ask or deny`);
      else add('settings-spend', open.length ? 'fail' : 'pass', open.length ? `credit-spending tools not under permissions.ask or deny: ${open.join(', ')}` : 'every credit-spending meshy tool is under ask or deny');
      const kb = basename(kf), readDeny = deny.some((r) => { const m = /^Read\((.+)\)$/.exec(r); return m && (m[1].endsWith(`/${kb}`) || m[1] === kb || m[1].endsWith(`**/${kb}`)); });
      add('settings-key-read', readDeny ? 'pass' : 'fail', readDeny ? `permissions.deny blocks Read of ${kb}` : `add "Read(~/${kb})" to permissions.deny`);
    }
  }
  return { ok: !checks.some((c) => c.status === 'fail'), checks };
}

export function registerMeshyMcp(r) {
  r.register({ name: 'meshy.mcp-intake', summary: 'Import models from a Meshy MCP server output tree (meshy_output/<folder>/metadata.json + <stage>.glb): per folder picks the best GLB by stage (animated > rigged > remeshed > retextured > refined > model > preview, or the include order) and runs meshy.import with provenance {source:"meshy-mcp", plan, visibility, jobId, prompt, sourceFile, sourceSha256}. plan is required (MCP metadata does not record it). Skips files already imported (sha256), symlinks escaping dir and files over 200 MB. dryRun lists the plan without writing. No network.',
    inputSchema: obj({ dir: { type: 'string', description: 'the meshy_output/ directory, or a directory containing it' }, out: { type: 'string', description: 'models dir inside the project (default assets/models)' },
      plan: { type: 'string', enum: ['free', 'pro', 'studio', 'enterprise', 'unknown'], description: 'your Meshy plan when the models were made (sets the licence)' }, visibility: { type: 'string', enum: ['public', 'private', 'unknown'] },
      include: { type: 'array', minItems: 1, items: { type: 'string', enum: STAGES }, description: 'stages to consider, in preference order (default all, animated first)' },
      dryRun: { type: 'boolean' }, overwrite: { type: 'boolean', description: 'replace a model id whose file changed' }, project: { type: 'string' } }, ['dir', 'plan']), outputSchema: out,
    handler: async (i) => {
      const project = resolve(i.project || '.'), outDir = i.out || 'assets/models';
      if (!inside(project, resolve(project, outDir))) return fail('BAD_INPUT', `out must be inside the project dir (${project})`);
      let root = resolve(project, i.dir);
      if (!existsSync(root) || !statSync(root).isDirectory()) return fail('NOT_FOUND', `not a directory: ${root}`);
      if (basename(root) !== 'meshy_output' && existsSync(join(root, 'meshy_output'))) root = join(root, 'meshy_output');
      root = realpathSync(root);
      const order = i.include || STAGES, seen = importedShas(project, outDir), imported = [], skipped = [], errors = [];
      const imp = r.get('meshy.import'); if (!imp) return fail('FAILED', 'meshy.import is not registered');
      const entries = readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const d of entries) {
        const folder = d.name, abs = join(root, folder);
        if (d.isSymbolicLink()) { if (!safeReal(root, abs)) { skipped.push({ folder, reason: 'symlink escapes dir' }); continue; } if (!statSync(abs).isDirectory()) continue; }
        else if (!d.isDirectory()) continue;
        let meta; try { ({ meta } = readMeta(root, abs)); } catch (e) { errors.push({ folder, error: e.message }); continue; }
        const { list, bad } = candidates(abs, meta, order);
        for (const f of bad) skipped.push({ folder, reason: `unsafe file name in metadata: ${JSON.stringify(f).slice(0, 80)}` });
        let pick = null;
        for (const c of list) {
          const p = join(abs, c.file); let lst; try { lst = lstatSync(p); } catch { continue; }
          const real = safeReal(root, p);
          if (!real) { skipped.push({ folder, reason: `${c.file}: symlink escapes dir` }); continue; }
          const st = statSync(real); if (!st.isFile()) { skipped.push({ folder, reason: `${c.file}: not a regular file` }); continue; }
          if (st.size > MAX_GLB_BYTES) { skipped.push({ folder, reason: `${c.file}: ${st.size} bytes is over the 200 MB limit` }); continue; }
          pick = { ...c, real, symlink: lst.isSymbolicLink() }; break;
        }
        if (!pick) { if (!list.length) skipped.push({ folder, reason: i.include ? `no GLB for stages ${order.join(', ')}` : 'no GLB' }); continue; }
        const bytes = readFileSync(pick.real), hash = sha(bytes), id = idFor(folder), sourceFile = `${folder}/${pick.file}`;
        if (seen.has(hash)) { skipped.push({ folder, reason: `already imported as ${seen.get(hash)} (sha256 match)` }); continue; }
        const provenance = { source: 'meshy-mcp', plan: i.plan, visibility: i.visibility || 'unknown', jobId: String(pick.jobId || meta?.root_task_id || 'unknown'), sourceFile,
          ...(typeof (pick.prompt ?? meta?.project_name) === 'string' && (pick.prompt ?? meta?.project_name) ? { prompt: pick.prompt ?? meta.project_name } : {}),
          ...(typeof pick.createdAt === 'string' ? { createdAt: pick.createdAt } : {}) };
        const plan = { folder, file: pick.file, stage: pick.stage, id, jobId: provenance.jobId, sourceSha256: hash };
        if (i.dryRun) { imported.push({ ...plan, dryRun: true }); seen.set(hash, id); continue; }
        const res = await imp.handler({ input: pick.real, id, out: outDir, project, provenance, ...(i.overwrite ? { overwrite: true } : {}) });
        if (!res.ok) { errors.push({ folder, file: pick.file, error: res.error?.message || 'import failed', code: res.error?.code }); continue; }
        seen.set(hash, id);
        imported.push({ ...plan, path: res.data.path, warnings: res.data.warnings });
      }
      const next = imported.filter((x) => x.path).map((x) => `meshy.verify {input:"${x.path}"}`);
      if (i.dryRun && imported.length) next.push('run again without dryRun to import');
      if (errors.length) next.push('fix the folders in errors, then run meshy.mcp-intake again (already imported files are skipped)');
      return ok({ dir: rel(project, root), out: outDir, dryRun: !!i.dryRun, imported, skipped, errors }, next);
    } });

  r.register({ name: 'meshy.mcp-doctor', summary: 'Check the local Meshy MCP setup without ever returning or logging the key: key file (default ~/.meshy-api-key.env) is a regular non-symlink file owned by you, mode 600/400, exactly one line MESHY_API_KEY=msy_...; the wrapper script exists and is executable; optionally a Claude settings file keeps credit-spending meshy tools under permissions.ask/deny and denies Read of the key file. Returns {ok, checks[{id,status,detail}]}.',
    inputSchema: obj({ keyFile: { type: 'string', description: 'default ~/.meshy-api-key.env' }, wrapper: { type: 'string', description: 'MCP launcher script (default ~/src/fun/meshy-mcps/bin/meshy-mcp.sh)' }, settings: { type: 'string', description: 'Claude settings JSON to check (optional)' } }), outputSchema: out,
    handler: async (i) => {
      const res = doctorChecks(i), next = res.checks.filter((c) => c.status === 'fail').map((c) => `fix: ${c.id}: ${c.detail}`);
      if (res.ok) next.push('meshy.mcp-intake {dir:"<game>/assets/_incoming/meshy", plan:"<your plan>", dryRun:true}');
      return ok(res, next);
    } });
}
