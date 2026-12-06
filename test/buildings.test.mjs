import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildRegistry } from '../factory-core/index.mjs';
import { RISK } from '../factory-core/risk.mjs';
import { validate as schemaValidate } from '../factory-core/schema.mjs';
import { findBlender } from '../factory-core/models/capabilities.mjs';
import { facade, validatePlacements, STYLES, CATALOGUE, meshList } from '../factory-core/buildings/index.mjs';
import { glbJson } from '../factory-core/buildings/glb.mjs';
import { storeyBase } from '../factory-core/buildings/grammar.mjs';
import { parseGLB } from '../templates/web-project/src/lib/mesh-io.js';

const SCRATCH = process.env.FACTORY_TEST_TMP || (existsSync('/datanapps/claude-tmp') ? '/datanapps/claude-tmp' : tmpdir());
const tmp = () => { const d = mkdtempSync(join(existsSync(SCRATCH) ? SCRATCH : tmpdir(), 'fbuild-')); test.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const reg = buildRegistry(), call = (n, i) => reg.call(n, i);
const schema = (n) => JSON.parse(readFileSync(new URL(`../spec/v4/schemas/${n}.schema.json`, import.meta.url), 'utf8'));
const EX = new URL('../spec/v4/examples/buildings/', import.meta.url);
const exLots = readdirSync(EX).filter((f) => f.endsWith('.lot.json')).sort().map((f) => JSON.parse(readFileSync(new URL(f, EX), 'utf8')));
const LOT = { footprint: { w: 6.5, d: 10 }, storeys: 4, style: 'georgian_terrace', seed: 12 };
const LOTS = STYLES.flatMap((style) => [[6.5, 10, 4], [8, 9, 3], [2, 4, 1], [13.5, 12, 5], [20, 6, 2]].map(([w, d, storeys], k) => ({ footprint: { w, d }, storeys, style, seed: k ? k * 31 : 'seed' })));

test('buildings.* are registered with risk classes', () => {
  const want = { 'buildings.facade': 'read', 'buildings.validate': 'read', 'buildings.kit-gen': 'exec', 'buildings.bake': 'write' };
  for (const [n, r] of Object.entries(want)) { assert.ok(reg.has(n), n); assert.equal(RISK[n], r, n); }
});

test('facade: same seed gives byte-identical JSON; another seed differs', async () => {
  for (const lot of LOTS) assert.equal(JSON.stringify(facade(lot)), JSON.stringify(facade(structuredClone(lot))));
  const a = await call('buildings.facade', { lot: LOT }), b = await call('buildings.facade', { lot: { ...LOT } });
  assert.equal(a.ok, true, JSON.stringify(a.error)); assert.equal(JSON.stringify(a.data), JSON.stringify(b.data));
  const other = facade({ ...LOT, seed: 13 }), many = new Set(Array.from({ length: 12 }, (_, s) => facade({ ...LOT, seed: s }).hash));
  assert.ok(many.size > 6, 'seeds vary the facade'); assert.match(a.data.hash, /^[0-9a-f]{8}$/); void other;
  const s = await call('buildings.facade', { lot: LOT, summary: true }); assert.equal(s.data.placements, undefined); assert.equal(s.data.hash, a.data.hash);
});

test('facade: placements are on the grid, storeys are 3.6 m then 3.2 m, output matches its schema', () => {
  const sch = schema('building-placements'), lotSch = schema('building-lot');
  for (const lot of LOTS) {
    const f = facade(lot);
    assert.deepEqual(schemaValidate(sch, f), [], `${lot.style}`); assert.deepEqual(schemaValidate(lotSch, f.lot), []);
    assert.deepEqual(f.storeyHeights, [3.6, ...Array(lot.storeys - 1).fill(3.2)]);
    assert.equal(f.wallTop, Math.round((3.6 + 3.2 * (lot.storeys - 1)) * 1e6) / 1e6);
    for (const p of f.placements) { assert.ok(Math.abs(p.x * 2 - Math.round(p.x * 2)) < 1e-9 && Math.abs(p.z * 2 - Math.round(p.z * 2)) < 1e-9, JSON.stringify(p)); assert.ok(CATALOGUE[p.module], p.module); }
    for (const p of f.placements.filter((x) => CATALOGUE[x.module].groundOnly)) assert.equal(p.y, 0, `${p.module} off the ground`);
  }
  for (const lot of exLots) assert.deepEqual(schemaValidate(lotSch, lot), [], lot.id);
});

test('facade: styles differ the way the grammar says', () => {
  const by = (style, extra = {}) => facade({ footprint: { w: 12, d: 10 }, storeys: 4, style, seed: 5, ...extra }).counts;
  assert.ok(by('georgian_terrace').area_railing > 0 && by('georgian_terrace').parapet > 0);
  assert.ok((by('early_victorian_shop').shopfront_narrow || 0) + (by('early_victorian_shop').shopfront_wide || 0) > 0 && by('early_victorian_shop').cellar_flap === 1);
  assert.ok(!by('warehouse').string_course && by('warehouse').chimney_stack_2 === 1);
  assert.ok(by('workhouse').roof_slate_mansard > 0 && by('workhouse').string_course === 24 * 2 * 3);
});

test('every style validates (grammar output and examples)', async () => {
  for (const lot of LOTS) { const f = facade(lot), v = validatePlacements(f.placements, { lot: f.lot }); assert.deepEqual(v.errors, [], `${lot.style} ${lot.footprint.w}x${lot.footprint.d}`); }
  for (const lot of exLots) { const r = await call('buildings.validate', { lot }); assert.equal(r.ok, true, `${lot.id}: ${JSON.stringify(r.error)}`); assert.equal(r.data.report.faces['0@0'].length, lot.footprint.w); }
});

test('validate catches seeded defects: overlap, off-grid, door above ground, gap, storey, unknown module, rotation', async () => {
  const f = facade(LOT), P = () => structuredClone(f.placements);
  const check = async (mut, re, withLot = true) => { const p = P(); mut(p); const r = await call('buildings.validate', { placements: p, ...(withLot ? { lot: LOT } : {}) }); assert.equal(r.ok, false, String(re)); assert.equal(r.error.code, 'BAD_INPUT'); assert.ok(r.error.details.some((e) => re.test(e)), `${re}\n${r.error.details.slice(0, 5).join('\n')}`); };
  await check((p) => p.push({ ...p[1] }), /overlaps/);
  await check((p) => { const w = p.find((x) => x.module === 'wall_window_sash' && x.y > 3); w.x += 1; }, /overlaps|gap/);
  await check((p) => { p[0].x += 0.25; }, /off the 0\.5 m grid/);
  await check((p) => { const d = p.find((x) => x.module === 'wall_door_georgian'); d.y = storeyBase(2); }, /ground-floor-only module at y=6\.8/);
  await check((p) => { p.splice(p.findIndex((x) => x.module === 'wall_window_sash'), 1); }, /gap/);
  await check((p) => { const s = p.filter((x) => x.module === 'roof_slate_slope'); p.splice(p.indexOf(s[3]), 1); }, /roof gap/);
  await check((p) => { for (const x of p) if (x.y === storeyBase(1) && CATALOGUE[x.module].layer === 'wall' && x.rotY === 0) x.y = 3.2; }, /not a storey line/);
  await check((p) => { for (let k = p.length - 1; k >= 0; k--) if (p[k].y === storeyBase(1) && CATALOGUE[p[k].module].layer === 'wall' && p[k].rotY === 0) p.splice(k, 1); }, /storey gap/, false);
  await check((p) => { p[0].module = 'wall_bogus'; }, /unknown module/);
  await check((p) => { p[0].rotY = 45; }, /rotY must be/);
  await check((p) => { const c = p.find((x) => x.module === 'cornice'); c.y += 0.4; }, /cornice at y=/);
  await check((p) => { const a = p.find((x) => x.module === 'area_steps'); p.push({ ...a, x: a.x + 0.5 }); }, /overlaps .* in plan/);
  const lot = await call('buildings.validate', { lot: { ...LOT, footprint: { w: 6.3, d: 10 } } }); assert.equal(lot.error.code, 'BAD_INPUT'); assert.match(lot.error.message, /multiple of 0\.5/);
  assert.equal((await call('buildings.facade', { lot: { ...LOT, style: 'castle' } })).error.code, 'BAD_INPUT');
  assert.equal((await call('buildings.validate', {})).error.code, 'BAD_INPUT');
});

test('kit-gen dry run writes nothing and reports the plan; a missing Blender is NOT_AVAILABLE', async () => {
  const d = tmp(), r = await call('buildings.kit-gen', { project: d, dryRun: true, style: 'georgian_terrace' });
  assert.equal(r.ok, true, JSON.stringify(r.error)); assert.equal(r.data.dryRun, true);
  assert.ok(r.data.modules.includes('area_railing') && !r.data.modules.includes('shopfront_wide'));
  assert.ok(r.data.files.includes('assets/buildings/kit.json') && r.data.files.includes('assets/buildings/kit/wall_window_sash.glb'));
  assert.equal(r.data.nodes, r.data.meshes * 4); assert.equal(existsSync(join(d, 'assets')), false);
  const none = await call('buildings.kit-gen', { project: d, blender: join(d, 'no-blender') });
  assert.equal(none.ok, false); assert.equal(none.error.code, 'NOT_AVAILABLE'); assert.ok(none.next.some((n) => /engine/.test(n)));
  const dry = await call('buildings.kit-gen', { project: d, blender: join(d, 'no-blender'), dryRun: true }); assert.equal(dry.data.available, false);
  assert.equal((await call('buildings.kit-gen', { project: d, out: '../escape', engine: 'node' })).error.code, 'BAD_INPUT');
});

const checkKit = (d, { engine }) => {
  const kit = JSON.parse(readFileSync(join(d, 'assets/buildings/kit.json'), 'utf8'));
  assert.deepEqual(schemaValidate(schema('building-kit'), kit), []);
  assert.equal(kit.engine, engine); assert.equal(Object.keys(kit.modules).length, Object.keys(CATALOGUE).length);
  for (const [m, mod] of Object.entries(kit.modules)) {
    const bytes = new Uint8Array(readFileSync(join(d, 'assets/buildings', mod.file))), mesh = parseGLB(bytes), names = new Set(glbJson(bytes).nodes.map((n) => n.name));
    assert.ok(mesh.indices.length > 0 && mesh.uvs && mesh.normals, m);
    for (const me of mod.meshes) { for (const n of [...me.nodes.lods, me.nodes.collision]) assert.ok(names.has(n), `${m}: node ${n}`); assert.equal(me.nodes.lods.length, 3); assert.ok(me.tris[0] >= me.tris[2], `${m} LOD2 is not lighter`); }
    const mats = new Set(glbJson(bytes).materials.map((x) => x.name)); for (const me of mod.meshes) for (const s of me.materials) assert.ok(mats.has(s), `${m} material ${s}`);
  }
  return kit;
};

test('kit-gen node engine: one GLB per module that parses, LOD and collision nodes, kit.json matches its schema, deterministic', async () => {
  const a = tmp(), b = tmp();
  const r = await call('buildings.kit-gen', { project: a, engine: 'node' }); assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.meshes, meshList().length);
  const kit = checkKit(a, { engine: 'node' });
  assert.deepEqual(kit.modules.wall_window_sash.meshes.map((m) => m.key), ['wall_window_sash|6over6|h360', 'wall_window_sash|6over6|h320', 'wall_window_sash|2over2|h360', 'wall_window_sash|2over2|h320']);
  assert.ok(kit.modules.wall_door_georgian.groundOnly && kit.modules.wall_door_georgian.meshes.every((m) => m.height === 3.6));
  await call('buildings.kit-gen', { project: b, engine: 'node' });
  for (const f of ['kit.json', 'kit/wall_door_georgian.glb', 'kit/roof_slate_gable.glb']) assert.equal(Buffer.compare(readFileSync(join(a, 'assets/buildings', f)), readFileSync(join(b, 'assets/buildings', f))), 0, f);
  assert.equal((await call('buildings.kit-gen', { project: a, engine: 'node' })).error.code, 'EXISTS');
  const v = await call('buildings.validate', { project: a, kitFile: 'assets/buildings/kit.json', lot: LOT }); assert.equal(v.ok, true, JSON.stringify(v.error));
});

