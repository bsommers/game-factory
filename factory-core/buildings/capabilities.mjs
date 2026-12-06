// Building capabilities: buildings.facade (grammar), buildings.validate, buildings.kit-gen (Blender headless or Node GLB
// writer), buildings.bake (per-block MultiMesh manifest). Spec: spec/v4/buildings.md; docs: docs/BUILDINGS.md.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { ok, fail } from '../registry.mjs';
import { scratchDir } from '../scratch.mjs';
import { findBlender } from '../models/capabilities.mjs';
import { parseGLB } from '../../templates/web-project/src/lib/mesh-io.js';
import { CATALOGUE, GRID, STOREY, GROUND, STYLES, MATERIALS, meshList, meshKey, moduleParts, partsForLod, partsBounds, moduleSockets, styleModules, catalogueFor } from './kit.mjs';
import { facade, normalizeLot, fnv1a, q } from './grammar.mjs';
import { validatePlacements } from './validate.mjs';
import { writeKitGLB, buildMesh } from './glb.mjs';

const FACT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SCRIPT = join(FACT, 'tools/buildings/kit_gen.py');
const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const lotS = { type: 'object', description: 'building lot: {footprint:{w,d}, storeys, style, seed, id?, origin?:[x,y,z], rotY?:0|90|180|270, block?} (spec/v4/schemas/building-lot.schema.json)' };
const kitIn = {
  kit: { type: 'object', description: 'kit.json object (or its "modules" map); default: the built-in catalogue' },
  kitFile: { type: 'string', description: 'path to a kit.json (relative to project); alternative to kit' },
  project: { type: 'string', description: 'project dir (default .)' },
};
const bad = (m, code = 'BAD_INPUT', details) => Object.assign(new Error(m), { code, details });
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const rel = (root, p) => (relative(root, p) || '.').split(sep).join('/');
const wrap = (fn) => async (i) => { try { return await fn(i); } catch (e) { return fail(['NOT_FOUND', 'BAD_INPUT', 'EXISTS', 'NOT_AVAILABLE'].includes(e.code) ? e.code : 'FAILED', e.message, e.details); } };

function loadKit(i) {
  if (i.kit && i.kitFile) throw bad('pass kit or kitFile, not both');
  let k = i.kit, file = null;
  if (i.kitFile) {
    const root = resolve(i.project || '.'), abs = resolve(root, i.kitFile);
    if (!inside(root, abs)) throw bad(`kitFile must be inside the project dir (${root})`);
    if (!existsSync(abs) || !statSync(abs).isFile()) throw bad(`kit file not found: ${i.kitFile}`, 'NOT_FOUND');
    try { k = JSON.parse(readFileSync(abs, 'utf8')); } catch (e) { throw bad(`${i.kitFile}: invalid JSON (${e.message})`); }
    file = i.kitFile;
  }
  if (!k) return { cat: CATALOGUE, kit: null, file };
  const cat = k.modules && typeof k.modules === 'object' ? k.modules : k, errs = [];
  for (const [n, m] of Object.entries(cat)) {
    if (!m || typeof m !== 'object' || typeof m.layer !== 'string' || !Array.isArray(m.variants)) errs.push(`kit.modules.${n}: needs layer and variants`);
    else if (CATALOGUE[n] && m.layer !== CATALOGUE[n].layer) errs.push(`kit.modules.${n}: layer ${m.layer} differs from the catalogue (${CATALOGUE[n].layer})`);
  }
  if (errs.length) throw bad(`kit has ${errs.length} problem(s)`, 'BAD_INPUT', errs);
  return { cat, kit: k, file };
}
const runFacade = (lot, cat) => facade(lot, { kit: cat });
const vSummary = (v) => ({ errors: v.errors, warnings: v.warnings, report: v.report });

