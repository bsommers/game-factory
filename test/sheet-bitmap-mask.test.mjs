import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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

test('CLI: bad --supersample exits 2 before touching Chrome or the model', () => {
  const r = spawnSync(process.execPath, [TOOL, '--model', 'x.glb', '--out', 'o', '--supersample', '9'], { encoding: 'utf8' });
  assert.equal(r.status, 2); assert.match(r.stderr, /supersample/);
});
