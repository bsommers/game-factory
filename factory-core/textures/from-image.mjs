// textures.from-image (EXPERIMENTAL): one photo or generated image -> a seamless PBR set.
//   1. ImageMagick decodes and centre-crops the image to a size x size square (PNGs of the right size skip it).
//   2. Seamless tiling by offset-and-blend, one axis at a time: blend the image with a copy rolled by half a tile
//      in x, weighted so the rolled copy (continuous across the wrap) owns the edges and the original owns the
//      centre column where the rolled copy has its seam; then the same in y on the result.
//   3. Height = luma (normalised), normal_gl = Sobel of the height with wrap-around (OpenGL, +Y up),
//      AO = cavity estimate (height below its local mean), roughness = heuristic from darkness and local detail.
// Pure JS after decoding; PNG output carries no timestamps, so the same input and params give the same bytes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { encodePng, decodePng } from './png.mjs';
import { readPixels, findMagick } from './magick.mjs';

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Weight 1 at the centre line of an axis, 0 at both edges, with the ramp over `blend` of the half-width. */
const axisWeight = (n, blend) => Float32Array.from({ length: n }, (_, i) => smooth((1 - Math.abs((2 * (i + 0.5)) / n - 1)) / blend));

/** Seamless RGB (Float32 0..1, 3 channels) via two offset-and-blend passes. */
export function makeSeamless(px, w, h, blend = 0.5) {
  const wx = axisWeight(w, blend), wy = axisWeight(h, blend), a = new Float32Array(px.length), b = new Float32Array(px.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3, j = (y * w + ((x + (w >> 1)) % w)) * 3, t = wx[x];
    for (let c = 0; c < 3; c++) a[i + c] = px[i + c] * t + px[j + c] * (1 - t);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3, j = (((y + (h >> 1)) % h) * w + x) * 3, t = wy[y];
    for (let c = 0; c < 3; c++) b[i + c] = a[i + c] * t + a[j + c] * (1 - t);
  }
  return b;
}

/** Mean absolute difference across the wrap edges (right column vs left column, bottom row vs top row) divided by
 * the mean difference between all interior neighbours. About 1 means the wrap is as smooth as the interior. */
export function seamScore(px, w, h, ch = 3) {
  let edge = 0, inner = 0, ne = 0, ni = 0;
  const at = (x, y, c) => px[(y * w + x) * ch + c];
  for (let y = 0; y < h; y++) for (let c = 0; c < ch; c++) { edge += Math.abs(at(w - 1, y, c) - at(0, y, c)); ne++; }
  for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) { edge += Math.abs(at(x, h - 1, c) - at(x, 0, c)); ne++; }
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) for (let c = 0; c < ch; c++) { inner += Math.abs(at(x + 1, y, c) - at(x, y, c)) + Math.abs(at(x, y + 1, c) - at(x, y, c)); ni += 2; }
  return +((edge / ne) / Math.max(1e-6, inner / ni)).toFixed(4);
}

/** Box blur with wrap-around (separable), radius r. */
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let k = -r; k <= r; k++) s += src[y * w + ((k % w) + w) % w]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / n; s += src[y * w + (x + r + 1) % w] - src[y * w + ((x - r) % w + w) % w]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) s += tmp[(((k % h) + h) % h) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[((y + r + 1) % h) * w + x] - tmp[(((y - r) % h + h) % h) * w + x]; } }
  return out;
}

