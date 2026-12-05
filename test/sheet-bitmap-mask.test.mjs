import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { inflateSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildRegistry } from '../factory-core/index.mjs';
import { parseStamps, stampBitmaps } from '../tools/web/model-to-sheet.mjs';

const TOOL = fileURLToPath(new URL('../tools/web/model-to-sheet.mjs', import.meta.url));
const blank = (w, h) => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });
const px = (img, x, y) => [...img.data.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
const layout = { frameW: 20, frameH: 10, anchorX: 10, anchorY: 8, frames: 2, poses: { idle: { row: 0 }, walk: { row: 1 } } };
const BADGE = { x: 3, y: 2, pal: { '#': '#ff0000', o: '#00ff00' }, rows: ['#o', 'o#'] };

test('stampBitmaps paints opaque pixels at integer sheet coordinates in every frame of every pose', () => {
  const img = blank(40, 20), n = stampBitmaps(img, parseStamps([BADGE]), layout);
  assert.equal(n, 4 * 4, '2 frames x 2 poses x 4 pixels');
  for (const [fx, fy] of [[0, 0], [20, 0], [0, 10], [20, 10]]) {
    assert.deepEqual(px(img, fx + 3, fy + 2), [255, 0, 0, 255]);
    assert.deepEqual(px(img, fx + 4, fy + 2), [0, 255, 0, 255]);
    assert.deepEqual(px(img, fx + 4, fy + 3), [255, 0, 0, 255]);
    assert.deepEqual(px(img, fx + 5, fy + 2), [0, 0, 0, 0], 'nothing outside the bitmap');
  }
});

test('px scales each char to a px x px block and snaps the origin to the px grid (no resampling: only palette colours appear)', () => {
  const img = blank(40, 20);
  stampBitmaps(img, parseStamps([{ ...BADGE, x: 3, y: 3, px: 2 }]), { ...layout, frames: 1, poses: { idle: { row: 0 } } });
  // x 3 -> round(3/2)*2 = 4, y 3 -> 4
  assert.deepEqual(px(img, 4, 4), [255, 0, 0, 255]); assert.deepEqual(px(img, 5, 5), [255, 0, 0, 255]);
  assert.deepEqual(px(img, 6, 4), [0, 255, 0, 255]); assert.deepEqual(px(img, 7, 5), [0, 255, 0, 255]);
  assert.deepEqual(px(img, 3, 4), [0, 0, 0, 0]);
  const colours = new Set(); for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3]) colours.add(img.data.subarray(i, i + 4).join());
  assert.deepEqual([...colours].sort(), ['0,255,0,255', '255,0,0,255']);
});

test('unmapped chars are transparent; poses / frames filters and anchor-relative placement work', () => {
  const img = blank(40, 20);
  stampBitmaps(img, parseStamps([{ x: -2, y: -3, at: 'anchor', poses: ['walk'], frames: [1], pal: { '#': '#0000ff' }, rows: ['#.#'] }]), layout);
  // walk row = 1 (y base 10), frame 1 (x base 20), anchor (10, 8): x0 = 20 + 10 - 2 = 28, y0 = 10 + 8 - 3 = 15
  assert.deepEqual(px(img, 28, 15), [0, 0, 255, 255]); assert.deepEqual(px(img, 29, 15), [0, 0, 0, 0]); assert.deepEqual(px(img, 30, 15), [0, 0, 255, 255]);
  let count = 0; for (let i = 3; i < img.data.length; i += 4) if (img.data[i]) count++;
  assert.equal(count, 2, 'only walk / frame 1');
});

test('stamps are clipped to the sheet and replace (do not blend with) what is underneath', () => {
  const img = blank(10, 10); img.data.fill(77);
  stampBitmaps(img, parseStamps([{ x: 8, y: 8, pal: { '#': '#102030' }, rows: ['###', '###', '###'] }]), { frameW: 10, frameH: 10, anchorX: 5, anchorY: 9, frames: 1, poses: { idle: { row: 0 } } });
  assert.deepEqual(px(img, 9, 9), [16, 32, 48, 255]); assert.deepEqual(px(img, 7, 7), [77, 77, 77, 77]);
});

test('parseStamps accepts an array or {stamps} and rejects malformed entries with a readable message', () => {
  assert.equal(parseStamps({ stamps: [BADGE] }).length, 1);
  assert.equal(parseStamps([BADGE])[0].at, 'frame');
  assert.throws(() => parseStamps({}), /array/);
  assert.throws(() => parseStamps([{ ...BADGE, x: 1.5 }]), /integers/);
  assert.throws(() => parseStamps([{ ...BADGE, px: 0 }]), /px/);
  assert.throws(() => parseStamps([{ ...BADGE, at: 'moon' }]), /at must/);
  assert.throws(() => parseStamps([{ ...BADGE, pal: { '#': 'red' } }]), /pal/);
  assert.throws(() => parseStamps([{ ...BADGE, rows: ['##', '#'] }]), /rows/);
  assert.throws(() => parseStamps([{ ...BADGE, poses: 'idle' }]), /poses/);
  assert.throws(() => parseStamps([{ ...BADGE, frames: [-1] }]), /frames/);
  assert.throws(() => parseStamps([null]), /stamps\[0\]/);
});

