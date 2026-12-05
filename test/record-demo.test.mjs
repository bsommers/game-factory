import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseSegments, segmentUrl, HELP } from '../tools/web/record-demo.mjs';

test('parseSegments parses level:style:seconds', () => {
  assert.deepEqual(parseSegments('stage-1:toon:14,stage-7:pixel16:12'), [
    { level: 'stage-1', style: 'toon', seconds: 14, start: 0 }, { level: 'stage-7', style: 'pixel16', seconds: 12, start: 0 }]);
});
test('parseSegments parses the @start lead-in', () => {
  assert.deepEqual(parseSegments('a1:toon:12@20, b2:pixel16:14@108.5'), [
    { level: 'a1', style: 'toon', seconds: 12, start: 20 }, { level: 'b2', style: 'pixel16', seconds: 14, start: 108.5 }]);
  assert.equal(parseSegments('a1:toon:5@0')[0].start, 0);
});
test('level and style are free-form ids; "-" or empty omits the param', () => {
  assert.deepEqual(parseSegments('Forest.2:retro-crt:5')[0], { level: 'Forest.2', style: 'retro-crt', seconds: 5, start: 0 });
  assert.deepEqual(parseSegments('-::5')[0], { level: '', style: '', seconds: 5, start: 0 });
  assert.equal(parseSegments('lv:-:5')[0].style, '');
});
test('parseSegments rejects bad input', () => {
  assert.throws(() => parseSegments(''));
  assert.throws(() => parseSegments('a1:toon:0'));
  assert.throws(() => parseSegments('a1:toon'), /seconds/);
  assert.throws(() => parseSegments('a b:toon:5'), /level/);
  assert.throws(() => parseSegments('a1:to on:5'), /style/);
  assert.throws(() => parseSegments(':toon:5'), /level/);
  assert.throws(() => parseSegments('a1:toon:5@'), /@start/);
  assert.throws(() => parseSegments('a1:toon:5@-3'), /@start/);
  assert.throws(() => parseSegments('a1:toon:5@x'), /@start/);
  assert.throws(() => parseSegments('a1:toon:5@1@2'), /@start/);
  assert.throws(() => parseSegments('a1:toon:5:6'), /too many/);
});
test('segmentUrl uses configurable param names and keeps the existing query', () => {
  const seg = { level: 'stage-1', style: 'toon', seconds: 5, start: 0 };
  assert.equal(segmentUrl('http://h/index.html?autostart=1', seg), 'http://h/index.html?autostart=1&level=stage-1&style=toon');
  assert.equal(segmentUrl('http://h/i.html', seg, { levelParam: 'map', styleParam: 'look' }), 'http://h/i.html?map=stage-1&look=toon');
  assert.equal(segmentUrl('http://h/i.html?level=old', { level: 'new', style: '' }), 'http://h/i.html?level=new');
  assert.equal(segmentUrl('http://h/i.html', { level: '', style: '' }), 'http://h/i.html');
});
test('parseArgs defaults and overrides', () => {
  const o = parseArgs(['--segments', 'a1:toon:5', '--out', 'x.mp4', '--fps=24', '--size', '640x360', '--webm']);
  assert.equal(o.fps, 24); assert.equal(o.W, 640); assert.equal(o.H, 360); assert.equal(o.webm, true);
  assert.equal(o.jobs, 1); assert.equal(o.levelParam, 'level'); assert.equal(o.styleParam, 'style');
  assert.match(o.url, /autostart=1&bot=1&seed=1/);
});
test('parseArgs --level-param / --param / --style-param', () => {
  const base = ['--segments', 'a1:toon:5', '--out', 'x.mp4'];
  assert.equal(parseArgs([...base, '--level-param', 'map']).levelParam, 'map');
  assert.equal(parseArgs([...base, '--param=stage']).levelParam, 'stage');
  assert.equal(parseArgs([...base, '--style-param', 'look']).styleParam, 'look');
  assert.throws(() => parseArgs([...base, '--level-param', 'a b']), /level-param/);
});
test('parseArgs --jobs', () => {
  const base = ['--segments', 'a1:toon:5@2', '--out', 'x.mp4'];
  assert.equal(parseArgs([...base, '--jobs', '8']).jobs, 8);
  assert.equal(parseArgs([...base, '--jobs=3']).segs[0].start, 2);
  assert.throws(() => parseArgs([...base, '--jobs', '0']), /jobs/);
  assert.throws(() => parseArgs([...base, '--jobs', '1.5']), /jobs/);
  assert.throws(() => parseArgs([...base, '--jobs', 'x']), /jobs/);
});
test('parseArgs errors', () => {
  assert.throws(() => parseArgs(['--segments', 'a1:toon:5']), /--out/);
  assert.throws(() => parseArgs(['--out', 'x.mp4']), /--segments/);
  assert.throws(() => parseArgs(['--bogus', '1']), /unknown/);
  assert.throws(() => parseArgs(['--segments', 'a1:toon:5', '--out', 'x.mp4', '--size', 'big']), /size/);
  assert.throws(() => parseArgs(['--segments', 'a1:toon:0.5', '--out', 'x.mp4']), /fade/);
});
test('the tool is game-agnostic and keeps its temp files under the project out/, never /tmp', () => {
  const src = readFileSync(new URL('../tools/web/record-demo.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /tmpdir|['"`]\/tmp/);
  assert.match(src, /path\.join\(REPO_ROOT, 'out'\)/);
  assert.doesNotMatch(src, /pharmac|\bNed\b|Mams/i);
  assert.match(HELP, /--jobs/);
});

// ---- opt-in end-to-end: real headless Chrome + ffmpeg against a freshly scaffolded brawler game -----------------------------
// Run with RECORD_DEMO_E2E=1 (needs Chrome/Chromium in /usr/bin or /usr/local/bin, and ffmpeg on PATH). ~15 s.
const hasBin = (bin) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;
const chromeBin = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].flatMap((n) => ['/usr/bin/', '/usr/local/bin/'].map((d) => d + n)).find((p) => existsSync(p));
const e2eSkip = process.env.RECORD_DEMO_E2E !== '1' ? 'opt-in: set RECORD_DEMO_E2E=1 to run'
  : !chromeBin ? 'Chrome/Chromium not found in /usr/bin or /usr/local/bin'
    : !hasBin('ffmpeg') ? 'ffmpeg not found on PATH' : false;

test('record-demo end to end: 2 segments, @start offset, --jobs 2, poster, on a scaffolded brawler game', { skip: e2eSkip, timeout: 240000 }, () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'rd-e2e-'));
  const game = join(dir, 'game');
  try {
    const mk = spawnSync(process.execPath, [join(root, 'bin', 'factory.mjs'), 'new', game, 'Demo Test', '--web', '--genre', 'brawler-2.5d', '--json'], { encoding: 'utf8' });
    assert.equal(mk.status, 0, mk.stderr || mk.stdout);
    const out = join(game, 'out', 'demo.mp4'), poster = join(game, 'out', 'poster.png');
    const r = spawnSync(process.execPath, [join(game, 'tools', 'record-demo.mjs'), '--segments', 'level01:toon:3,level01:pixel16:3@1', '--jobs', '2',
      '--out', out, '--poster', poster, '--size', '640x360', '--chrome', chromeBin], { cwd: game, encoding: 'utf8', timeout: 200000 });
    assert.equal(r.status, 0, r.stderr);
    const res = JSON.parse(r.stdout.trim().split('\n').pop());
    assert.equal(res.ok, true); assert.equal(res.segments, 2);
    assert.ok(Math.abs(res.seconds - 5.6) < 0.05, `3 + 3 - 0.4 fade, got ${res.seconds}`);
    assert.ok(statSync(out).size > 5000, 'mp4 is non-trivial');
    assert.ok(statSync(poster).size > 1000, 'poster written');
    assert.deepEqual(readdirSync(join(game, 'out')).filter((f) => f.startsWith('demo-tmp-')), [], 'temp dir cleaned');
    assert.equal((r.stderr.match(/segment \d: [1-9]\d* frames/g) ?? []).length, 2, 'both segments captured frames');
    const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' });
    if (p.status === 0) assert.ok(Math.abs(Number(p.stdout) - 5.6) < 0.3, `duration ${p.stdout}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
