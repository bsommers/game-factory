// props.* capabilities: a props/v1 catalogue (spec/v4/schemas/prop-catalog.schema.json) and its Meshy MCP batch flow.
// validate (read) -> plan (write batch-<n>.json, no network) -> an agent runs the steps through the Meshy MCP tools ->
// ingest (write: pick GLBs from meshy_output, scale, shrink textures, write status/provenance back) -> sheet (exec: previews).
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, fail } from '../registry.mjs';
import * as A from '../../templates/web-project/src/lib/gltf-anim.js';
import * as M from '../meshy/lib.mjs';
import * as P from './lib.mjs';
import * as O from './mcp-output.mjs';
import { findChrome } from '../../tools/web/find-chrome.mjs';

const FACTORY = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCHEMA_PATH = join(FACTORY, 'spec/v4/schemas/prop-catalog.schema.json');
const SHRINK_TOOL = join(FACTORY, 'tools/web/3d/glb-shrink-textures.mjs');
let schemaCache = null;
export const catalogSchema = () => (schemaCache ||= JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')));

const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const rel = (project, p) => (relative(project, p) || p).split(sep).join('/');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const bad = (m, code = 'BAD_INPUT', details) => Object.assign(new Error(m), { code, details });
const wrap = (fn) => async (i) => { try { return await fn(i); } catch (e) { return fail(['NOT_FOUND', 'BAD_INPUT', 'EXISTS', 'CONFLICT'].includes(e.code) ? e.code : 'FAILED', e.message, e.details); } };
const DEFAULT_CATALOG = 'assets/props/catalog.json';
const licenceFor = (plan) => (plan === 'free' ? { id: 'CC-BY-4.0', attribution: 'Meshy AI', commercialOk: true, requiresAttribution: true }
  : ['pro', 'studio', 'enterprise'].includes(plan) ? { id: 'Meshy-paid', attribution: null, commercialOk: true, requiresAttribution: false } : { id: 'unknown', attribution: null, commercialOk: null, requiresAttribution: null });

const catalogIn = { anyOf: [{ type: 'string' }, { type: 'object' }], description: `catalogue: a project-relative path (default ${DEFAULT_CATALOG}) or the props/v1 object itself` };
const common = { project: { type: 'string', description: 'project dir (default .)' } };

/** Load a catalogue from a path or an object. Returns {cat, text, abs, path}. */
function loadCatalog(i, { needFile = false } = {}) {
  const project = resolve(i.project || '.'), c = i.catalog ?? DEFAULT_CATALOG;
  if (typeof c === 'object') { if (needFile) throw bad('catalog must be a file path here (the catalogue is written back)'); return { cat: c, text: null, abs: null, path: null, project }; }
  const abs = resolve(project, c);
  if (!inside(project, abs)) throw bad(`catalog must be inside the project dir (${project})`);
  if (!existsSync(abs) || !statSync(abs).isFile()) throw bad(`catalog not found: ${rel(project, abs)}`, 'NOT_FOUND');
  const text = readFileSync(abs, 'utf8');
  let cat; try { cat = JSON.parse(text); } catch (e) { throw bad(`${c}: invalid JSON (${e.message})`); }
  return { cat, text, abs, path: rel(project, abs), project };
}
function checked(cat) {
  const res = P.validateCatalog(cat, catalogSchema());
  if (res.errors.length) throw bad(`${res.errors.length} problem(s) in the catalogue`, 'BAD_INPUT', res.errors);
  return res;
}
const outDir = (project, d, def) => { const abs = resolve(project, d || def); if (!inside(project, abs)) throw bad(`out must be inside the project dir (${project})`); return abs; };

let magickOk = null;
const hasMagick = () => { if (magickOk === null) { try { execFileSync('magick', ['-version'], { stdio: 'ignore' }); magickOk = true; } catch { magickOk = false; } } return magickOk; };

export function registerProps(r) {
  r.register({ name: 'props.validate', summary: 'Validate a props/v1 prop catalogue: JSON schema (spec/v4/schemas/prop-catalog.schema.json), unique ids, class budgets (hero <= 15k tris / 2048 px, standard <= 5k / 1024, clutter <= 1.5k / 512), image-to-3d entries have a concept, Meshy prompts fit 800 characters with the style suffix, and every imported entry has provenance. Returns errors, warnings and counts by class/status/source/district.',
    inputSchema: obj({ catalog: catalogIn, ...common }), outputSchema: out,
    handler: wrap(async (i) => {
      const { cat } = loadCatalog(i), res = P.validateCatalog(cat, catalogSchema());
      if (res.errors.length) return { ok: false, data: res, error: { code: 'BAD_INPUT', message: `${res.errors.length} problem(s) in the catalogue`, details: res.errors }, next: ['fix the listed paths, then re-run props.validate'] };
      const planned = (cat.props || []).filter((p) => p.status === 'planned' && p.source === 'meshy').length;
      return ok(res, planned ? [`props.plan {catalog, district, maxCredits} to batch ${planned} planned Meshy prop(s)`] : ['nothing planned for Meshy']);
    }) });

  r.register({ name: 'props.plan', summary: 'Plan a Meshy MCP batch from a props/v1 catalogue (no network): selects planned source:"meshy" entries (optionally one district or a list of ids), heroes first, and gives each an ordered list of MCP tool calls: meshy_text_to_3d (or meshy_image_to_3d when a concept is given) -> meshy_text_to_3d_refine (text only) -> meshy_remesh (target_polycount = targetTris) -> meshy_resize (resize_height = realHeightM) -> meshy_download_model. Estimates credits per step and in total with a 30% retry allowance and refuses (BAD_INPUT) when the total exceeds maxCredits. Writes <out>/batch-<n>.json (n = next free number); the catalogue is not changed.',
    inputSchema: obj({ catalog: catalogIn, district: { type: 'string' }, ids: { type: 'array', minItems: 1, items: { type: 'string' } }, maxCredits: { type: 'number', minimum: 0, description: 'refuse when the estimate (with retry allowance) is above this' },
      aiModel: { type: 'string', enum: P.AI_MODELS, description: 'Meshy model (default latest; meshy-6-lite is cheaper at 2K textures)' }, out: { type: 'string', description: 'directory for batch-<n>.json inside the project (default the catalogue\'s directory, else assets/props)' },
      dryRun: { type: 'boolean', description: 'return the batch without writing it' }, ...common }, ['maxCredits']), outputSchema: out,
    handler: wrap(async (i) => {
      const { cat, path, project } = loadCatalog(i), v = checked(cat);
      const dir = outDir(project, i.out, path ? dirname(path) : 'assets/props');
      const used = existsSync(dir) ? readdirSync(dir).map((f) => /^batch-(\d+)\.json$/.exec(f)).filter(Boolean).map((m) => Number(m[1])) : [];
      const n = used.length ? Math.max(...used) + 1 : 1;
      const { batch, skipped } = P.planBatch(cat, { district: i.district, ids: i.ids, aiModel: i.aiModel || 'latest', maxCredits: i.maxCredits, n, catalogPath: path || undefined });
      if (!batch.props.length) return fail('BAD_INPUT', `no planned Meshy props match${i.district ? ` district "${i.district}"` : ''}${i.ids ? ' the ids' : ''}`, { skipped });
      if (batch.credits.total > i.maxCredits) return fail('BAD_INPUT', `estimate ${batch.credits.total} credits (${batch.credits.base} + ${batch.credits.retry} retry allowance) is over maxCredits ${i.maxCredits}`, { credits: batch.credits, props: batch.props.length },
        ['raise maxCredits after checking meshy_check_balance, or narrow with district/ids, or use aiModel "meshy-6-lite"']);
      const missing = batch.props.filter((p) => p.concept && !existsSync(resolve(project, p.concept))).map((p) => `${p.id}: concept ${p.concept} not found`);
      const file = join(dir, `batch-${n}.json`);
      if (!i.dryRun) { mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify(batch, null, 2) + '\n'); }
      return ok({ batch: rel(project, file), n, props: batch.props.map((p) => ({ id: p.id, class: p.class, method: p.method, credits: p.credits.base })), credits: batch.credits, skipped, warnings: [...v.warnings, ...missing], dryRun: !!i.dryRun, ...(i.dryRun ? { plan: batch } : {}) },
        [`review ${rel(project, file)} (total ${batch.credits.total} credits), then run its steps through the Meshy MCP tools`, `props.ingest {catalog:"${path || DEFAULT_CATALOG}", dir:"assets/_incoming/meshy", batch:"${rel(project, file)}", plan:"<your Meshy plan>"}`]);
    }) });

  r.register({ name: 'props.ingest', summary: 'Ingest Meshy MCP downloads for a props/v1 catalogue: for each prop of the batch (or every planned/generating Meshy entry) finds its meshy_output/<folder> (results.<id>.rootTaskId or folder in the batch file, else an exact prompt match), picks the meshy_resize GLB (else remeshed > refined > model > preview), bakes the scale to realHeightM, shrinks embedded textures to texRes (ImageMagick; skipped with a warning when absent), writes <out>/<id>.glb and sets status "imported", provenance {source, taskId, plan, visibility, prompt, createdAt, licence, sourceFile, sourceSha256} and asset {file, bytes, sha256, tris, bounds, height, scale} in the catalogue, preserving its key order and formatting. plan is your Meshy plan tier (sets the licence). Deterministic; no network.',
    inputSchema: obj({ catalog: { type: 'string', description: `catalogue path inside the project (default ${DEFAULT_CATALOG})` }, dir: { type: 'string', description: 'the meshy_output/ directory or one containing it' },
      batch: { type: 'string', description: 'batch-<n>.json from props.plan (limits the props and supplies results.<id>)' }, plan: { type: 'string', enum: ['free', 'pro', 'studio', 'enterprise', 'unknown'], description: 'Meshy plan tier when the models were made' },
      visibility: { type: 'string', enum: ['public', 'private', 'unknown'] }, out: { type: 'string', description: 'GLB directory inside the project (default assets/props/models)' },
      overwrite: { type: 'boolean', description: 're-ingest props already imported' }, dryRun: { type: 'boolean', description: 'report matches without writing' }, ...common }, ['dir', 'plan']), outputSchema: out,
    handler: wrap(async (i) => {
      const { cat, text, abs, path, project } = loadCatalog({ ...i, catalog: i.catalog ?? DEFAULT_CATALOG }, { needFile: true }); checked(cat);
      const dest = outDir(project, i.out, 'assets/props/models'), root = O.outputRoot(resolve(project, i.dir));
      let batch = null;
      if (i.batch) { const b = resolve(project, i.batch); if (!inside(project, b) || !existsSync(b)) throw bad(`batch not found: ${i.batch}`, 'NOT_FOUND'); try { batch = JSON.parse(readFileSync(b, 'utf8')); } catch (e) { throw bad(`${i.batch}: invalid JSON (${e.message})`); } if (batch?.schema !== P.BATCH_SCHEMA_ID) throw bad(`${i.batch} is not a ${P.BATCH_SCHEMA_ID} file`); }
      const byId = new Map(cat.props.map((p) => [p.id, p]));
      const ids = batch ? batch.props.map((p) => p.id) : cat.props.filter((p) => p.source === 'meshy' && ['planned', 'generating'].includes(p.status)).map((p) => p.id);
      const folders = O.listFolders(root), imported = [], skipped = [], errors = [], warnings = [], changes = new Map(), claimed = new Set();
      for (const f of folders) if (f.error) errors.push({ folder: f.folder, error: f.error });
      for (const id of ids) {
        const p = byId.get(id); if (!p) { errors.push({ id, error: 'not in the catalogue' }); continue; }
        if (p.status === 'imported' && !i.overwrite) { skipped.push({ id, reason: 'already imported (pass overwrite:true)' }); continue; }
        if (p.status === 'rejected') { skipped.push({ id, reason: 'rejected' }); continue; }
        const res = batch?.results?.[id] || {}, prompt = batch?.props.find((x) => x.id === id)?.prompt || P.composePrompt(p, cat);
        if (res.folder !== undefined && !O.plainName(res.folder)) { errors.push({ id, error: 'results.folder is not a plain folder name' }); continue; }
        const hits = folders.filter((f) => !f.error && !claimed.has(f.folder)).map((f) => ({ f, how: O.matchFolder(f, { folder: res.folder, rootTaskId: res.rootTaskId, prompt }) })).filter((x) => x.how);
        if (!hits.length) { skipped.push({ id, reason: res.rootTaskId || res.folder ? 'recorded folder/task not found in meshy_output' : 'no folder matches (record results.<id>.rootTaskId in the batch)' }); continue; }
        if (hits.length > 1) warnings.push(`${id}: ${hits.length} folders match by ${hits[0].how}; using the newest`);
        hits.sort((a, b) => String(b.f.meta?.updated_at || b.f.meta?.created_at || '').localeCompare(String(a.f.meta?.updated_at || a.f.meta?.created_at || '')) || b.f.folder.localeCompare(a.f.folder));
        const f = hits[0].f, pick = O.pickGlb(root, f);
        if (pick.error) { errors.push({ id, folder: f.folder, error: pick.error }); continue; }
        claimed.add(f.folder);
        const src = new Uint8Array(readFileSync(pick.real)), srcSha = sha(src);
        let model; try { model = A.parseAnimGLB(src); } catch (e) { errors.push({ id, folder: f.folder, error: `not a readable GLB: ${e.message}` }); continue; }
        const before = M.summarize(model, src.length), k = before.height > 0 ? p.realHeightM / before.height : 1;
        const entryOut = { id, folder: f.folder, file: pick.file, stage: pick.stage, matchedBy: hits[0].how };
        if (i.dryRun) { imported.push({ ...entryOut, dryRun: true, tris: before.triangles, height: before.height }); continue; }
        let bytes = src;
        if (before.height > 0 && Math.abs(k - 1) > 0.02) { const { json, bin } = A.splitGLB(src), s = M.bakeScale(json, bin, k); bytes = A.joinGLB(s.json, s.bin); }
        mkdirSync(dest, { recursive: true });
        const target = join(dest, `${id}.glb`); writeFileSync(target, bytes);
        const images = (A.splitGLB(bytes).json.images || []).length; let textures = { images, maxSide: p.texRes, shrunk: false };
        if (images) {
          if (!hasMagick()) warnings.push(`${id}: ImageMagick (magick) not found; textures left at their original size`);
          else { const tmp = `${target}.tmp.glb`; try { execFileSync(process.execPath, [SHRINK_TOOL, target, tmp, '--max', String(p.texRes)], { stdio: 'ignore' }); renameSync(tmp, target); bytes = new Uint8Array(readFileSync(target)); textures.shrunk = true; } catch (e) { warnings.push(`${id}: texture shrink failed (${e.message.split('\n')[0]}); textures left as they were`); } }
        }
        const after = M.summarize(A.parseAnimGLB(bytes), bytes.length), budget = P.CLASS_BUDGETS[p.class];
        if (after.triangles > budget.maxTris) warnings.push(`${id}: ${after.triangles} triangles is over the ${p.class} budget (${budget.maxTris}); remesh lower`);
        const provenance = { source: 'meshy', tool: 'meshy-mcp', taskId: String(res.taskIds?.resize || pick.taskId || f.meta?.root_task_id || 'unknown'), rootTaskId: String(res.rootTaskId || f.meta?.root_task_id || 'unknown'),
          plan: i.plan, visibility: i.visibility || 'unknown', prompt: pick.prompt || f.meta?.project_name || prompt, ...(typeof pick.createdAt === 'string' ? { createdAt: pick.createdAt } : {}),
          licence: licenceFor(i.plan), sourceFile: `${f.folder}/${pick.file}`, sourceSha256: srcSha };
        const asset = { file: rel(project, target), bytes: bytes.length, sha256: sha(bytes), tris: after.triangles, height: after.height, scale: M.r4(k), bounds: after.bounds, textures };
        changes.set(id, { status: 'imported', provenance, asset });
        imported.push({ ...entryOut, path: asset.file, tris: asset.tris, height: asset.height, scale: asset.scale });
      }
      if (changes.size) writeFileSync(abs, P.patchCatalogText(text, changes));
      const next = [];
      if (imported.length && !i.dryRun) next.push(`props.validate {catalog:"${path}"}`, `props.sheet {catalog:"${path}"} for a contact sheet`);
      if (skipped.some((s) => /no folder matches/.test(s.reason))) next.push('record results.<id>.rootTaskId in the batch file for image-to-3d props (their folders have no prompt)');
      return ok({ catalog: path, dir: rel(project, root), out: rel(project, dest), dryRun: !!i.dryRun, imported, skipped, errors, warnings }, next);
    }) });

  r.register({ name: 'props.sheet', summary: 'Render a contact sheet of the imported props of a props/v1 catalogue: one preview PNG per GLB via the project\'s tools/3d/glb-preview.mjs (headless Chrome, vendored three.js), an index.html grid with id, class, tris and height, and sheet.png when ImageMagick is present. Skips gracefully (ok, skipped:true, reason) when Chrome or the preview tooling is absent.',
    inputSchema: obj({ catalog: catalogIn, dir: { type: 'string', description: 'directory of the prop GLBs (default: each entry\'s asset.file)' }, out: { type: 'string', description: 'output directory inside the project (default assets/props/sheet)' },
      ids: { type: 'array', items: { type: 'string' } }, size: { type: 'string', pattern: '^\\d+x\\d+$', description: 'preview size (default 384x384)' }, yaw: { type: 'number' }, columns: { type: 'integer', minimum: 1, maximum: 16 }, ...common }), outputSchema: out,
    handler: wrap(async (i) => {
      const { cat, project } = loadCatalog(i), dest = outDir(project, i.out, 'assets/props/sheet');
      const props = (cat.props || []).filter((p) => p.status === 'imported' && (!i.ids || i.ids.includes(p.id)));
      const items = props.map((p) => ({ p, glb: resolve(project, i.dir ? join(i.dir, `${p.id}.glb`) : p.asset?.file || join('assets/props/models', `${p.id}.glb`)) }));
      const missing = items.filter((x) => !existsSync(x.glb) || !inside(project, x.glb)).map((x) => x.p.id), todo = items.filter((x) => !missing.includes(x.p.id));
      if (!todo.length) return ok({ skipped: true, reason: props.length ? 'no imported prop has its GLB on disk' : 'no imported props', missing, rendered: [] }, ['props.ingest first']);
      const chrome = findChrome();
      if (!chrome) return ok({ skipped: true, reason: 'Chrome/Chromium not found (set CHROME=/path/to/chrome)', missing, rendered: [] }, ['install Chrome or set CHROME, then re-run props.sheet']);
      const tool = join(project, 'tools/3d/glb-preview.mjs');
      if (!existsSync(tool) || !existsSync(join(project, 'tools/shot.mjs')) || !existsSync(join(project, 'vendor/three'))) return ok({ skipped: true, reason: 'the project has no tools/3d/glb-preview.mjs + tools/shot.mjs + vendor/three (scaffold a web project or copy tools/web from the factory)', missing, rendered: [] }, ['render previews from a web project that has the 3D tools']);
      mkdirSync(dest, { recursive: true });
      const rendered = [], failed = [];
      for (const { p, glb } of todo) {
        const r2 = spawnSync(process.execPath, [tool, glb, '--outdir', dest, '--size', i.size || '384x384', '--yaw', String(i.yaw ?? 35)], { cwd: project, encoding: 'utf8', env: { ...process.env, CHROME: chrome }, timeout: 120000 });
        const png = join(dest, `${basename(glb, '.glb')}.png`);
        if (r2.status === 0 && existsSync(png)) rendered.push({ id: p.id, png: rel(project, png) }); else failed.push({ id: p.id, error: (r2.stdout + r2.stderr).slice(-300) });
      }
      const cols = i.columns || 6, esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      const cells = rendered.map((x) => { const p = props.find((q) => q.id === x.id); return `<figure><img src="${esc(basename(x.png))}" alt="${esc(x.id)}"><figcaption>${esc(x.id)} &middot; ${esc(p.class)} &middot; ${p.asset?.tris ?? '?'} tris &middot; ${p.asset?.height ?? p.realHeightM} m</figcaption></figure>`; });
      writeFileSync(join(dest, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Props contact sheet</title><style>body{font:13px sans-serif;background:#222;color:#ddd}main{display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px}img{width:100%}figure{margin:0}</style><main>\n${cells.join('\n')}\n</main>\n`);
      let sheet = null;
      if (rendered.length && hasMagick()) { try { execFileSync('magick', ['montage', ...rendered.map((x) => resolve(project, x.png)), '-tile', `${cols}x`, '-geometry', '+4+4', '-background', '#222222', join(dest, 'sheet.png')], { stdio: 'ignore' }); sheet = rel(project, join(dest, 'sheet.png')); } catch { /* html sheet is enough */ } }
      return ok({ skipped: false, rendered, failed, missing, html: rel(project, join(dest, 'index.html')), sheet }, failed.length ? ['check failed previews (vendor/three and GPU flags)'] : ['review the sheet; set rejects back to status "planned" with notes']);
    }) });
}