test('kit-gen blender engine (skipped without Blender)', { timeout: 600000 }, async (t) => {
  if (!findBlender()) return t.skip('Blender not installed on this host');
  const d = tmp(), r = await call('buildings.kit-gen', { project: d });
  assert.equal(r.ok, true, JSON.stringify(r.error)); assert.match(r.data.generator, /^Blender /);
  checkKit(d, { engine: 'blender' });
});

test('bake: per-block MultiMesh manifest + instructions, byte-stable, refuses overwrite, escape and invalid input', async () => {
  const d = tmp(), d2 = tmp();
  const r = await call('buildings.bake', { project: d, lots: exLots, name: 'soho' }); assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.data.files, ['assets/buildings/baked/soho.buildings.json', 'assets/buildings/baked/soho.BAKE.md']);
  const m = JSON.parse(readFileSync(join(d, r.data.files[0]), 'utf8'));
  assert.deepEqual(m.blocks.map((b) => b.id), ['riverside', 'soho-a', 'workhouse']); assert.deepEqual(m.blocks[1].buildings, ['shop-3', 'soho-12']);
  const total = exLots.reduce((s, l) => s + facade(l).placements.length, 0); assert.equal(m.stats.instances, total); assert.equal(m.collision.length, exLots.length);
  const shop = m.blocks[1].multimeshes.find((x) => x.module === 'shopfront_narrow' || x.module === 'shopfront_wide');
  assert.ok(shop.instances.every((t) => t[0] >= 7 && t.length === 5), 'origin applied'); assert.match(shop.nodes.lods[0], /_LOD0$/);
  assert.ok(m.blocks.every((b) => b.aabb.max[1] > b.aabb.min[1]));
  assert.match(readFileSync(join(d, r.data.files[1]), 'utf8'), /MultiMesh/);
  const r2 = await call('buildings.bake', { project: d2, lots: exLots, name: 'soho' }); assert.equal(r2.data.hash, r.data.hash);
  assert.equal(Buffer.compare(readFileSync(join(d, r.data.files[0])), readFileSync(join(d2, r2.data.files[0]))), 0);
  assert.equal((await call('buildings.bake', { project: d, lots: exLots, name: 'soho' })).error.code, 'EXISTS');
  assert.equal((await call('buildings.bake', { project: d, lots: exLots, out: '../x' })).error.code, 'BAD_INPUT');
  const p = facade(LOT).placements; p.push({ ...p[0] });
  const badBake = await call('buildings.bake', { project: d, placements: p, name: 'bad' }); assert.equal(badBake.error.code, 'BAD_INPUT'); assert.equal(existsSync(join(d, 'assets/buildings/baked/bad.buildings.json')), false);
  const rot = await call('buildings.bake', { project: d, buildings: [{ id: 'r', rotY: 90, origin: [100, 0, 0], placements: facade(LOT).placements }], name: 'rot' }); assert.equal(rot.ok, true, JSON.stringify(rot.error));
  { const bb = rot.data.blocks[0].aabb; assert.ok(bb.min[0] > 89 && bb.max[0] < 102 && bb.min[2] > -7.5 && bb.max[2] < 0.6, JSON.stringify(bb)); } // rotY 90: local -Z -> world -X
  assert.equal((await call('buildings.bake', { project: d, lots: exLots, placements: p })).error.code, 'BAD_INPUT');
});
