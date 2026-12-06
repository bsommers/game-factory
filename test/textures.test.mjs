// textures.*: offline tests. fetch runs against a 127.0.0.1 mock of the Poly Haven and ambientCG APIs; variant,
// audit and from-image use tiny PNG fixtures generated here (ImageMagick-dependent parts skip when it is absent).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { deflateRawSync, crc32 } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { buildRegistry } from '../factory-core/index.mjs';
import { RISK } from '../factory-core/risk.mjs';
import { createPolicy } from '../factory-core/policy.mjs';
import { validate } from '../factory-core/schema.mjs';
import { scratchDir } from '../factory-core/scratch.mjs';
import { encodePng, decodePng, imageSize } from '../factory-core/textures/png.mjs';
import { findMagick } from '../factory-core/textures/magick.mjs';
import { unzipEntries, KNOWN_HOSTS } from '../factory-core/textures/fetch.mjs';
import { listPresets, loadPreset } from '../factory-core/textures/index.mjs';

const base = mkdtempSync(join(scratchDir({ create: true }), 'textures-'));
process.on('exit', () => rmSync(base, { recursive: true, force: true }));
const tmp = (n) => { const d = join(base, n); mkdirSync(d, { recursive: true }); return d; };
const reg = buildRegistry(), call = (n, i) => reg.call(n, i);
const IM = findMagick();
const NO_IM = !IM && 'ImageMagick (magick/convert) not installed';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const md5 = (b) => createHash('md5').update(b).digest('hex');