// ---------------- kit-gen ----------------
/** Plan the kit: every mesh (module x variant x height) with its LOD and collision nodes, as parts. */
export function planKit(style = 'all', lods = 3) {
  const modules = styleModules(style), meshes = meshList(modules), byModule = {};
  for (const me of meshes) {
    const parts = moduleParts(me.module, me.variant, me.height), b = partsBounds(parts);
    const lodNodes = Array.from({ length: lods }, (_, l) => ({ name: `${me.node}_LOD${l}`, parts: partsForLod(parts, l) }));
    const col = { name: `${me.node}_col-convcolonly`, parts: [{ t: 'box', a: b.min, b: b.max, m: 'brick', lod: 2 }] };
    (byModule[me.module] ||= []).push({ ...me, bounds: b, lodNodes, col });
  }
  return { modules, byModule, meshes: meshes.length };
}
function kitJson(plan, { style, lods, engine, generator }) {
  const modules = {};
  for (const m of plan.modules) {
    const c = catalogueFor([m])[m];
    modules[m] = {
      ...c, file: `kit/${m}.glb`,
      meshes: plan.byModule[m].map((me) => ({
        key: me.key, variant: me.variant, height: me.height, bounds: me.bounds,
        nodes: { lods: me.lodNodes.map((n) => n.name), collision: me.col.name },
        tris: me.lodNodes.map((n) => buildMesh(n.parts).tris),
        materials: [...new Set(me.lodNodes[0].parts.map((p) => p.m))].sort((a, b) => Object.keys(MATERIALS).indexOf(a) - Object.keys(MATERIALS).indexOf(b)),
        sockets: moduleSockets(m, me.variant, me.height),
      })),
    };
  }
  return {
    format: 'building-kit/v1', style, engine, generator, units: 'm', up: '+Y', front: '+Z', grid: GRID, storey: STOREY, groundStorey: GROUND, lods,
    uv: { metresPerUnit: GRID, rule: 'dominant-axis box projection in module space' }, materials: MATERIALS, modules,
  };
}
const runBlender = (exe, args, timeout) => new Promise((done) => execFile(exe, args, { timeout, maxBuffer: 64 * 1024 * 1024 }, (err, so, se) => done({ err, so: String(so), se: String(se) })));

