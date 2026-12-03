#!/usr/bin/env node
// Zero-dep GLB inspector: nodes, meshes (vertex count + bbox), materials, images, skins, animations.
// Use it to decide whether a model can be animated by pivoting separate part meshes (no skin) or needs a rig.
// node tools/3d/glb-inspect.mjs model.glb [--json]
import fs from 'node:fs';
const [file, flag] = process.argv.slice(2);
if (!file) { console.error('usage: glb-inspect.mjs <model.glb> [--json]'); process.exit(2); }
const b = fs.readFileSync(file);
if (b.readUInt32LE(0) !== 0x46546c67) { console.error('not a GLB'); process.exit(1); }
const n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n).toString('utf8'));
const meshes = (j.meshes || []).map((m) => {
  const p = m.primitives.map((pr) => { const a = j.accessors[pr.attributes.POSITION]; return { verts: a.count, min: a.min, max: a.max, attrs: Object.keys(pr.attributes), material: j.materials?.[pr.material]?.name }; });
  return { name: m.name, primitives: p };
});
const out = { bytes: b.length, generator: j.asset?.generator, nodes: (j.nodes || []).map((x) => ({ name: x.name, mesh: x.mesh, children: x.children, t: x.translation, r: x.rotation, s: x.scale })),
  meshes, materials: (j.materials || []).map((m) => ({ name: m.name, color: m.pbrMetallicRoughness?.baseColorFactor, textured: !!m.pbrMetallicRoughness?.baseColorTexture, ext: Object.keys(m.extensions || {}) })),
  images: (j.images || []).map((i) => i.name || i.uri), skins: (j.skins || []).length, animations: (j.animations || []).map((a) => a.name) };
const all = meshes.flatMap((m) => m.primitives);
out.bbox = { min: [0, 1, 2].map((k) => Math.min(...all.map((p) => p.min[k]))), max: [0, 1, 2].map((k) => Math.max(...all.map((p) => p.max[k]))) };
if (flag === '--json') { console.log(JSON.stringify(out, null, 2)); process.exit(0); }
console.log(`${file}: ${out.bytes} bytes, ${out.nodes.length} nodes, ${meshes.length} meshes, ${out.skins} skins, ${out.animations.length} animations`);
console.log('bbox', out.bbox.min.map((v) => v.toFixed(3)).join(','), '->', out.bbox.max.map((v) => v.toFixed(3)).join(','));
for (const m of meshes) for (const p of m.primitives) console.log(`  ${m.name.padEnd(32)} ${String(p.verts).padStart(6)}v  ${p.material ?? ''}  y ${p.min[1].toFixed(3)}..${p.max[1].toFixed(3)}`);
for (const m of out.materials) console.log(`  mat ${m.name} ${m.textured ? 'textured' : ''} ${m.ext.join(' ')}`);
