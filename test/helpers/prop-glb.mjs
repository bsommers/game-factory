// Builds a tiny static prop GLB in code (no binary fixtures): an axis-aligned box of size [w, h, d] standing on y=0,
// 12 triangles, optionally with one embedded PNG texture (solid colour, side x side px) for texture-shrink tests.
import { deflateSync } from 'node:zlib';
import { joinGLB } from '../../templates/web-project/src/lib/gltf-anim.js';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Minimal opaque RGB PNG of a solid colour. */
export function solidPNG(side = 64, rgb = [180, 120, 60]) {
  const row = Buffer.alloc(1 + side * 3); for (let x = 0; x < side; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: side }, () => row));
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(side, 0); ihdr.writeUInt32BE(side, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function buildBoxGLB({ size = [1, 2, 1], texture = 0 } = {}) {
  const [w, h, d] = size, x = w / 2, z = d / 2;
  const pos = new Float32Array([-x, 0, -z, x, 0, -z, x, h, -z, -x, h, -z, -x, 0, z, x, 0, z, x, h, z, -x, h, z]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]);
  const idx = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]);
  const chunks = [], views = [], accs = []; let len = 0;
  const view = (bytes, target) => { chunks.push(bytes); const pad = (4 - (bytes.length % 4)) % 4; if (pad) chunks.push(new Uint8Array(pad)); views.push({ buffer: 0, byteOffset: len, byteLength: bytes.length, ...(target ? { target } : {}) }); len += bytes.length + pad; return views.length - 1; };
  const acc = (arr, type, count, extra = {}, target) => { const bv = view(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), target); accs.push({ bufferView: bv, componentType: arr instanceof Float32Array ? 5126 : 5123, count, type, ...extra }); return accs.length - 1; };
  const P = acc(pos, 'VEC3', 8, { min: [-x, 0, -z], max: [x, h, z] }, 34962), T = acc(uv, 'VEC2', 8, {}, 34962), I = acc(idx, 'SCALAR', 36, {}, 34963);
  const json = { asset: { version: '2.0', generator: 'game-factory test' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Prop', mesh: 0 }],
    meshes: [{ name: 'Box', primitives: [{ attributes: { POSITION: P, TEXCOORD_0: T }, indices: I, ...(texture ? { material: 0 } : {}) }] }], accessors: accs, bufferViews: views, buffers: [] };
  if (texture) {
    const img = view(solidPNG(texture));
    Object.assign(json, { images: [{ name: 'base_color', bufferView: img, mimeType: 'image/png' }], textures: [{ source: 0 }], materials: [{ name: 'Mat', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }] });
  }
  json.buffers = [{ byteLength: len }];
  const bin = new Uint8Array(len); let at = 0; for (const c of chunks) { bin.set(c, at); at += c.length; }
  return joinGLB(json, bin);
}
