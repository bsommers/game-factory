#!/usr/bin/env node
// Shrink the embedded textures of a GLB so it is web-sized: every image is resized to at most --max px (default 1024) and
// re-encoded (JPEG q--quality, or PNG when the image has real alpha). Geometry, skins and animations are copied byte-for-byte;
// only the BIN chunk is repacked (4-byte aligned) with updated bufferView offsets. Needs ImageMagick (`magick`), no npm deps.
//   node tools/3d/glb-shrink-textures.mjs in.glb out.glb [--max 1024] [--quality 85]
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const max = Number(opt('--max', 1024)), quality = Number(opt('--quality', 85));
const [inp, out] = args;
if (!inp || !out) { console.error('usage: glb-shrink-textures.mjs in.glb out.glb [--max 1024] [--quality 85]'); process.exit(2); }

const buf = readFileSync(inp);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
let off = 12, json = null, bin = null;
while (off < buf.length) {
  const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4), data = buf.subarray(off + 8, off + 8 + len);
  if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8')); else if (type === 0x004e4942) bin = data;
  off += 8 + len;
}
const magick = (argv, input) => execFileSync('magick', argv, { input, maxBuffer: 1 << 30 });
const imageViews = new Map();   // bufferView index -> replacement bytes
for (const img of json.images ?? []) {
  if (img.bufferView === undefined) continue;
  const bv = json.bufferViews[img.bufferView];
  const src = bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
  const opaque = magick(['-', '-format', '%[opaque]', 'info:'], src).toString().trim().toLowerCase() === 'true';
  const fmt = opaque ? 'jpeg' : 'png';
  const outBytes = magick(['-', '-resize', `${max}x${max}>`, '-strip', ...(opaque ? ['-quality', String(quality)] : []), `${fmt}:-`], src);
  imageViews.set(img.bufferView, outBytes);
  img.mimeType = `image/${fmt}`;
  console.log(`image ${img.name ?? img.bufferView}: ${src.length} -> ${outBytes.length} bytes (${fmt})`);
}
// Repack BIN: every bufferView in order, 4-byte aligned (8 for safety with float64 accessors is not needed in glTF).
const parts = []; let cursor = 0;
json.bufferViews.forEach((bv, i) => {
  const bytes = imageViews.get(i) ?? bin.subarray(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength);
  const pad = (4 - (cursor % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); cursor += pad; }
  bv.byteOffset = cursor; bv.byteLength = bytes.length; parts.push(Buffer.from(bytes)); cursor += bytes.length;
});
const tail = (4 - (cursor % 4)) % 4; if (tail) parts.push(Buffer.alloc(tail));
const newBin = Buffer.concat(parts);
json.buffers = [{ byteLength: newBin.length }];
let js = Buffer.from(JSON.stringify(json), 'utf8'); const jpad = (4 - (js.length % 4)) % 4; if (jpad) js = Buffer.concat([js, Buffer.alloc(jpad, 0x20)]);
const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
const body = Buffer.concat([chunk(0x4e4f534a, js), chunk(0x004e4942, newBin)]);
header.writeUInt32LE(12 + body.length, 8);
writeFileSync(out, Buffer.concat([header, body]));
console.log(`${inp}: ${buf.length} -> ${12 + body.length} bytes`);
