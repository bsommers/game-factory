import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRegistry } from '../factory-core/index.mjs';
import { riskOf } from '../factory-core/risk.mjs';
import * as P from '../factory-core/props/lib.mjs';
import * as A from '../templates/web-project/src/lib/gltf-anim.js';
import { buildBoxGLB } from './helpers/prop-glb.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = join(root, 'examples/baby-lewis/props.catalog.json');
const r = buildRegistry();
const call = (name, input) => r.call(name, input);
const tmp = () => mkdtempSync(join(tmpdir(), 'props-'));
let magick = true; try { execFileSync('magick', ['-version'], { stdio: 'ignore' }); } catch { magick = false; }

const entry = (id, o = {}) => ({ id, class: 'standard', district: ['soho'], source: 'meshy', method: 'text-to-3d', prompt: `a ${id}`, targetTris: 3000, texRes: 1024, realHeightM: 1, collision: 'box', status: 'planned', ...o });
const catalog = (props, o = {}) => ({ schema: 'props/v1', ...o, props });
function project(cat, text) {
  const dir = tmp(); mkdirSync(join(dir, 'assets/props'), { recursive: true });
  writeFileSync(join(dir, 'assets/props/catalog.json'), text ?? JSON.stringify(cat, null, 2) + '\n');
  return dir;
}

test('props: capabilities are registered with the agreed risk classes', () => {
  assert.deepEqual(['props.validate', 'props.plan', 'props.ingest', 'props.sheet'].map(riskOf), ['read', 'write', 'write', 'exec']);
  for (const n of ['props.validate', 'props.plan', 'props.ingest', 'props.sheet']) assert.ok(r.has(n), n);
});

test('props.validate: the seed catalogue is valid, has the full slice list (>= 60) and is all planned', async () => {
  const res = await call('props.validate', { catalog: SEED });
  assert.ok(res.ok, JSON.stringify(res.error));
  assert.ok(res.data.summary.count >= 60);
  assert.deepEqual(Object.keys(res.data.summary.byStatus), ['planned']);
  for (const d of ['soho', 'pub', 'print_shop', 'riverfront', 'clues']) assert.ok(res.data.summary.byDistrict[d] > 0, d);
});

test('props.validate: schema, duplicate ids, class budgets, concept and provenance rules', async () => {
  const cat = catalog([
    entry('a'), entry('a'),
    entry('big', { class: 'clutter', targetTris: 2000, texRes: 1024 }),
    entry('img', { method: 'image-to-3d' }),
    entry('done', { status: 'imported' }),
    entry('typo', { class: 'giant' }),
    entry('long', { prompt: 'x'.repeat(795) }),
  ], { style_suffix: 'gaslit' });
  const res = await call('props.validate', { catalog: cat });
  assert.equal(res.ok, false); assert.equal(res.error.code, 'BAD_INPUT');
  const e = res.data.errors.join('\n');
  assert.match(e, /duplicate id "a"/);
  assert.match(e, /targetTris: 2000 is over the clutter budget \(1500\)/);
  assert.match(e, /texRes: 1024 is over the clutter budget \(512\)/);
  assert.match(e, /image-to-3d needs a concept/);
  assert.match(e, /imported entry must record provenance/);
  assert.match(e, /class: must be one of hero, standard, clutter/);
  assert.match(e, /Meshy takes at most 800/);
  const good = await call('props.validate', { catalog: catalog([entry('a', { class: 'hero', targetTris: 15000, texRes: 2048 }), entry('b', { status: 'imported', provenance: { source: 'meshy' } })]) });
  assert.ok(good.ok, JSON.stringify(good.error));
});