/** Maps from a seamless RGB float image: {height, normal (RGB8, GL), ao, rough} as Uint8Arrays. */
export function deriveMaps(rgb, w, h, { normalStrength = 2.0, aoStrength = 4.0, roughBase = 0.45 } = {}) {
  const n = w * h, luma = new Float32Array(n);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { const v = 0.2126 * rgb[i * 3] + 0.7152 * rgb[i * 3 + 1] + 0.0722 * rgb[i * 3 + 2]; luma[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(1e-6, hi - lo), hgt = luma.map((v) => (v - lo) / span);
  const H = (x, y) => hgt[(((y % h) + h) % h) * w + (((x % w) + w) % w)];
  const height = new Uint8Array(n), normal = new Uint8Array(n * 3), ao = new Uint8Array(n), rough = new Uint8Array(n), grad = new Float32Array(n);
  const scale = normalStrength * Math.max(w, h) / 256; // keep the look similar across output sizes
  let gmax = 1e-6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) / 8;
    const gy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) / 8; // +y = down the image
    let nx = -gx * scale, ny = gy * scale, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; // OpenGL: green up
    const i = y * w + x;
    normal[i * 3] = Math.round((nx * 0.5 + 0.5) * 255); normal[i * 3 + 1] = Math.round((ny * 0.5 + 0.5) * 255); normal[i * 3 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    height[i] = Math.round(hgt[i] * 255);
    grad[i] = Math.hypot(gx, gy); if (grad[i] > gmax) gmax = grad[i];
  }
  const mean = boxBlur(hgt, w, h, Math.max(2, Math.round(Math.min(w, h) / 64)));
  for (let i = 0; i < n; i++) {
    ao[i] = Math.round(Math.max(0, Math.min(1, 1 - aoStrength * Math.max(0, mean[i] - hgt[i]))) * 255);
    const r = roughBase + 0.3 * (1 - hgt[i]) + 0.25 * (grad[i] / gmax); // darker and busier = rougher
    rough[i] = Math.round(Math.max(0.05, Math.min(1, r)) * 255);
  }
  return { height, normal, ao, rough };
}

const sha = (b) => createHash('sha256').update(b).digest('hex');
const isPot = (v) => v > 0 && (v & (v - 1)) === 0;

/** o = {image (abs), out (abs dir), name, size, tileable, blend, normalStrength, overwrite}. */
export async function fromImage(o) {
  const size = o.size || 1024;
  if (!isPot(size)) return { error: { code: 'BAD_INPUT', message: `size must be a power of two, got ${size}` } };
  let px;
  try {
    const direct = /\.png$/i.test(o.image) ? (() => { try { return decodePng(readFileSync(o.image)); } catch { return null; } })() : null;
    if (direct && direct.width === size && direct.height === size) px = await readPixels(o.image);
    else {
      if (!findMagick()) return { error: { code: 'NOT_FOUND', message: 'ImageMagick not found: needed to decode/resize the input (or pass a PNG already size x size)' } };
      px = await readPixels(o.image, { resize: { width: size, height: size, fill: true } });
    }
  } catch (e) { return { error: { code: 'BAD_INPUT', message: `cannot read ${o.image}: ${e.message}` } }; }
  const { width: w, height: h } = px, f = new Float32Array(w * h * 3);
  for (let i = 0; i < f.length; i++) f[i] = px.data[i] / 255;
  const before = seamScore(f, w, h), rgb = o.tileable === false ? f : makeSeamless(f, w, h, o.blend ?? 0.5), after = seamScore(rgb, w, h);
  const maps = deriveMaps(rgb, w, h, { normalStrength: o.normalStrength ?? 2.0 });
  const albedo = new Uint8Array(rgb.length); for (let i = 0; i < rgb.length; i++) albedo[i] = Math.round(Math.max(0, Math.min(1, rgb[i])) * 255);
  mkdirSync(o.out, { recursive: true });
  const name = o.name, outs = { albedo: [albedo, 3], normal_gl: [maps.normal, 3], rough: [maps.rough, 1], ao: [maps.ao, 1], height: [maps.height, 1] }, files = {};
  if (!o.overwrite && existsSync(join(o.out, `${name}_albedo.png`))) return { error: { code: 'EXISTS', message: `${join(o.out, `${name}_albedo.png`)} exists (pass overwrite:true)` } };
  for (const [map, [data, channels]] of Object.entries(outs)) {
    const buf = encodePng({ width: w, height: h, channels, data }), file = `${name}_${map}.png`;
    writeFileSync(join(o.out, file), buf); files[map] = { file, sha256: sha(buf) };
  }
  const report = { generated_by: 'textures.from-image', experimental: true, source: o.image.replace(/^.*[\\/]/, ''), size: { width: w, height: h }, tileable: o.tileable !== false, blend: o.blend ?? 0.5, normalStrength: o.normalStrength ?? 2.0, seam: { before, after }, license: 'same as the source image (record it before publishing)', files };
  writeFileSync(join(o.out, `${name}_FROM-IMAGE.json`), JSON.stringify(report, null, 2) + '\n');
  return report;
}