// ---------- fixtures ----------
/** Height field with a few round bumps (0..1). */
function heightField(w, h) {
  const f = new Float32Array(w * h);
  const bumps = [[0.3, 0.3, 0.12], [0.7, 0.35, 0.1], [0.45, 0.72, 0.15], [0.8, 0.8, 0.08]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0; for (const [cx, cy, r] of bumps) { const d = Math.hypot(x / w - cx, y / h - cy) / r; v += Math.exp(-d * d * 2); }
    f[y * w + x] = Math.min(1, v);
  }
  return f;
}
/** Normal map from a height field; dx flips green (DirectX). */
function normalFrom(hf, w, h, dx = false, s = 6) {
  const d = new Uint8Array(w * h * 3), H = (x, y) => hf[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = (H(x + 1, y) - H(x - 1, y)) / 2, gy = (H(x, y + 1) - H(x, y - 1)) / 2;
    let nx = -gx * s, ny = (dx ? -gy : gy) * s, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * w + x) * 3; d[i] = Math.round((nx * 0.5 + 0.5) * 255); d[i + 1] = Math.round((ny * 0.5 + 0.5) * 255); d[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
  }
  return encodePng({ width: w, height: h, channels: 3, data: d });
}
function albedoPng(w, h) {
  const d = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; d[i] = 120 + ((x * 3) % 90); d[i + 1] = 70 + ((y * 5) % 60); d[i + 2] = 50 + (((x + y) * 7) % 40); }
  return encodePng({ width: w, height: h, channels: 3, data: d });
}
const grayPng = (w, h, fn) => { const d = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = fn(x, y); return encodePng({ width: w, height: h, channels: 1, data: d }); };
const mean = (png) => { const p = decodePng(png); let s = 0; for (const v of p.data) s += v; return s / p.data.length; };
function makeSet(dir, name, w = 64) {
  mkdirSync(dir, { recursive: true });
  const hf = heightField(w, w);
  writeFileSync(join(dir, `${name}_albedo.png`), albedoPng(w, w));
  writeFileSync(join(dir, `${name}_normal_gl.png`), normalFrom(hf, w, w));
  writeFileSync(join(dir, `${name}_rough.png`), grayPng(w, w, (x, y) => 150 + ((x + y) % 50)));
  writeFileSync(join(dir, `${name}_ao.png`), grayPng(w, w, (x, y) => Math.round(255 * (0.4 + 0.6 * hf[y * w + x]))));
  return dir;
}
/** Minimal deflate zip writer for the ambientCG mock. */
function zip(entries) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, data] of entries) {
    const comp = deflateRawSync(data), n = Buffer.from(name), c = crc32(data) >>> 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(c, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(c, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, comp); centrals.push(ch, n); off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ---------- registry, risk, presets ----------
test('textures.* are registered with the expected risk classes', () => {
  assert.deepEqual(['textures.audit', 'textures.fetch', 'textures.from-image', 'textures.variant'].map((n) => [n, reg.has(n)]).filter(([, h]) => !h), []);
  assert.equal(RISK['textures.fetch'], 'net'); assert.equal(RISK['textures.variant'], 'write');
  assert.equal(RISK['textures.audit'], 'read'); assert.equal(RISK['textures.from-image'], 'exec');
  assert.match(reg.get('textures.from-image').summary, /EXPERIMENTAL/);
});

test('victorian-london preset: valid sets, several fallback slugs each, covers the look', () => {
  assert.ok(listPresets().includes('victorian-london'));
  const p = loadPreset('victorian-london');
  assert.deepEqual(validate(reg.get('textures.fetch').inputSchema, { sets: p.sets }), []);
  for (const s of p.sets) assert.ok(s.slugs.length >= 3, `${s.name} needs >= 3 fallback slugs`);
  const names = p.sets.map((s) => s.name).join(' ');
  for (const w of ['stock_brick', 'red_brick', 'setts', 'cobbles', 'flagstones', 'mud', 'planks', 'slate', 'stucco', 'iron', 'rope', 'canvas']) assert.match(names, new RegExp(w));
  assert.equal(loadPreset('../etc'), null);
});

test('policy jails the set path of textures.variant', async () => {
  const allowed = tmp('jail-in'), outside = tmp('jail-out');
  const r = buildRegistry().setPolicy(createPolicy({ roots: [allowed] }));
  assert.equal((await r.call('textures.variant', { set: outside, kinds: ['wet'], out: join(allowed, 'o') })).error.code, 'FORBIDDEN');
  assert.equal((await r.call('textures.audit', { dir: outside })).error.code, 'FORBIDDEN');
});

// ---------- fetch (mock server) ----------
async function mockApis() {
  const hits = [];
  const img = (tag) => Buffer.from(`fake-image-bytes-${tag}`);
  let port;
  const url = (p) => `http://127.0.0.1:${port}${p}`;
  const phFiles = (slug, maps) => Object.fromEntries(maps.map(([key, tag]) => [key, { '1k': { jpg: { url: url(`/dl/${slug}_${tag}_1k.jpg`), md5: md5(img(`${slug}-${tag}`)) } }, '2k': { jpg: { url: url(`/dl/${slug}_${tag}_2k.jpg`), md5: md5(img(`${slug}-${tag}-2k`)) } } }]));
  const all = [['Diffuse', 'diff'], ['nor_gl', 'nor_gl'], ['Rough', 'rough'], ['AO', 'ao'], ['Displacement', 'disp'], ['nor_dx', 'nor_dx']];
  const acZip = zip([['AcSet_1K-JPG_Color.jpg', img('ac-color')], ['AcSet_1K-JPG_NormalGL.jpg', img('ac-normal')], ['AcSet_1K-JPG_NormalDX.jpg', img('ac-dx')], ['AcSet_1K-JPG_Roughness.jpg', img('ac-rough')], ['AcSet_1K-JPG_AmbientOcclusion.jpg', img('ac-ao')], ['../../evil.txt', Buffer.from('x')]]);
  const srv = http.createServer((q, s) => {
    hits.push(q.url);
    const j = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/ph/files/good_slug') return j(200, phFiles('good_slug', all));
    if (u.pathname === '/ph/files/no_rough') return j(200, phFiles('no_rough', all.filter(([k]) => k !== 'Rough')));
    if (u.pathname === '/ph/files/bad_md5') { const f = phFiles('bad_md5', all); f.Diffuse['1k'].jpg.md5 = '0'.repeat(32); return j(200, f); }
    if (u.pathname === '/ph/files/evil_host') { const f = phFiles('evil_host', all); f.Diffuse['1k'].jpg.url = 'https://example.invalid/x.jpg'; return j(200, f); }
    if (u.pathname === '/ph/files/redirect_out') { const f = phFiles('redirect_out', all); f.Diffuse['1k'].jpg.url = url('/bounce'); return j(200, f); }
    if (u.pathname === '/bounce') { s.writeHead(302, { location: 'https://example.invalid/stolen.jpg' }); return s.end(); }
    const m = u.pathname.match(/^\/dl\/(.+)_1k\.jpg$/) || u.pathname.match(/^\/dl\/(.+)_2k\.jpg$/);
    if (m) { const two = u.pathname.endsWith('_2k.jpg'); const tag = m[1].replace(/_(diff|nor_gl|rough|ao|disp|nor_dx)$/, '-$1'); s.writeHead(200); return s.end(img(two ? `${tag}-2k` : tag)); }
    if (u.pathname === '/ac/api/v2/full_json') {
      const id = u.searchParams.get('id');
      if (id !== 'AcSet') return j(200, { foundAssets: [] });
      return j(200, { foundAssets: [{ assetId: 'AcSet', downloadFolders: { default: { downloadFiletypeCategories: { zip: { downloads: [{ attribute: '1K-JPG', fullDownloadPath: url('/ac/get?file=AcSet_1K-JPG.zip') }] } } } } }] });
    }
    if (u.pathname === '/ac/get') { s.writeHead(302, { location: url('/cdn/AcSet_1K-JPG.zip') }); return s.end(); }
    if (u.pathname === '/cdn/AcSet_1K-JPG.zip') { s.writeHead(200, { 'content-type': 'application/zip' }); return s.end(acZip); }
    j(404, { error: 'nope' });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port;
  process.env.GF_TEXTURES_POLYHAVEN_API = url('/ph'); process.env.GF_TEXTURES_AMBIENTCG_API = url('/ac');
  return { hits, img, close: () => { srv.close(); srv.closeAllConnections(); delete process.env.GF_TEXTURES_POLYHAVEN_API; delete process.env.GF_TEXTURES_AMBIENTCG_API; } };
}

test('textures.fetch: fallbacks, both sources, manifest with licence/source/sha256, failed[], idempotent, dryRun', async () => {
  const m = await mockApis(), out = tmp('fetch');
  try {
    const sets = [
      { name: 'brick', slugs: ['missing_slug', 'no_rough', 'bad_md5', 'evil_host', 'redirect_out', 'good_slug'] },
      { name: 'rope', source: 'ambientcg', slugs: ['NoSuchSet', 'AcSet'] },
      { name: 'ghost', slugs: ['missing_slug', 'ambientcg:NoSuchSet'] },
    ];
    const dry = await call('textures.fetch', { sets, res: '1k', out, dryRun: true });
    assert.ok(dry.ok, JSON.stringify(dry.error));
    assert.equal(existsSync(join(out, 'MANIFEST.json')), false, 'dryRun writes nothing');
    assert.equal(dry.data.planned.find((p) => p.name === 'brick').slug, 'bad_md5', 'dryRun resolves through the APIs but cannot check md5 without downloading');
    assert.equal(m.hits.filter((h) => h.startsWith('/dl/good_slug')).length, 0, 'dryRun downloads nothing');

    const r = await call('textures.fetch', { sets, res: '1k', out });
    assert.ok(r.ok, JSON.stringify(r.error));
    assert.deepEqual(r.data.fetched.map((f) => [f.name, f.source, f.slug]), [['brick', 'polyhaven', 'good_slug'], ['rope', 'ambientcg', 'AcSet']]);
    for (const map of ['albedo', 'normal_gl', 'rough', 'ao', 'height']) assert.ok(existsSync(join(out, 'brick', `brick_${map}.jpg`)), map);
    assert.equal(readFileSync(join(out, 'brick', 'brick_albedo.jpg'), 'utf8'), 'fake-image-bytes-good_slug-diff');
    assert.equal(readFileSync(join(out, 'rope', 'rope_normal_gl.jpg'), 'utf8'), 'fake-image-bytes-ac-normal', 'NormalGL, not NormalDX');
    assert.deepEqual(readdirSync(join(out, 'rope')).sort(), ['rope_albedo.jpg', 'rope_ao.jpg', 'rope_normal_gl.jpg', 'rope_rough.jpg']);
    assert.equal(existsSync(join(base, 'evil.txt')) || existsSync(join(out, 'evil.txt')), false);

    const man = JSON.parse(readFileSync(join(out, 'MANIFEST.json'), 'utf8'));
    assert.equal(man.license, 'CC0');
    const brick = man.entries.find((e) => e.name === 'brick');
    assert.equal(brick.license, 'CC0'); assert.equal(brick.slug, 'good_slug'); assert.equal(brick.sourceUrl, 'https://polyhaven.com/a/good_slug');
    for (const f of brick.files) assert.equal(f.sha256, sha(readFileSync(join(out, f.file))));
    const reasons = Object.fromEntries(brick.skipped.map((t) => [t.slug, t.reason]));
    assert.match(reasons.missing_slug, /404/); assert.match(reasons.no_rough, /missing rough/); assert.match(reasons.bad_md5, /md5/);
    assert.match(reasons.evil_host, /host not allowed/); assert.match(reasons.redirect_out, /host not allowed/);
    assert.equal(man.entries.find((e) => e.name === 'rope').sourceUrl, 'https://ambientcg.com/view?id=AcSet');
    assert.deepEqual(man.failed.map((f) => f.name), ['ghost']);
    assert.equal(man.failed[0].tried.length, 2);
    assert.ok(!m.hits.some((h) => h.includes('stolen')), 'redirect target off the allowlist is never requested');

    const before = m.hits.length;
    const again = await call('textures.fetch', { sets: sets.slice(0, 2), res: '1k', out });
    assert.deepEqual(again.data.reused.sort(), ['brick', 'rope']);
    assert.equal(m.hits.length, before, 'second run makes no requests');
    const man2 = JSON.parse(readFileSync(join(out, 'MANIFEST.json'), 'utf8'));
    assert.deepEqual(man2.entries, man.entries); assert.deepEqual(man2.failed.map((f) => f.name), ['ghost'], 'earlier failures stay listed');

    const allBad = await call('textures.fetch', { sets: [{ name: 'nope', slugs: ['missing_slug'] }], res: '1k', out: tmp('fetch-bad') });
    assert.equal(allBad.error.code, 'TASK_FAILED');
  } finally { m.close(); }
});

test('textures.fetch: only loopback API overrides; known hosts only', async () => {
  process.env.GF_TEXTURES_POLYHAVEN_API = 'https://evil.example.com';
  try { assert.equal((await call('textures.fetch', { sets: [{ name: 'a', slugs: ['b'] }], out: tmp('f2') })).error.code, 'BAD_INPUT'); }
  finally { delete process.env.GF_TEXTURES_POLYHAVEN_API; }
  assert.deepEqual(KNOWN_HOSTS.sort(), ['acg-download.struffelproductions.com', 'ambientcg.com', 'api.polyhaven.com', 'dl.polyhaven.org']);
  assert.equal((await call('textures.fetch', { preset: 'nope', out: tmp('f3') })).error.code, 'NOT_FOUND');
  assert.equal((await call('textures.fetch', { out: tmp('f4') })).error.code, 'BAD_INPUT');
  assert.equal((await call('textures.fetch', { sets: [{ name: 'Bad Name', slugs: ['x'] }] })).error.code, 'BAD_INPUT');
});

test('unzipEntries reads stored names only through the filter', () => {
  const z = zip([['a_Color.jpg', Buffer.from('c')], ['b.txt', Buffer.from('b')]]);
  assert.deepEqual(unzipEntries(z, (n) => n.endsWith('.jpg')).map((e) => [e.name, e.data.toString()]), [['a_Color.jpg', 'c']]);
  assert.throws(() => unzipEntries(Buffer.from('not a zip at all, definitely not'), () => true), /not a zip/);
});

test('legacy tools/fetch_textures.mjs still parses', () => {
  execFileSync(process.execPath, ['--check', join(import.meta.dirname, '..', 'tools', 'fetch_textures.mjs')]);
});

// ---------- png helpers ----------
test('png encode/decode round trip and header sizes', () => {
  const p = albedoPng(16, 8), d = decodePng(p);
  assert.equal(d.width, 16); assert.equal(d.height, 8); assert.equal(d.channels, 3);
  assert.deepEqual(imageSize(p), { width: 16, height: 8, format: 'png' });
  assert.equal(sha(albedoPng(16, 8)), sha(p), 'deterministic bytes');
});

// ---------- variant ----------
test('textures.variant: all four kinds, expected direction, deterministic bytes', { skip: NO_IM, timeout: 120000 }, async () => {
  const set = makeSet(tmp('vset'), 'brick');
  const o1 = join(base, 'v1'), o2 = join(base, 'v2');
  const r1 = await call('textures.variant', { set, kinds: ['wet', 'soot', 'grime', 'damp'], out: o1, params: { seed: 7 } });
  assert.ok(r1.ok, JSON.stringify(r1.error));
  const r2 = await call('textures.variant', { set, kinds: ['wet', 'soot', 'grime', 'damp'], out: o2, params: { seed: 7 } });
  assert.ok(r2.ok);
  const files = readdirSync(o1).filter((f) => f.endsWith('.png')).sort();
  assert.deepEqual(files, ['brick_damp_albedo.png', 'brick_damp_mask.png', 'brick_damp_rough.png', 'brick_grime_albedo.png', 'brick_grime_mask.png', 'brick_soot_albedo.png', 'brick_soot_mask.png', 'brick_wet_albedo.png', 'brick_wet_rough.png']);
  for (const f of files) assert.equal(sha(readFileSync(join(o1, f))), sha(readFileSync(join(o2, f))), `${f} not deterministic`);
  const base0 = mean(readFileSync(join(set, 'brick_albedo.png'))), rough0 = mean(readFileSync(join(set, 'brick_rough.png')));
  const m = (f) => mean(readFileSync(join(o1, f)));
  assert.ok(m('brick_wet_albedo.png') < base0 * 0.85, 'wet darkens albedo');
  assert.ok(m('brick_wet_rough.png') < rough0 * 0.6, 'wet drops roughness');
  assert.ok(m('brick_soot_albedo.png') < base0, 'soot darkens');
  assert.ok(m('brick_grime_albedo.png') < base0, 'grime darkens');
  const dm = decodePng(readFileSync(join(o1, 'brick_damp_mask.png'))), row = (y) => { let s = 0; for (let x = 0; x < dm.width; x++) s += dm.data[y * dm.width + x]; return s / dm.width; };
  assert.ok(row(dm.height - 1) > 200 && row(0) < 10, `damp rises from the bottom (bottom ${row(dm.height - 1)}, top ${row(0)})`);
  const sm = decodePng(readFileSync(join(o1, 'brick_soot_mask.png')));
  const col = (x) => { let s = 0; for (let y = 0; y < sm.height; y++) s += sm.data[y * sm.width + x]; return s / sm.height; };
  const cols = Array.from({ length: sm.width }, (_, x) => col(x)), spread = Math.max(...cols) - Math.min(...cols);
  assert.ok(spread > 30, 'soot mask has vertical streaks (columns differ)');
  // grime is cavity weighted: darker AO -> stronger mask
  const gm = decodePng(readFileSync(join(o1, 'brick_grime_mask.png'))), ao = decodePng(readFileSync(join(set, 'brick_ao.png')));
  let lo = 0, hi = 0, nl = 0, nh = 0; for (let i = 0; i < ao.data.length; i++) { if (ao.data[i] < 140) { lo += gm.data[i]; nl++; } else if (ao.data[i] > 230) { hi += gm.data[i]; nh++; } }
  assert.ok(lo / nl > hi / nh + 20, 'grime mask follows cavities');
  const v = JSON.parse(readFileSync(join(o1, 'VARIANTS.json'), 'utf8'));
  assert.equal(v.sets.brick.variants.length, 4);
  // other seed -> different soot; existing output -> EXISTS
  const r3 = await call('textures.variant', { set, kinds: ['soot'], out: join(base, 'v3'), params: { seed: 8 } });
  assert.notEqual(sha(readFileSync(join(base, 'v3', 'brick_soot_mask.png'))), sha(readFileSync(join(o1, 'brick_soot_mask.png'))));
  assert.ok(r3.ok);
  assert.equal((await call('textures.variant', { set, kinds: ['wet'], out: o1 })).error.code, 'EXISTS');
  assert.ok((await call('textures.variant', { set, kinds: ['wet'], out: o1, overwrite: true })).ok);
});

test('textures.variant: bad inputs', async () => {
  assert.equal((await call('textures.variant', { set: join(base, 'none'), kinds: ['wet'] })).error.code, 'NOT_FOUND');
  assert.equal((await call('textures.variant', { set: base, kinds: ['rainbow'] })).error.code, 'BAD_INPUT');
  assert.equal((await call('textures.variant', { set: base, kinds: ['wet', 'wet'] })).error.code, 'BAD_INPUT');
  if (!IM) return;
  assert.equal((await call('textures.variant', { set: tmp('empty-set'), kinds: ['wet'] })).error.code, 'NOT_FOUND');
});

// ---------- audit ----------
test('textures.audit: clean set passes and reads as OpenGL; DirectX, non-POT, missing maps and licence are flagged', async () => {
  const root = tmp('audit');
  makeSet(join(root, 'good'), 'good');
  const dx = makeSet(join(root, 'dxset'), 'dxset');
  writeFileSync(join(dx, 'dxset_normal_gl.png'), normalFrom(heightField(64, 64), 64, 64, true));
  writeFileSync(join(root, 'MANIFEST.json'), JSON.stringify({ license: 'CC0', entries: [{ name: 'good', license: 'CC0', sourceUrl: 'https://polyhaven.com/a/x' }, { name: 'dxset', license: 'CC0' }] }));
  const ok1 = await call('textures.audit', { manifest: join(root, 'MANIFEST.json') });
  assert.ok(ok1.ok, JSON.stringify(ok1.data?.findings || ok1.error));
  const good = ok1.data.sets.find((s) => s.name === 'good');
  assert.equal(good.maps.normal.convention.guess, 'gl'); assert.ok(good.maps.normal.convention.confidence > 0.3);
  assert.equal(good.license.license, 'CC0');
  const dxFind = ok1.data.findings.find((f) => f.set === 'dxset' && f.check === 'normal-convention');
  assert.equal(dxFind?.level, 'warn'); assert.match(dxFind.message, /DirectX.*named _gl/);

  const bad = join(root, 'bad'); mkdirSync(bad);
  writeFileSync(join(bad, 'odd_albedo.png'), albedoPng(48, 48));
  const r = await call('textures.audit', { dir: root, budgets: { targetSize: 32, maxSize: 4096 } });
  assert.equal(r.error.code, 'TASK_FAILED');
  const rep = r.error.details, f = (check) => rep.findings.filter((x) => x.set === 'odd' && x.check === check);
  assert.equal(f('power-of-two')[0].level, 'error');
  assert.match(f('missing-maps')[0].message, /normal, rough/);
  assert.equal(f('licence')[0].level, 'error');
  assert.ok(rep.findings.some((x) => x.set === 'good' && x.check === 'budget' && x.level === 'warn'), 'over target size warns');
  const r2 = await call('textures.audit', { dir: root, budgets: { maxSize: 32 } });
  assert.ok(r2.error.details.findings.some((x) => x.set === 'good' && x.check === 'budget' && x.level === 'error'));
  assert.equal((await call('textures.audit', { dir: root, manifest: join(root, 'MANIFEST.json') })).error.code, 'BAD_INPUT');
  assert.equal((await call('textures.audit', { dir: join(root, 'nope') })).error.code, 'NOT_FOUND');
});

test('textures.audit: variant sets are exempt from missing maps and inherit the base licence', { skip: NO_IM, timeout: 60000 }, async () => {
  const root = tmp('audit-var'), set = makeSet(join(root, 'stone'), 'stone');
  writeFileSync(join(root, 'MANIFEST.json'), JSON.stringify({ entries: [{ name: 'stone', license: 'CC0' }] }));
  assert.ok((await call('textures.variant', { set, kinds: ['wet', 'damp'] })).ok);
  const r = await call('textures.audit', { dir: root });
  assert.ok(r.ok, JSON.stringify(r.data?.findings || r.error));
  const wet = r.data.sets.find((s) => s.name === 'stone_wet');
  assert.equal(wet.variantOf, 'stone'); assert.equal(wet.license.inherited, true);
});

// ---------- from-image ----------
function photoPng(w, h) {
  const d = new Uint8Array(w * h * 3), hf = heightField(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3, g = (x / w) * 120 + (y / h) * 60, b = hf[y * w + x] * 70; d[i] = g + b; d[i + 1] = g * 0.8 + b; d[i + 2] = g * 0.6 + b; }
  return encodePng({ width: w, height: h, channels: 3, data: d });
}

test('textures.from-image (PNG at size, no ImageMagick): seamless tile, GL normal, deterministic, audit agrees', async () => {
  const src = join(tmp('fi-src'), 'wall photo.png'); writeFileSync(src, photoPng(64, 64));
  const o1 = join(base, 'fi1'), o2 = join(base, 'fi2');
  const r = await call('textures.from-image', { image: src, out: o1, size: 64 });
  assert.ok(r.ok, JSON.stringify(r.error));
  assert.equal(r.data.name, 'wall_photo'); assert.equal(r.data.experimental, true);
  assert.ok(r.data.seam.before > 3 && r.data.seam.after < 1.5, JSON.stringify(r.data.seam));
  for (const m of ['albedo', 'normal_gl', 'rough', 'ao', 'height']) assert.ok(existsSync(join(o1, `wall_photo_${m}.png`)), m);
  await call('textures.from-image', { image: src, out: o2, size: 64 });
  for (const f of readdirSync(o1)) assert.equal(sha(readFileSync(join(o1, f))), sha(readFileSync(join(o2, f))), f);
  assert.equal((await call('textures.from-image', { image: src, out: o1, size: 64 })).error.code, 'EXISTS');
  const a = await call('textures.audit', { dir: o1 });
  assert.ok(a.ok, JSON.stringify(a.data?.findings || a.error));
  assert.equal(a.data.sets[0].maps.normal.convention.guess, 'gl');
  assert.ok(a.data.findings.some((f) => f.check === 'licence' && f.level === 'warn'));
  assert.equal((await call('textures.from-image', { image: join(base, 'none.png'), out: o1 })).error.code, 'NOT_FOUND');
  assert.equal((await call('textures.from-image', { image: src, out: o1, size: 100 })).error.code, 'BAD_INPUT');
});

test('textures.from-image via ImageMagick: crops and resizes a non-square image', { skip: NO_IM, timeout: 60000 }, async () => {
  const src = join(tmp('fi-im'), 'wide.png'); writeFileSync(src, photoPng(96, 48));
  const r = await call('textures.from-image', { image: src, out: join(base, 'fi3'), size: 64, name: 'wide' });
  assert.ok(r.ok, JSON.stringify(r.error));
  assert.deepEqual(imageSize(readFileSync(join(base, 'fi3', 'wide_albedo.png'))), { width: 64, height: 64, format: 'png' });
});