test('props.plan: step sequence, MCP tool names and credit maths with a 30% retry allowance', async () => {
  const cat = catalog([entry('c1', { class: 'clutter', targetTris: 800, texRes: 512 }), entry('h1', { class: 'hero', targetTris: 9000, texRes: 2048, realHeightM: 2.4 }), entry('pump', { method: 'image-to-3d', concept: 'assets/concepts/pump.png' }), entry('cc', { source: 'cc0', method: 'cc0-download' }), entry('old', { status: 'rejected', notes: 'too clean' })], { style_suffix: 'Victorian', negative: 'people' });
  const dir = project(cat);
  const res = await call('props.plan', { project: dir, catalog: 'assets/props/catalog.json', maxCredits: 1000 });
  assert.ok(res.ok, JSON.stringify(res.error));
  assert.equal(res.data.batch, 'assets/props/batch-1.json');
  const b = JSON.parse(readFileSync(join(dir, res.data.batch), 'utf8'));
  assert.deepEqual(b.props.map((p) => p.id), ['h1', 'pump', 'c1'], 'hero, standard, clutter; catalogue order within a class');
  const text = b.props.find((p) => p.id === 'h1'), img = b.props.find((p) => p.id === 'pump');
  assert.deepEqual(text.steps.map((s) => s.tool), ['meshy_text_to_3d', 'meshy_text_to_3d_refine', 'meshy_remesh', 'meshy_resize', 'meshy_download_model']);
  assert.deepEqual(img.steps.map((s) => s.tool), ['meshy_image_to_3d', 'meshy_remesh', 'meshy_resize', 'meshy_download_model']);
  assert.deepEqual(text.steps.map((s) => s.credits), [20, 10, 5, 1, 0]);
  assert.deepEqual(img.steps.map((s) => s.credits), [30, 5, 1, 0]);
  assert.equal(text.prompt, 'a h1, Victorian. Avoid: people');
  assert.equal(text.steps[2].args.target_polycount, 9000);
  assert.equal(text.steps[2].args.input_task_id, '{{refine.task_id}}');
  assert.equal(img.steps[1].args.input_task_id, '{{generate.task_id}}');
  assert.equal(text.steps[3].args.resize_height, 2.4);
  assert.equal(img.steps[0].args.file_path, 'assets/concepts/pump.png');
  assert.deepEqual(b.credits, { base: 108, retry: 33, total: 141, retryAllowance: 0.3, maxCredits: 1000, aiModel: 'latest', perTool: { meshy_text_to_3d: 40, meshy_text_to_3d_refine: 20, meshy_remesh: 15, meshy_resize: 3, meshy_download_model: 0, meshy_image_to_3d: 30 } });
  assert.deepEqual(text.credits, { base: 36, withRetry: 47 });
  assert.deepEqual(res.data.skipped.map((s) => s.id), ['cc', 'old']);
  assert.match(res.data.warnings.join(), /pump: concept .* not found/);
  // the next batch gets the next number; the catalogue is untouched
  const again = await call('props.plan', { project: dir, maxCredits: 141 });
  assert.ok(again.ok); assert.equal(again.data.n, 2);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'assets/props/catalog.json'), 'utf8')), cat);
});

test('props.plan: refuses (BAD_INPUT) when the estimate with retries exceeds maxCredits; lite model is cheaper', async () => {
  const dir = project(catalog([entry('a'), entry('b'), entry('c', { district: ['river'] })]));
  const over = await call('props.plan', { project: dir, maxCredits: 140 });
  assert.equal(over.ok, false); assert.equal(over.error.code, 'BAD_INPUT');
  assert.equal(over.error.details.credits.total, 141); // 3 x 36 = 108 + ceil(32.4)
  assert.ok(!existsSync(join(dir, 'assets/props/batch-1.json')), 'nothing written on refusal');
  const lite = await call('props.plan', { project: dir, maxCredits: 140, aiModel: 'meshy-6-lite', dryRun: true });
  assert.ok(lite.ok); assert.deepEqual([lite.data.credits.base, lite.data.credits.total], [63, 82]); // 3 x (5 + 10 + 5 + 1)
  const soho = await call('props.plan', { project: dir, maxCredits: 100, district: 'soho', dryRun: true });
  assert.deepEqual(soho.data.props.map((p) => p.id), ['a', 'b']);
  const one = await call('props.plan', { project: dir, maxCredits: 100, ids: ['c'], dryRun: true });
  assert.deepEqual(one.data.props.map((p) => p.id), ['c']);
  assert.equal((await call('props.plan', { project: dir, maxCredits: 100, ids: ['nope'] })).error.code, 'NOT_FOUND');
  assert.equal((await call('props.plan', { project: dir, maxCredits: 100, district: 'mars' })).error.code, 'BAD_INPUT');
  assert.equal((await call('props.plan', { project: dir })).error.code, 'BAD_INPUT', 'maxCredits is required');
});

test('props.plan: full seed catalogue estimate', async () => {
  const res = await call('props.plan', { catalog: SEED, maxCredits: 1e6, dryRun: true });
  assert.ok(res.ok, JSON.stringify(res.error));
  assert.equal(res.data.credits.base, res.data.props.length * 36);
  assert.equal(res.data.credits.total, res.data.credits.base + Math.ceil(res.data.credits.base * 0.3));
});

test('props.plan: deterministic output for the same catalogue', async () => {
  const cat = catalog([entry('a'), entry('b', { class: 'hero', targetTris: 9000, texRes: 2048 })]);
  const [d1, d2] = [project(cat), project(cat)];
  await call('props.plan', { project: d1, maxCredits: 500 }); await call('props.plan', { project: d2, maxCredits: 500 });
  assert.equal(readFileSync(join(d1, 'assets/props/batch-1.json'), 'utf8'), readFileSync(join(d2, 'assets/props/batch-1.json'), 'utf8'));
});

