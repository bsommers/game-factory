import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { validateSpec, normaliseSpec, buildArgs, sampleRects, relabel, findMagick } from '../tools/web/relabel-art.mjs';

const TOOL = fileURLToPath(new URL('../tools/web/relabel-art.mjs', import.meta.url));
// made-up names only
const spec = () => ({
  image: 'ref/front.png', out: 'out/front.png',
  ops: [
    { type: 'strip', rect: [20, 10, 100, 30], radius: 6, fill: '#2a64b8', flat: 'bottom', text: 'Acme Widgets', size: 14, color: 'white' },
    { type: 'patch', rect: [30, 60, 80, 40], feather: 4, grain: 0.1, text: 'Acme\nWidgets', size: 12, color: '#1d4f91', lineSpacing: -2 },
    { type: 'text', rect: [20, 110, 100, 20], text: 'Pip', size: 16 },
  ],
});

test('validateSpec: accepts a good spec, explains each bad field', () => {
  assert.deepEqual(validateSpec(spec()), []);
  assert.ok(validateSpec(null)[0].includes('JSON object'));
  const s = spec(); s.image = ''; s.ops[0].rect = [1, 2, 0, 5]; s.ops[1].type = 'blur'; s.ops[2].text = '@/etc/passwd'; delete s.ops[0].fill; s.seed = 1.5;
  const e = validateSpec(s).join('\n');
  for (const m of ['image', 'ops[0].rect', 'ops[1].type', 'ops[2].text', 'ops[0].fill', 'seed']) assert.ok(e.includes(m), `${m} in:\n${e}`);
  assert.ok(validateSpec({ image: 'a.png', ops: [] }).some((m) => m.startsWith('ops')));
  assert.ok(validateSpec({ image: 'a.png', ops: [{ type: 'text', rect: [0, 0, 5, 5], text: 'x', color: 'red; rm -rf' }] }).some((m) => m.includes('colour')));
});

test('normaliseSpec: resolves paths against the spec dir and defaults out/seed/quality', () => {
  const n = normaliseSpec({ image: 'a/b.png', ops: [] }, '/tmp/specs');
  assert.ok(n.image.endsWith(join('specs', 'a', 'b.png')));
  assert.ok(n.out.endsWith(join('a', 'b.relabeled.png')));
  assert.equal(n.seed, 1); assert.equal(n.quality, 92);
});

test('buildArgs: seeded, respects parentheses, centres text via a fixed box at the top-left, no shell', () => {
  const args = buildArgs(normaliseSpec(spec(), '/w'), { 1: { left: '#112233', right: '#445566' } });
  assert.deepEqual(args.slice(0, 3), ['-seed', '1', '-respect-parentheses']);
  assert.equal(args.at(-1), normaliseSpec(spec(), '/w').out);
  const i = args.indexOf('-size'); // first text box is the strip label: 100x30 at +20+10
  assert.deepEqual(args.slice(i, i + 3), ['-size', '100x30', 'xc:none']);
  assert.ok(args.includes('-gravity') && args.includes('center') && args.includes('+20+10'));
  assert.ok(args.includes('gradient:#112233-#445566'), 'patch gradient uses the sampled edge colours');
  assert.ok(args.includes('Acme\nWidgets'), 'multi-line text passes as one argv entry');
  assert.ok(args.includes('-interline-spacing') && args.includes('-2'));
  assert.equal(args.filter((a) => a === '(').length, args.filter((a) => a === ')').length);
  assert.ok(args.indexOf('-seed') < args.indexOf('+noise'), 'seed is set before the noise');
  assert.ok(args.includes('roundrectangle 20,10 119,39 6,6'));
  assert.ok(args.includes('rectangle 20,33 119,39'), 'flat bottom squares off the lower corners');
  assert.deepEqual(args, buildArgs(normaliseSpec(spec(), '/w'), { 1: { left: '#112233', right: '#445566' } }), 'pure/deterministic');
});