// ---------------- bake ----------------
const rotP = (deg, x, z) => { const t = deg * Math.PI / 180, c = Math.round(Math.cos(t)), s = Math.round(Math.sin(t)); return [x * c + z * s, -x * s + z * c]; };
const meshHeight = (cat, p) => { const c = cat[p.module]; if (['wall', 'corner', 'attach'].includes(c.layer)) return Math.abs(p.y) < 1e-6 ? GROUND : STOREY; const v = p.variant ?? 'default'; return c.variantHeights?.[v] ?? c.heights?.[0] ?? c.height ?? 0; };
function boundsOf(cat, p, h) {
  const me = cat[p.module].meshes?.find((x) => x.key === meshKey(p.module, p.variant ?? 'default', h));
  if (me?.bounds) return me.bounds;
  return CATALOGUE[p.module] ? partsBounds(moduleParts(p.module, p.variant ?? 'default', h)) : { min: [0, 0, 0], max: [0, 0, 0] };
}
export function bake(buildings, cat, { kitPath }) {
  const blocks = new Map(), collision = [];
  buildings.forEach((b, bi) => {
    const id = b.id ?? `b${bi}`, block = String(b.block ?? 'block0'), o = b.origin || [0, 0, 0], ry = b.rotY || 0;
    if (![0, 90, 180, 270].includes(ry)) throw bad(`building ${id}: rotY must be 0, 90, 180 or 270`);
    if (!blocks.has(block)) blocks.set(block, { id: block, buildings: [], keys: new Map(), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    const B = blocks.get(block), lmin = [Infinity, Infinity, Infinity], lmax = [-Infinity, -Infinity, -Infinity];
    B.buildings.push(id);
    for (const p of b.placements) {
      const c = cat[p.module]; if (!c) throw bad(`building ${id}: unknown module ${p.module}`);
      const v = p.variant ?? 'default', h = meshHeight(cat, p), key = meshKey(p.module, v, h), [wx, wz] = rotP(ry, p.x, p.z);
      const inst = [q(o[0] + wx), q(o[1] + p.y), q(o[2] + wz), (ry + p.rotY) % 360, p.custom ?? 0];
      if (!B.keys.has(key)) B.keys.set(key, { key, module: p.module, variant: v, height: h, file: c.file ?? `kit/${p.module}.glb`, nodes: c.meshes?.find((x) => x.key === key)?.nodes ?? { lods: [0, 1, 2].map((l) => `${key.replaceAll('|', '__')}_LOD${l}`), collision: `${key.replaceAll('|', '__')}_col-convcolonly` }, instances: [] });
      B.keys.get(key).instances.push(inst);
      const bb = boundsOf(cat, p, h);
      for (const cx of [bb.min[0], bb.max[0]]) for (const cy of [bb.min[1], bb.max[1]]) for (const cz of [bb.min[2], bb.max[2]]) {
        const [lx, lz] = rotP(p.rotY, cx, cz), L = [p.x + lx, p.y + cy, p.z + lz], [gx, gz] = rotP(ry, L[0], L[2]), W = [o[0] + gx, o[1] + L[1], o[2] + gz];
        for (let k = 0; k < 3; k++) { B.min[k] = Math.min(B.min[k], W[k]); B.max[k] = Math.max(B.max[k], W[k]); }
        if (c.layer === 'wall') for (let k = 0; k < 3; k++) { lmin[k] = Math.min(lmin[k], L[k]); lmax[k] = Math.max(lmax[k], L[k]); }
      }
    }
    if (Number.isFinite(lmin[0])) {
      const cl = lmin.map((v, k) => (v + lmax[k]) / 2), [cx, cz] = rotP(ry, cl[0], cl[2]);
      collision.push({ building: id, block, center: [q(o[0] + cx), q(o[1] + cl[1]), q(o[2] + cz)], size: lmax.map((v, k) => q(v - lmin[k])), rotY: ry });
    }
  });
  const outBlocks = [...blocks.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).map((B) => {
    const multimeshes = [...B.keys.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).map((m) => ({ ...m, count: m.instances.length }));
    return { id: B.id, buildings: B.buildings, aabb: { min: B.min.map(q), max: B.max.map(q) }, instances: multimeshes.reduce((s, m) => s + m.count, 0), multimeshes };
  });
  const manifest = {
    format: 'building-bake/v1', kit: kitPath, instanceFormat: ['x', 'y', 'z', 'rotYDeg', 'custom'], lodRanges: [[0, 40], [40, 120], [120, 1000]],
    blocks: outBlocks, collision, stats: { blocks: outBlocks.length, buildings: buildings.length, instances: outBlocks.reduce((s, b) => s + b.instances, 0), multimeshes: outBlocks.reduce((s, b) => s + b.multimeshes.length, 0) },
  };
  manifest.hash = fnv1a(JSON.stringify(manifest)).toString(16).padStart(8, '0');
  return manifest;
}
function bakeDoc(name, m) {
  const rows = m.blocks.map((b) => `| ${b.id} | ${b.buildings.length} | ${b.multimeshes.length} | ${b.instances} |`).join('\n');
  return `# Building bake: ${name}

Generated by \`buildings.bake\` (hash \`${m.hash}\`). Data: \`${name}.buildings.json\` (format \`building-bake/v1\`). Kit: \`${m.kit}\`.

| Block | Buildings | MultiMeshes | Instances |
|---|---|---|---|
${rows}

## Loading it in Godot 4
One \`Node3D\` per block, so whole blocks cull together (merge per block, not per district).
For every entry in \`blocks[].multimeshes[]\`:
1. Load the module scene \`<kit dir>/<file>\` (one GLB per module) and take the mesh of node \`nodes.lods[0]\` (and \`[1]\`, \`[2]\` for the LODs).
2. Create a \`MultiMesh\` with \`transform_format = TRANSFORM_3D\`, \`use_custom_data = true\`, \`instance_count = count\`, \`mesh = <LOD mesh>\`.
3. For instance i with \`[x, y, z, rotYDeg, custom] = instances[i]\`:
   \`set_instance_transform(i, Transform3D(Basis(Vector3.UP, deg_to_rad(rotYDeg)), Vector3(x, y, z)))\` and
   \`set_instance_custom_data(i, Color(custom & 1, (custom >> 1) & 1, (custom >> 2) & 7, 0))\` (bit 0 lit window, bit 1 broken pane, bits 2-4 shop sign id).
4. One \`MultiMeshInstance3D\` per LOD, with \`visibility_range_begin/end\` from \`lodRanges\` (metres) so only one LOD draws at a time.

\`\`\`gdscript
func add_multimesh(block: Node3D, kit_dir: String, mm: Dictionary, lod: int, ranges: Array) -> void:
    var scene: Node = load(kit_dir.path_join(mm.file)).instantiate()
    var src := scene.find_child(mm.nodes.lods[min(lod, mm.nodes.lods.size() - 1)]) as MeshInstance3D
    var m := MultiMesh.new()
    m.transform_format = MultiMesh.TRANSFORM_3D
    m.use_custom_data = true
    m.mesh = src.mesh
    m.instance_count = mm.count
    for i in mm.count:
        var t: Array = mm.instances[i]
        m.set_instance_transform(i, Transform3D(Basis(Vector3.UP, deg_to_rad(t[3])), Vector3(t[0], t[1], t[2])))
        var c: int = int(t[4])
        m.set_instance_custom_data(i, Color(c & 1, (c >> 1) & 1, (c >> 2) & 7, 0))
    var inst := MultiMeshInstance3D.new()
    inst.multimesh = m
    inst.visibility_range_begin = ranges[lod][0]
    inst.visibility_range_end = ranges[lod][1]
    block.add_child(inst)
    scene.free()
\`\`\`

## Collision
\`collision[]\` has one box per building (walls only): \`center\`, \`size\`, \`rotY\` (degrees). Make a \`StaticBody3D\` with a \`BoxShape3D\`
per entry. For finer collision use the kit's \`*_col-convcolonly\` nodes (Godot builds a convex shape from them on import).

## Materials
Every module uses the slots \`brick stucco stone wood glass iron slate\`. UVs are a box projection in module space with
1 UV unit = ${GRID} m, so tiling textures line up across modules placed on the ${GRID} m grid. Brick courses do not line up across storey
lines (3.6 m ground floor, 3.2 m above); use a world-space (triplanar) brick shader if course continuity matters.
`;
}

export function registerBuildings(r) {
  r.register({ name: 'buildings.facade', summary: 'Facade grammar: turn a building lot {footprint:{w,d}, storeys, style (georgian_terrace|early_victorian_shop|warehouse|workhouse), seed} into a deterministic module placement list [{module,x,y,z,rotY,variant,custom?}] on the 0.5 m grid (ground storey 3.6 m, upper 3.2 m): walls, corners, string courses, cornice, parapet, slate roof, gables, chimneys, area railings. Same seed gives byte-identical JSON.',
    inputSchema: obj({ lot: lotS, ...kitIn, summary: { type: 'boolean', description: 'omit the placement list (counts, look and hash only)' } }, ['lot']), outputSchema: out,
    handler: wrap(async (i) => {
      const { cat } = loadKit(i), res = runFacade(i.lot, cat);
      if (i.summary) delete res.placements;
      return ok(res, ['buildings.validate {lot} (or {placements}) to check it', 'buildings.bake {lots:[...]} to merge a block into MultiMesh data']);
    }) });
  r.register({ name: 'buildings.validate', summary: 'Validate building placements: 0.5 m grid alignment, wall rows tiling every face with no gaps or overlaps (edge sockets meet), storeys stacked at 3.6/3.2 m, ground-only modules (doors, shopfronts) only on the ground floor, trims on their lines, roof covering the plan once, street furniture not overlapping. Pass placements (optionally with their lot) or just a lot to validate the grammar output.',
    inputSchema: obj({ placements: { type: 'array', items: { type: 'object' }, description: 'placement list (buildings.facade data.placements)' }, lot: lotS, ...kitIn }), outputSchema: out,
    handler: wrap(async (i) => {
      if (!i.placements && !i.lot) throw bad('pass placements, lot, or both');
      const { cat } = loadKit(i);
      let lot = null, placements = i.placements;
      if (i.lot) { const n = normalizeLot(i.lot); if (n.errors.length) throw bad(`bad lot: ${n.errors[0]}`, 'BAD_INPUT', n.errors); lot = n.lot; }
      if (!placements) placements = runFacade(i.lot, cat).placements;
      const v = validatePlacements(placements, { kit: cat, lot });
      if (v.errors.length) return { ok: false, data: vSummary(v), error: { code: 'BAD_INPUT', message: `${v.errors.length} problem(s) in the placements`, details: v.errors.slice(0, 200) }, next: ['fix the listed placements and re-run buildings.validate'] };
      return ok(vSummary(v), ['buildings.bake to merge placements per block']);
    }) });
  r.register({ name: 'buildings.kit-gen', summary: 'Generate the modular brick building kit: one GLB per module (LOD0-2 plus a convex collision box per mesh, material slots brick/stucco/stone/wood/glass/iron/slate, UVs on a 0.5 m grid) and kit.json (catalogue: bounds, sockets, LODs, materials). engine "blender" runs Blender headless (tools/buildings/kit_gen.py) and fails with NOT_AVAILABLE when Blender is missing; engine "node" writes the same geometry with the built-in GLB writer. dryRun reports the plan only.',
    inputSchema: obj({
      style: { type: 'string', enum: ['all', ...STYLES], description: 'module subset to emit (default all)' },
      out: { type: 'string', description: 'directory inside the project for kit.json and kit/*.glb (default assets/buildings)' },
      lods: { type: 'integer', minimum: 1, maximum: 3, description: 'LOD levels per mesh (default 3)' },
      engine: { type: 'string', enum: ['blender', 'node'], description: 'default blender' },
      blender: { type: 'string', description: 'blender executable; when given it must exist (default: $BLENDER, PATH, /snap/bin/blender)' },
      dryRun: { type: 'boolean' }, overwrite: { type: 'boolean' }, timeoutMs: { type: 'integer', minimum: 1000, maximum: 1800000 }, project: { type: 'string' },
    }), outputSchema: out,
    handler: wrap(async (i) => {
      const style = i.style || 'all', lods = i.lods || 3, engine = i.engine || 'blender', project = resolve(i.project || '.'), dir = resolve(project, i.out || 'assets/buildings');
      if (!inside(project, dir)) throw bad(`out must be inside the project dir (${project})`);
      const plan = planKit(style, lods), files = [...plan.modules.map((m) => join(dir, 'kit', `${m}.glb`)), join(dir, 'kit.json')];
      const exe = engine !== 'blender' ? null : i.blender ? (existsSync(i.blender) && statSync(i.blender).isFile() ? resolve(i.blender) : null) : findBlender();
      const summary = { style, lods, engine, blender: exe, modules: plan.modules, meshes: plan.meshes, nodes: plan.meshes * (lods + 1), files: files.map((f) => rel(project, f)) };
      if (i.dryRun) return ok({ ...summary, dryRun: true, available: engine === 'node' || !!exe }, [engine === 'blender' && !exe ? 'Blender not found: install it, set $BLENDER, or use engine:"node"' : 'run again without dryRun to write the kit']);
      if (engine === 'blender' && !exe) return fail('NOT_AVAILABLE', 'Blender is not installed or not found (set $BLENDER or pass blender); engine:"node" writes the same kit without it', { searched: ['$BLENDER', 'PATH', '/snap/bin/blender', '/usr/bin/blender'] }, ['buildings.kit-gen {engine:"node"}', 'models.blender-check once Blender is installed']);
      if (!i.overwrite) { const hit = files.filter((f) => existsSync(f)); if (hit.length) throw bad(`${rel(project, hit[0])} exists (pass overwrite:true)`, 'EXISTS'); }
      mkdirSync(join(dir, 'kit'), { recursive: true });
      let generator = 'game-factory buildings.kit-gen (node)';
      if (engine === 'node') {
        for (const m of plan.modules) writeFileSync(join(dir, 'kit', `${m}.glb`), writeKitGLB(plan.byModule[m].flatMap((me) => [...me.lodNodes, me.col])));
      } else {
        const tmp = mkdtempSync(join(scratchDir({ create: true }), 'fbuild-')), spec = join(tmp, 'parts.json');
        try {
          writeFileSync(spec, JSON.stringify({ grid: GRID, materials: MATERIALS, modules: plan.modules.map((m) => ({ module: m, file: join(dir, 'kit', `${m}.glb`), nodes: plan.byModule[m].flatMap((me) => [...me.lodNodes, me.col]) })) }));
          const res = await runBlender(exe, ['-b', '--factory-startup', '--python', SCRIPT, '--', spec], i.timeoutMs || 600000);
          const line = res.so.split('\n').find((l) => l.startsWith('GF_JSON '));
          if (!line) return fail('FAILED', `Blender kit generation failed: ${(res.se || res.so).trim().split('\n').slice(-4).join(' ') || res.err?.message}`);
          const j = JSON.parse(line.slice(8)); generator = `Blender ${j.blender} (tools/buildings/kit_gen.py)`;
          if (j.errors?.length) return fail('FAILED', `Blender reported ${j.errors.length} error(s)`, j.errors);
        } finally { rmSync(tmp, { recursive: true, force: true }); }
      }
      const verified = {};
      for (const m of plan.modules) { const f = join(dir, 'kit', `${m}.glb`), mesh = parseGLB(new Uint8Array(readFileSync(f))); verified[m] = { bytes: statSync(f).size, tris: mesh.indices.length / 3 }; }
      const kj = kitJson(plan, { style, lods, engine, generator });
      writeFileSync(join(dir, 'kit.json'), JSON.stringify(kj, null, 1) + '\n');
      return ok({ ...summary, generator, kit: rel(project, join(dir, 'kit.json')), verified }, [`buildings.bake {lots:[...], kitFile:"${rel(project, join(dir, 'kit.json'))}"}`, 'models.blender-check {files:[...]} for a Blender import report']);
    }) });
  r.register({ name: 'buildings.bake', summary: 'Merge building placements per block into a MultiMesh manifest for Godot: <out>/<name>.buildings.json (per block: AABB and one entry per mesh key with instance transforms [x,y,z,rotY,custom], GLB file and LOD/collision node names; one collision box per building) plus <name>.BAKE.md with loading instructions. Input: lots (run the grammar), buildings [{id,block,origin,rotY,placements}], or one placements list. Validates first; output is byte-identical for the same input.',
    inputSchema: obj({
      lots: { type: 'array', items: lotS, description: 'lots with origin/rotY/block; the grammar runs for each' },
      buildings: { type: 'array', items: { type: 'object' }, description: '[{id?, block?, origin?:[x,y,z], rotY?, placements}] in building-local space' },
      placements: { type: 'array', items: { type: 'object' }, description: 'one building at the origin' },
      ...kitIn, out: { type: 'string', description: 'directory inside the project (default assets/buildings/baked)' },
      name: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$', description: 'file stem (default district)' }, overwrite: { type: 'boolean' }, skipValidate: { type: 'boolean' },
    }), outputSchema: out,
    handler: wrap(async (i) => {
      const n = ['lots', 'buildings', 'placements'].filter((k) => i[k] !== undefined).length; if (n !== 1) throw bad('pass exactly one of lots, buildings, placements');
      const { cat, file } = loadKit(i), project = resolve(i.project || '.'), dir = resolve(project, i.out || 'assets/buildings/baked'), name = i.name || 'district';
      if (!inside(project, dir)) throw bad(`out must be inside the project dir (${project})`);
      let blds;
      if (i.lots) blds = i.lots.map((l, k) => { const f = runFacade(l, cat); return { id: l.id ?? `lot${k}`, block: l.block, origin: l.origin, rotY: l.rotY, placements: f.placements, lot: f.lot }; });
      else if (i.buildings) blds = i.buildings.map((b, k) => { if (!Array.isArray(b?.placements)) throw bad(`buildings[${k}].placements must be an array`); return b; });
      else blds = [{ id: 'b0', placements: i.placements }];
      if (!i.skipValidate) {
        const errs = [];
        blds.forEach((b, k) => { const v = validatePlacements(b.placements, { kit: cat, lot: b.lot }); for (const e of v.errors.slice(0, 20)) errs.push(`building ${b.id ?? k}: ${e}`); });
        if (errs.length) return fail('BAD_INPUT', `${errs.length} problem(s); nothing was written`, errs, ['buildings.validate each building, or pass skipValidate:true']);
      }
      const m = bake(blds, cat, { kitPath: file || 'assets/buildings/kit.json' });
      const targets = [join(dir, `${name}.buildings.json`), join(dir, `${name}.BAKE.md`)];
      if (!i.overwrite) for (const t of targets) if (existsSync(t)) throw bad(`${rel(project, t)} exists (pass overwrite:true)`, 'EXISTS');
      mkdirSync(dir, { recursive: true });
      writeFileSync(targets[0], JSON.stringify(m) + '\n'); writeFileSync(targets[1], bakeDoc(name, m));
      return ok({ hash: m.hash, stats: m.stats, blocks: m.blocks.map((b) => ({ id: b.id, buildings: b.buildings.length, multimeshes: b.multimeshes.length, instances: b.instances, aabb: b.aabb })), files: targets.map((t) => rel(project, t)) }, [`read ${rel(project, targets[1])} for the Godot MultiMesh loader`]);
    }) });
  return r;
}