// ---- ingest against a fixture meshy_output tree ----
function fixture() {
  const cat = catalog([
    entry('crate', { class: 'clutter', targetTris: 800, texRes: 128, realHeightM: 1 }),
    entry('lamp', { class: 'hero', targetTris: 9000, texRes: 2048, realHeightM: 2 }),
    entry('cup', { class: 'clutter', targetTris: 500, texRes: 512 }),
  ], { style_suffix: 'Victorian' });
  const dir = project(cat), out = join(dir, 'assets/_incoming/meshy/meshy_output');
  const folder = (name, meta, files) => { const f = join(out, name); mkdirSync(f, { recursive: true }); writeFileSync(join(f, 'metadata.json'), JSON.stringify(meta, null, 2)); for (const [n, b] of Object.entries(files)) writeFileSync(join(f, n), b); };
  // crate: matched by recorded rootTaskId; resize output (model.glb, 2 m tall, textured 256 px) must win over remeshed.glb
  folder('20261205_101500_a_crate_Victorian_aaaaaaaa', { project_name: 'a crate, Victorian', root_task_id: 'aaaaaaaa-1111', created_at: '2026-12-05T10:15:00Z', tasks: [
    { task_id: 'aaaaaaaa-1111', task_type: 'text-to-3d', stage: 'preview', status: 'SUCCEEDED', files: [], prompt: 'a crate, Victorian', created_at: '2026-12-05T10:15:00Z' },
    { task_id: 'rem-1', task_type: 'remesh', stage: 'remeshed', status: 'SUCCEEDED', files: ['remeshed.glb'], created_at: '2026-12-05T10:20:00Z' },
    { task_id: 'res-1', task_type: 'resize', stage: 'model', status: 'SUCCEEDED', files: ['model.glb'], created_at: '2026-12-05T10:21:00Z' }] },
  { 'remeshed.glb': buildBoxGLB({ size: [1, 5, 1] }), 'model.glb': buildBoxGLB({ size: [1, 2, 1], texture: 256 }) });
  // lamp: no results recorded, matched by the exact composed prompt
  folder('20261205_110000_a_lamp_Victorian_bbbbbbbb', { project_name: 'a lamp, Victorian', root_task_id: 'bbbbbbbb-2222', created_at: '2026-12-05T11:00:00Z', tasks: [
    { task_id: 'bbbbbbbb-2222', task_type: 'text-to-3d', stage: 'preview', status: 'SUCCEEDED', files: [], prompt: 'a lamp, Victorian', created_at: '2026-12-05T11:00:00Z' },
    { task_id: 'res-2', task_type: 'resize', stage: 'model', status: 'SUCCEEDED', files: ['model.glb'], created_at: '2026-12-05T11:09:00Z' }] },
  { 'model.glb': buildBoxGLB({ size: [0.4, 2, 0.4] }) });
  const batch = { schema: 'props-batch/v1', batch: 1, props: [{ id: 'crate' }, { id: 'lamp' }, { id: 'cup' }], results: { crate: { rootTaskId: 'aaaaaaaa-1111', taskIds: { resize: 'res-1' } } } };
  writeFileSync(join(dir, 'assets/props/batch-1.json'), JSON.stringify(batch, null, 2));
  return dir;
}
const ingest = (dir, o = {}) => call('props.ingest', { project: dir, dir: 'assets/_incoming/meshy', batch: 'assets/props/batch-1.json', plan: 'pro', ...o });

