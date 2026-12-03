// Zero-dep three.js Group -> GLB (glTF 2.0 binary) writer that runs in Node (no FileReader/Blob, unlike GLTFExporter).
// Bakes world transforms into each mesh (static export: models for asset libraries, printing, Blender). Keeps per-mesh PBR material
// factors (color, roughness, metalness, emissive, KHR_materials_emissive_strength, KHR_materials_sheen), vertex colours, normals, uvs.
// InstancedMesh instances are expanded. Textures are not exported (procedural canvas textures cannot be read in Node).
//   import { groupToGLB } from './group-to-glb.mjs'; fs.writeFileSync('x.glb', groupToGLB(group, { name: 'Fox' }));
export function groupToGLB(root, { name = root.name || 'model' } = {}) {
  root.updateMatrixWorld(true);
  const json = { asset: { version: '2.0', generator: 'game-factory group-to-glb' }, scene: 0, scenes: [{ name, nodes: [] }],
    nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] , extensionsUsed: [] };
  const chunks = []; let offset = 0; const matIndex = new Map();
  const push = (arr, target) => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (buf.length % 4)) % 4;
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(target ? { target } : {}) });
    chunks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad; return json.bufferViews.length - 1;
  };
  const useExt = (e) => { if (!json.extensionsUsed.includes(e)) json.extensionsUsed.push(e); };
  const material = (m) => {
    if (matIndex.has(m)) return matIndex.get(m);
    const c = m.color ?? { r: 0.8, g: 0.8, b: 0.8 }, out = { name: m.name || m.type, pbrMetallicRoughness: {
      baseColorFactor: [c.r, c.g, c.b, m.opacity ?? 1], metallicFactor: m.metalness ?? 0, roughnessFactor: m.roughness ?? 1 } };
    if (m.transparent && (m.opacity ?? 1) < 1) out.alphaMode = 'BLEND';
    if (m.side === 2) out.doubleSided = true;
    if (m.emissive && (m.emissive.r || m.emissive.g || m.emissive.b)) {
      const k = m.emissiveIntensity ?? 1, e = [m.emissive.r, m.emissive.g, m.emissive.b];
      const mx = Math.max(...e) * k; out.emissiveFactor = e.map((v) => (mx > 1 ? (v * k) / mx : v * k));
      if (mx > 1) { useExt('KHR_materials_emissive_strength'); out.extensions = { ...out.extensions, KHR_materials_emissive_strength: { emissiveStrength: mx } }; }
    }
    if (m.sheen > 0) { useExt('KHR_materials_sheen'); const s = m.sheenColor ?? { r: 1, g: 1, b: 1 };
      out.extensions = { ...out.extensions, KHR_materials_sheen: { sheenColorFactor: [s.r * m.sheen, s.g * m.sheen, s.b * m.sheen], sheenRoughnessFactor: m.sheenRoughness ?? 1 } }; }
    json.materials.push(out); matIndex.set(m, json.materials.length - 1); return json.materials.length - 1;
  };
  const emit = (obj, geo, mat, world) => {
    const g = geo, P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv, C = g.attributes.color;
    const n = P.count, pos = new Float32Array(n * 3), nor = N ? new Float32Array(n * 3) : null;
    const e = world.elements, nm = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]]; // normal matrix ~ upper 3x3 (uniform-ish scale)
    const flip = world.determinant() < 0; // vertex order is kept; winding is fixed in the index buffer below
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      const j = i;
      const x = P.getX(j), y = P.getY(j), z = P.getZ(j);
      const v = [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]];
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = v[k]; min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
      if (nor) { const a = N.getX(j), b = N.getY(j), c = N.getZ(j);
        let u = [nm[0] * a + nm[3] * b + nm[6] * c, nm[1] * a + nm[4] * b + nm[7] * c, nm[2] * a + nm[5] * b + nm[8] * c];
        const l = Math.hypot(...u) || 1; u = u.map((q) => q / l); nor.set(u, i * 3); }
    }
    const attributes = {};
    json.accessors.push({ bufferView: push(pos, 34962), componentType: 5126, count: n, type: 'VEC3', min, max }); attributes.POSITION = json.accessors.length - 1;
    if (nor) { json.accessors.push({ bufferView: push(nor, 34962), componentType: 5126, count: n, type: 'VEC3' }); attributes.NORMAL = json.accessors.length - 1; }
    if (UV) { const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const j = i; uv[i * 2] = UV.getX(j); uv[i * 2 + 1] = UV.getY(j); }
      json.accessors.push({ bufferView: push(uv, 34962), componentType: 5126, count: n, type: 'VEC2' }); attributes.TEXCOORD_0 = json.accessors.length - 1; }
    if (C) { const col = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = i; col[i * 3] = C.getX(j); col[i * 3 + 1] = C.getY(j); col[i * 3 + 2] = C.getZ(j); }
      json.accessors.push({ bufferView: push(col, 34962), componentType: 5126, count: n, type: 'VEC3' }); attributes.COLOR_0 = json.accessors.length - 1; }
    // indices: keep the index buffer (small files); mirrored transforms (det<0) reverse each triangle's winding
    let idx = g.index ? Uint32Array.from(g.index.array) : null;
    if (flip) { if (!idx) idx = Uint32Array.from({ length: n }, (_, i) => i); for (let i = 0; i + 2 < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } }
    let indices;
    if (idx) { const small = n < 65536, arr = small ? Uint16Array.from(idx) : idx;
      json.accessors.push({ bufferView: push(arr, 34963), componentType: small ? 5123 : 5125, count: arr.length, type: 'SCALAR' }); indices = json.accessors.length - 1; }
    const m0 = Array.isArray(mat) ? mat[0] : mat;
    json.meshes.push({ name: obj.name || obj.type, primitives: [{ attributes, ...(indices !== undefined ? { indices } : {}), material: material(m0) }] });
    json.nodes.push({ name: obj.name || `mesh${json.meshes.length}`, mesh: json.meshes.length - 1 });
    json.scenes[0].nodes.push(json.nodes.length - 1);
  };
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || o.visible === false) return;
    if (o.isInstancedMesh) { const M = o.matrixWorld.clone(), I = o.matrixWorld.clone();
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, I); emit(o, o.geometry, o.material, M.clone().multiply(I)); } }
    else emit(o, o.geometry, o.material, o.matrixWorld);
  });
  if (!json.extensionsUsed.length) delete json.extensionsUsed;
  const bin = Buffer.concat(chunks); json.buffers.push({ byteLength: bin.length });
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  return Buffer.concat([head, ch(js.length, 0x4e4f534a), js, ch(bin.length, 0x004e4942), bin]);
}