test('buildArgs: patch covers the whole mark plus a 2*feather margin; fonts default to the resolved sans', () => {
  const norm = { ...normaliseSpec(spec(), '/w'), fonts: { bold: '/f/Sans-Bold.ttf', regular: '/f/Sans.ttf' } };
  const args = buildArgs(norm);
  assert.ok(args.includes('+22+52'), 'patch placed at rect minus the margin');
  assert.ok(args.includes('rectangle 4,4 91,51'), 'opaque core spans the rect grown by one feather (96x56 outer)');
  assert.equal(args.filter((a) => a === '/f/Sans-Bold.ttf').length, 1, 'strip text uses the bold sans');
  assert.ok(args.includes('/f/Sans.ttf'), 'patch/text use the regular sans');
  const neg = buildArgs({ ...normaliseSpec({ ...spec(), ops: [{ type: 'patch', rect: [2, 3, 10, 10], feather: 4 }] }, '/w') });
  assert.ok(neg.includes('-6-5'), 'negative offsets near the image edge are valid geometry');
});

test('sampleRects: edge columns just outside the feathered patch', () => {
  assert.deepEqual(sampleRects([30, 60, 80, 40], { margin: 8 }), { left: [14, 60, 8, 40], right: [118, 60, 8, 40] });
  assert.deepEqual(sampleRects([0, 0, 3, 3]).left, [0, 0, 1, 3], 'clamped at the image edge');
});

test('relabel: dry run returns the argv; bad specs and missing images report stable codes', () => {
  const ok = relabel(spec(), { specDir: '/w', dryRun: true });
  assert.equal(ok.ok, true); assert.ok(ok.args.includes('-respect-parentheses'));
  assert.equal(relabel({ image: 'x.png' }, { dryRun: true }).code, 'BAD_INPUT');
  assert.equal(relabel(spec(), { specDir: join(tmpdir(), 'no-such-dir-relabel') }).code, 'NOT_FOUND');
});

test('CLI: bad spec exits 2; --dry-run prints the command without magick', () => {
  const root = mkdtempSync(join(tmpdir(), 'relabel-'));
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  const bad = join(root, 'bad.json'); writeFileSync(bad, '{"image":"a.png","ops":[]}');
  assert.equal(spawnSync(process.execPath, [TOOL, bad, '--dry-run'], { encoding: 'utf8' }).status, 2);
  const good = join(root, 'good.json'); writeFileSync(good, JSON.stringify(spec()));
  const r = spawnSync(process.execPath, [TOOL, good, '--dry-run'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.ok(r.stdout.startsWith('magick -seed 1 -respect-parentheses'));
});

test('real render: only the ops rects change, and the output is byte-identical across runs', { skip: findMagick() ? false : 'ImageMagick `magick` not installed; install ImageMagick 7 to run the render check' }, () => {
  const root = mkdtempSync(join(tmpdir(), 'relabel-r-'));
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  const src = join(root, 'src.png');
  const mk = spawnSync('magick', ['-size', '140x140', 'gradient:#886644-#bbaa99', '-type', 'TrueColor', src], { encoding: 'utf8' });
  assert.equal(mk.status, 0, mk.stderr);
  const s = { image: 'src.png', out: 'a.png', ops: [
    { type: 'strip', rect: [20, 10, 100, 30], radius: 6, fill: '#2a64b8', flat: 'bottom' },
    { type: 'patch', rect: [30, 60, 80, 40], feather: 4, grain: 0.1 },
  ] };
  const a = relabel(s, { specDir: root });
  assert.equal(a.ok, true, JSON.stringify(a.errors));
  const b = relabel({ ...s, out: 'b.png' }, { specDir: root });
  assert.equal(b.ok, true, JSON.stringify(b.errors));
  assert.ok(readFileSync(join(root, 'a.png')).equals(readFileSync(join(root, 'b.png'))), 'seeded grain is deterministic');
  const px = (f, x, y) => spawnSync('magick', [f, '-alpha', 'off', '-format', `%[hex:p{${x},${y}}]`, 'info:'], { encoding: 'utf8' }).stdout;
  assert.notEqual(px(join(root, 'a.png'), 70, 25), px(src, 70, 25), 'strip painted');
  assert.notEqual(px(join(root, 'a.png'), 70, 80), px(src, 70, 80), 'patch painted');
  assert.equal(px(join(root, 'a.png'), 5, 130), px(src, 5, 130), 'outside the rects is untouched');
});