test('props.ingest: picks the resize GLB, scales to realHeightM, records tris/bounds/provenance, keeps formatting', async () => {
  const dir = fixture(), before = readFileSync(join(dir, 'assets/props/catalog.json'), 'utf8');
  const dry = await ingest(dir, { dryRun: true });
  assert.ok(dry.ok, JSON.stringify(dry.error)); assert.equal(dry.data.imported.length, 2);
  assert.equal(readFileSync(join(dir, 'assets/props/catalog.json'), 'utf8'), before, 'dryRun writes nothing');
  const res = await ingest(dir);
  assert.ok(res.ok, JSON.stringify(res.error));
  assert.deepEqual(res.data.imported.map((x) => [x.id, x.file, x.matchedBy]), [['crate', 'model.glb', 'id'], ['lamp', 'model.glb', 'prompt']]);
  assert.deepEqual(res.data.skipped.map((s) => s.id), ['cup']);
  const cat = JSON.parse(readFileSync(join(dir, 'assets/props/catalog.json'), 'utf8'));
  const crate = cat.props.find((p) => p.id === 'crate'), lamp = cat.props.find((p) => p.id === 'lamp');
  assert.equal(crate.status, 'imported'); assert.equal(cat.props.find((p) => p.id === 'cup').status, 'planned');
  assert.deepEqual(Object.keys(crate), [...Object.keys(entry('x')), 'provenance', 'asset'], 'key order kept, new keys appended');
  assert.equal(crate.provenance.taskId, 'res-1'); assert.equal(crate.provenance.rootTaskId, 'aaaaaaaa-1111');
  assert.equal(crate.provenance.plan, 'pro'); assert.equal(crate.provenance.licence.id, 'Meshy-paid');
  assert.equal(crate.provenance.sourceFile, '20261205_101500_a_crate_Victorian_aaaaaaaa/model.glb');
  assert.equal(crate.provenance.createdAt, '2026-12-05T10:21:00Z');
  assert.equal(crate.asset.tris, 12); assert.equal(crate.asset.height, 1); assert.equal(crate.asset.scale, 0.5);
  assert.deepEqual(crate.asset.bounds.size, [0.5, 1, 0.5]);
  assert.equal(lamp.asset.scale, 1); assert.equal(lamp.provenance.taskId, 'res-2');
  const glb = readFileSync(join(dir, crate.asset.file));
  assert.equal(A.parseAnimGLB(new Uint8Array(glb)).meshes.length, 1);
  if (magick) {
    assert.equal(crate.asset.textures.shrunk, true);
    const { json } = A.splitGLB(new Uint8Array(glb)); assert.ok(['image/jpeg', 'image/png'].includes(json.images[0].mimeType));
  } else assert.match(res.data.warnings.join(), /ImageMagick/);
  // the untouched entry and the top of the file are byte-identical
  const after = readFileSync(join(dir, 'assets/props/catalog.json'), 'utf8');
  const cupBlock = (t) => t.slice(t.indexOf('"id": "cup"') - 10);
  assert.equal(cupBlock(after), cupBlock(before));
  assert.equal(after.slice(0, before.indexOf('"id": "crate"')), before.slice(0, before.indexOf('"id": "crate"')));
  assert.ok((await call('props.validate', { project: dir })).ok);
  // re-running skips imported props
  const again = await ingest(dir);
  assert.deepEqual(again.data.skipped.filter((s) => /already imported/.test(s.reason)).map((s) => s.id), ['crate', 'lamp']);
});

test('props.ingest: deterministic (same fixture, same catalogue and GLB bytes)', async () => {
  const [d1, d2] = [fixture(), fixture()];
  await ingest(d1); await ingest(d2);
  assert.equal(readFileSync(join(d1, 'assets/props/catalog.json'), 'utf8'), readFileSync(join(d2, 'assets/props/catalog.json'), 'utf8'));
  assert.ok(readFileSync(join(d1, 'assets/props/models/crate.glb')).equals(readFileSync(join(d2, 'assets/props/models/crate.glb'))));
});

test('props.ingest: input errors', async () => {
  const dir = fixture();
  assert.equal((await ingest(dir, { dir: 'missing' })).error.code, 'NOT_FOUND');
  assert.equal((await ingest(dir, { out: '../escape' })).error.code, 'BAD_INPUT');
  assert.equal((await call('props.ingest', { project: dir, dir: 'assets/_incoming/meshy' })).error.code, 'BAD_INPUT', 'plan is required');
});

test('patchCatalogText: one-line-per-prop catalogues keep their layout', () => {
  const text = '{\n  "schema": "props/v1",\n  "props": [\n    { "id": "a", "status": "planned", "district": ["soho"] },\n    { "id": "b", "status": "planned" }\n  ]\n}\n';
  const outText = P.patchCatalogText(text, new Map([['a', { status: 'imported', provenance: { source: 'meshy', plan: 'pro' } }]]));
  assert.equal(outText, '{\n  "schema": "props/v1",\n  "props": [\n    { "id": "a", "status": "imported", "district": ["soho"], "provenance": { "source": "meshy", "plan": "pro" } },\n    { "id": "b", "status": "planned" }\n  ]\n}\n');
  assert.deepEqual(JSON.parse(outText).props[0].provenance, { source: 'meshy', plan: 'pro' });
});

test('props.sheet: skips gracefully without the preview tooling or Chrome', async () => {
  const dir = fixture(); await ingest(dir);
  const res = await call('props.sheet', { project: dir });
  assert.ok(res.ok, JSON.stringify(res.error)); assert.equal(res.data.skipped, true);
  assert.match(res.data.reason, /Chrome|glb-preview/);
  const none = await call('props.sheet', { project: project(catalog([entry('a')])) });
  assert.equal(none.data.reason, 'no imported props');
});