test('stampBitmaps is self-contained: the render page gets it via Function.prototype.toString', () => {
  const rebuilt = new Function('return ' + stampBitmaps.toString())(); // no access to module scope
  const a = blank(40, 20), b = blank(40, 20);
  stampBitmaps(a, parseStamps([BADGE]), layout); rebuilt(b, parseStamps([BADGE]), layout);
  assert.deepEqual([...a.data], [...b.data]);
  const src = readFileSync(TOOL, 'utf8');
  assert.match(src, /STAMP_FN/); assert.match(src, /--stamps/); assert.match(src, /--supersample/);
});

// ---- live render: real three.js in headless Chrome, a models.generate glb, --supersample 2 + --stamps ------------------------------------
// Skips (with the reason) when no Chrome/Chromium is installed or three.js is not vendored (THREE_VENDOR=<dir with build/three.module.js>).
const chromeBin = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].flatMap((n) => ['/usr/bin/', '/usr/local/bin/'].map((d) => d + n)).find((p) => existsSync(p));
const vendor = [process.env.THREE_VENDOR, join(dirname(TOOL), '../vendor/three'), join(process.cwd(), 'vendor/three')].filter(Boolean).find((v) => existsSync(join(v, 'build/three.module.js')));
const liveSkip = !chromeBin ? 'Chrome/Chromium not found in /usr/bin or /usr/local/bin' : !vendor ? 'three.js not vendored (set THREE_VENDOR=<dir containing build/three.module.js>)' : false;

/** Minimal PNG decoder (8-bit RGBA/RGB, non-interlaced) so the test needs no dependency. -> {w, h, data: RGBA} */
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); ct = body[9]; assert.equal(body[8], 8); assert.equal(body[12], 0, 'not interlaced'); }
    if (type === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(w * h * 4, 255);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pr = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (() => { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })() : 0;
      line[i] = (line[i] + pr) & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < bpp; k++) out[(y * w + x) * 4 + k] = line[x * bpp + k];
    prev = line;
  }
  return { w, h, data: out };
}

test('live render: glb -> sheet with --supersample 2 and --stamps (crisp stamps on smoothed pixels)', { skip: liveSkip, timeout: 180000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sheet-live-'));
  try {
    const recipe = { name: 'fig', parts: [
      { prim: 'sphere', args: { radius: 10, segments: 48, rings: 24 }, translate: [0, 0, 10], material: { name: 'red', color: '#ff0000' } },
      { prim: 'cylinder', args: { radius: 4, height: 12, segments: 48 }, translate: [0, 0, 26], material: { name: 'blue', color: '#0000ff' } },
    ] };
    const gen = await buildRegistry().call('models.generate', { project: dir, out: 'm', recipe, formats: ['glb'] });
    assert.ok(gen.ok, JSON.stringify(gen.error));
    const stamps = [
      { x: 10, y: 100, px: 2, pal: { '#': '#ffffff', o: '#102030' }, rows: ['o###o', '#o#o#'] },
      { x: -3, y: -60, at: 'anchor', frames: [1], pal: { '#': '#ffee00' }, rows: ['#.#'] },
    ];
    writeFileSync(join(dir, 'stamps.json'), JSON.stringify(stamps));
    const r = spawnSync(process.execPath, [TOOL, '--model', join(dir, 'm', 'fig.glb'), '--out', join(dir, 'sheet'), '--frames', '3', '--frame-height', '128',
      '--supersample', '2', '--stamps', join(dir, 'stamps.json')], { encoding: 'utf8', env: { ...process.env, THREE_VENDOR: vendor }, timeout: 150000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const meta = JSON.parse(readFileSync(join(dir, 'sheet', 'fig.sheet.json'), 'utf8'));
    const img = decodePng(readFileSync(join(dir, 'sheet', 'fig.sheet.png')));
    assert.equal(img.w, meta.frameW * 3); assert.equal(img.h, meta.frameH * Object.keys(meta.poses).length);
    const at = (x, y) => [...img.data.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
    for (let f = 0; f < 3; f++) {
      const x0 = f * meta.frameW;
      assert.deepEqual(at(x0 + 10, 100), [16, 32, 48, 255], `frame ${f} stamp corner (px 2 block)`);
      assert.deepEqual(at(x0 + 11, 101), [16, 32, 48, 255]);
      assert.deepEqual(at(x0 + 12, 100), [255, 255, 255, 255]);
      assert.deepEqual(at(x0 + 10, 102), [255, 255, 255, 255], 'second stamp row');
      assert.deepEqual(at(x0 + meta.anchorX - 3, meta.anchorY - 60), f === 1 ? [255, 238, 0, 255] : at(x0 + meta.anchorX - 3, meta.anchorY - 60), 'anchor stamp only in frame 1');
    }
    assert.notDeepEqual(at(meta.frameW + meta.anchorX - 3, meta.anchorY - 60), at(meta.anchorX - 3, meta.anchorY - 60));
    // the model really rendered: opaque body, transparent corners, anti-aliased (partial alpha) edges from the 2x supersample
    let opaque = 0, partial = 0; for (let i = 3; i < img.data.length; i += 4) { if (img.data[i] === 255) opaque++; else if (img.data[i] > 0) partial++; }
    assert.ok(opaque > img.w * img.h * 0.15, `body covers the frame (${opaque} opaque px)`);
    assert.ok(partial > 20, `supersampled edges are smooth (${partial} partial-alpha px)`);
    assert.equal(at(0, 0)[3], 0, 'transparent background');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CLI: bad --supersample exits 2 before touching Chrome or the model', () => {
  const r = spawnSync(process.execPath, [TOOL, '--model', 'x.glb', '--out', 'o', '--supersample', '9'], { encoding: 'utf8' });
  assert.equal(r.status, 2); assert.match(r.stderr, /supersample/);
});
