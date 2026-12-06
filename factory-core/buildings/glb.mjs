// Parts -> flat-shaded meshes with 0.5 m grid UVs, and a small multi-node GLB writer (one node per mesh, one primitive per
// material slot). Used by the Node engine of buildings.kit-gen; the Blender engine builds the same parts in bpy.
// Coordinates are written as-is: metres, Y up (glTF space). Deterministic: same parts -> same bytes.
import { triangulate } from '../../templates/web-project/src/lib/mesh.js';
import { GRID, MATERIALS } from './kit.mjs';

const MAT_ORDER = Object.keys(MATERIALS);
const toXYZ = (axis, a, b, t) => (axis === 'x' ? [t, a, b] : axis === 'y' ? [b, t, a] : [a, b, t]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
/** UV rule (shared with tools/buildings/kit_gen.py): project on the dominant normal axis, 1 UV unit = GRID metres. */
export function uvFor(p, n) {
  const [ax, ay, az] = n.map(Math.abs);
  if (ax >= ay && ax >= az) return [(n[0] > 0 ? -p[2] : p[2]) / GRID, -p[1] / GRID];
  if (ay >= az) return [p[0] / GRID, (n[1] > 0 ? p[2] : -p[2]) / GRID];
  return [(n[2] > 0 ? p[0] : -p[0]) / GRID, -p[1] / GRID];
}
// polygon list: each face = {m, pts:[[x,y,z]...] (convex, CCW from outside)} or {m, tris:[[p,p,p]...]}
function partFaces(part) {
  const out = [];
  if (part.t === 'box') {
    const [x0, y0, z0] = part.a, [x1, y1, z1] = part.b, skip = new Set(String(part.skip || '').split(',').filter(Boolean));
    const F = {
      'x-': [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], 'x+': [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
      'y-': [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], 'y+': [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
      'z-': [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], 'z+': [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    };
    for (const k of ['x-', 'x+', 'y-', 'y+', 'z-', 'z+']) if (!skip.has(k)) out.push({ m: part.m, pts: F[k] });
    return out;
  }
  let poly = part.poly.slice(); let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (area < 0) poly = poly.reverse();
  const lo = Math.min(part.from, part.to), hi = Math.max(part.from, part.to), { triangles } = triangulate(poly);
  const top = [], bot = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [triangles[i], triangles[i + 1], triangles[i + 2]].map((k) => poly[k]);
    top.push([toXYZ(part.axis, ...a, hi), toXYZ(part.axis, ...b, hi), toXYZ(part.axis, ...c, hi)]);
    bot.push([toXYZ(part.axis, ...a, lo), toXYZ(part.axis, ...c, lo), toXYZ(part.axis, ...b, lo)]);
  }
  out.push({ m: part.m, tris: top }, { m: part.m, tris: bot });
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; out.push({ m: part.m, pts: [toXYZ(part.axis, ...a, lo), toXYZ(part.axis, ...b, lo), toXYZ(part.axis, ...b, hi), toXYZ(part.axis, ...a, hi)] }); }
  return out;
}
/** Build a mesh {groups:{mat:{positions,normals,uvs,indices}}, tris} from parts. */
export function buildMesh(parts) {
  const groups = {}; let tris = 0;
  const g = (m) => (groups[m] ||= { positions: [], normals: [], uvs: [], indices: [] });
  const emit = (m, pts) => {
    const n = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    if (!Number.isFinite(n[0]) || Math.hypot(...cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))) < 1e-12) return;
    const G = g(m), base = G.positions.length / 3;
    for (const p of pts) { G.positions.push(...p); G.normals.push(...n); G.uvs.push(...uvFor(p, n)); }
    for (let k = 1; k + 1 < pts.length; k++) { G.indices.push(base, base + k, base + k + 1); tris++; }
  };
  for (const part of parts) for (const f of partFaces(part)) { if (f.pts) emit(f.m, f.pts); else for (const t of f.tris) emit(f.m, t); }
  return { groups, tris };
}
/** Write a GLB with one node per entry: [{name, parts}] -> Uint8Array. Materials: the slots actually used, in MATERIALS order. */
export function writeKitGLB(nodes) {
  const meshes = nodes.map((n) => ({ name: n.name, mesh: buildMesh(n.parts) }));
  const used = MAT_ORDER.filter((m) => meshes.some((x) => x.mesh.groups[m]));
  const chunks = [], views = [], accessors = []; let len = 0;
  const add = (bytes, target) => { const off = len; chunks.push(bytes); len += bytes.length; const pad = (4 - (len % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); len += pad; } views.push({ buffer: 0, byteOffset: off, byteLength: bytes.length, target }); return views.length - 1; };
  const f32 = (a) => { const b = new Uint8Array(a.length * 4), dv = new DataView(b.buffer); a.forEach((v, i) => dv.setFloat32(i * 4, v, true)); return b; };
  const u32 = (a) => { const b = new Uint8Array(a.length * 4), dv = new DataView(b.buffer); a.forEach((v, i) => dv.setUint32(i * 4, v, true)); return b; };
  const gMeshes = meshes.map(({ name, mesh }) => ({
    name,
    primitives: MAT_ORDER.filter((m) => mesh.groups[m]).map((m) => {
      const G = mesh.groups[m], nV = G.positions.length / 3, min = [0, 1, 2].map((k) => Math.min(...G.positions.filter((_, i) => i % 3 === k))), max = [0, 1, 2].map((k) => Math.max(...G.positions.filter((_, i) => i % 3 === k)));
      const acc = (view, type, count, extra = {}) => { accessors.push({ bufferView: view, componentType: 5126, count, type, ...extra }); return accessors.length - 1; };
      const attributes = { POSITION: acc(add(f32(G.positions), 34962), 'VEC3', nV, { min: min.map(Math.fround), max: max.map(Math.fround) }), NORMAL: acc(add(f32(G.normals), 34962), 'VEC3', nV), TEXCOORD_0: acc(add(f32(G.uvs), 34962), 'VEC2', nV) };
      return { attributes, indices: acc(add(u32(G.indices), 34963), 'SCALAR', G.indices.length, { componentType: 5125 }), material: used.indexOf(m), mode: 4 };
    }),
  }));
  const gltf = {
    asset: { version: '2.0', generator: 'game-factory buildings.kit-gen (node)' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((n, i) => ({ name: n.name, mesh: i })), meshes: gMeshes,
    materials: used.map((m) => ({ name: m, pbrMetallicRoughness: { baseColorFactor: MATERIALS[m].color.map(Math.fround), metallicFactor: MATERIALS[m].metallic, roughnessFactor: MATERIALS[m].roughness } })),
    accessors, bufferViews: views, buffers: [{ byteLength: len }],
  };
  const enc = new TextEncoder(); let json = enc.encode(JSON.stringify(gltf)); const jp = (4 - (json.length % 4)) % 4;
  if (jp) { const j = new Uint8Array(json.length + jp).fill(0x20); j.set(json); json = j; }
  const bin = new Uint8Array(len); let off = 0; for (const c of chunks) { bin.set(c, off); off += c.length; }
  const total = 12 + 8 + json.length + 8 + bin.length, out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, json.length, true); dv.setUint32(16, 0x4E4F534A, true); out.set(json, 20);
  const o2 = 20 + json.length; dv.setUint32(o2, bin.length, true); dv.setUint32(o2 + 4, 0x004E4942, true); out.set(bin, o2 + 8);
  return out;
}
/** Read the JSON chunk of a GLB (node names, materials) without decoding buffers. */
export function glbJson(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < 20 || dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a GLB file');
  const len = dv.getUint32(12, true); if (dv.getUint32(16, true) !== 0x4E4F534A) throw new Error('GLB has no JSON chunk first');
  return JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + len)));
}
