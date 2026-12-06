// Minimal reader for the Meshy MCP server's output tree (meshy_output/<folder>/{metadata.json, <stage>.glb}), used by props.ingest.
// DUPLICATION NOTE: meshy.mcp-intake (factory-core/meshy/mcp-capabilities.mjs, branch feat/meshy-mcp-intake) has the same safety
// rules (symlinks may not escape the dir, metadata <= 1 MB, GLB <= 200 MB, plain file names). It imports into the animated-model
// manifest under folder-derived ids, while props need catalogue ids and a resize-first pick, so this file keeps its own copy.
// Once both are on main, move the shared parts (readMeta, safeReal, plainName, the limits) into one module.
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, relative } from 'node:path';

export const MAX_GLB_BYTES = 200 * 1024 * 1024;
export const MAX_META_BYTES = 1024 * 1024;
// Preference when a folder holds several GLBs: the meshy_resize output (stage "model" in a chained folder) first, then by stage.
export const STAGE_ORDER = ['remeshed', 'refined', 'model', 'preview'];

const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
export const plainName = (f) => typeof f === 'string' && f.length > 0 && f.length < 256 && !/[\\/\0]/.test(f) && f !== '.' && f !== '..';
function safeReal(root, p) { try { const r = realpathSync(p); return inside(root, r) ? r : null; } catch { return null; } }

/** Resolve <dir> or <dir>/meshy_output to a real directory. Throws NOT_FOUND. */
export function outputRoot(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw Object.assign(new Error(`not a directory: ${dir}`), { code: 'NOT_FOUND' });
  const root = basename(dir) !== 'meshy_output' && existsSync(join(dir, 'meshy_output')) ? join(dir, 'meshy_output') : dir;
  return realpathSync(root);
}

/** List project folders: [{folder, abs, meta, error?}] sorted by name. Symlinked folders that escape root are reported as errors. */
export function listFolders(root) {
  const out = [];
  for (const d of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = join(root, d.name);
    if (d.isSymbolicLink()) { if (!safeReal(root, abs)) { out.push({ folder: d.name, abs, meta: null, error: 'symlink escapes dir' }); continue; } if (!statSync(abs).isDirectory()) continue; }
    else if (!d.isDirectory()) continue;
    const mp = join(abs, 'metadata.json');
    if (!existsSync(mp)) { out.push({ folder: d.name, abs, meta: null }); continue; }
    const real = safeReal(root, mp);
    if (!real) { out.push({ folder: d.name, abs, meta: null, error: 'metadata.json escapes dir' }); continue; }
    const st = statSync(real);
    if (!st.isFile() || st.size > MAX_META_BYTES) { out.push({ folder: d.name, abs, meta: null, error: `metadata.json is not a regular file under ${MAX_META_BYTES} bytes` }); continue; }
    try { const meta = JSON.parse(readFileSync(real, 'utf8')); out.push({ folder: d.name, abs, meta: meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : null }); }
    catch (e) { out.push({ folder: d.name, abs, meta: null, error: `metadata.json is not valid JSON (${e.message})` }); }
  }
  return out;
}

const tasksOf = (meta) => (Array.isArray(meta?.tasks) ? meta.tasks.filter((t) => t && typeof t === 'object' && (!t.status || t.status === 'SUCCEEDED')) : []);

/** Does this folder belong to the prop? By recorded folder name or root task id, else by exact prompt. Returns 'id' | 'prompt' | null. */
export function matchFolder(f, { folder, rootTaskId, prompt }) {
  if (folder && f.folder === folder) return 'id';
  if (rootTaskId && (f.meta?.root_task_id === rootTaskId || f.folder.endsWith(`_${String(rootTaskId).slice(0, 8)}`))) return 'id';
  if (!folder && !rootTaskId && prompt && (f.meta?.project_name === prompt || tasksOf(f.meta).some((t) => t.prompt === prompt))) return 'prompt';
  return null;
}

/** Best GLB of a folder: {file, real, bytes, taskId, taskType, stage, createdAt} or {error}. */
export function pickGlb(root, f) {
  const byFile = new Map();
  for (const t of tasksOf(f.meta)) for (const file of Array.isArray(t.files) ? t.files : []) {
    if (!plainName(file) || !/\.glb$/i.test(file)) continue;
    const prev = byFile.get(file);
    if (!prev || String(t.created_at || '') >= String(prev.createdAt || '')) byFile.set(file, { file, taskId: t.task_id, taskType: t.task_type, stage: t.stage || file.replace(/\.glb$/i, ''), createdAt: t.created_at, prompt: t.prompt });
  }
  let names = []; try { names = readdirSync(f.abs); } catch { /* unreadable */ }
  for (const file of names) if (/\.glb$/i.test(file) && !byFile.has(file)) byFile.set(file, { file, taskId: f.meta?.root_task_id, stage: file.replace(/\.glb$/i, '') });
  const rank = (c) => (c.taskType === 'resize' ? -1 : (STAGE_ORDER.indexOf(c.stage) + 1 || 99));
  const list = [...byFile.values()].filter((c) => names.includes(c.file)).sort((a, b) => rank(a) - rank(b) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || a.file.localeCompare(b.file));
  for (const c of list) {
    const p = join(f.abs, c.file), real = safeReal(root, p);
    if (!real) return { error: `${c.file}: symlink escapes dir` };
    let st; try { st = statSync(real); lstatSync(p); } catch { continue; }
    if (!st.isFile()) continue;
    if (st.size > MAX_GLB_BYTES) return { error: `${c.file}: ${st.size} bytes is over the 200 MB limit` };
    return { ...c, real, bytes: st.size };
  }
  return { error: 'no GLB in folder' };
}
