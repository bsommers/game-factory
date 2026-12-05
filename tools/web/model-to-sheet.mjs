#!/usr/bin/env node
// GLB/glTF -> sprite sheet in the sprite-override format (headless Chrome + the game's vendored three.js, zero npm deps).
//   node tools/model-to-sheet.mjs --model assets/ned.glb --out out/sheets [--id ned] [--frames 8] [--fps 12]
//     [--map idle=Idle,walk=Walk,attack1=Punch] [--frame-height 256] [--frame-width W] [--yaw 0] [--vendor vendor/three] [--gpu swiftshader]
//     [--supersample 2] [--stamps stamps.json]
// Orthographic side camera looking along +x (a model facing +z, the glTF convention, faces screen-right; --yaw rotates the model about Y),
// transparent background. One row per pose: --map pose=ClipName (exact then case-insensitive substring match); without --map every clip
// becomes a pose named after it (lowercased). A GLB with no clips renders one rest-pose row named "idle". Frames sample each clip at
// t = i/N * duration. Scale is fixed for the whole sheet (union bounding box over all poses), feet on a common ground line.
// Writes <out>/<id>.sheet.png and <out>/<id>.sheet.json ({frameW, frameH, anchorX, anchorY, poses:{<pose>:{row, frames, fps}}}).
// --supersample N (1-4, default 1): render each frame at N x the size and smooth-downscale it (render at 2x then halve = clean edges and
// readable small details at sheet size). --stamps FILE: pixel-snapped bitmap post-stamps painted on the FINAL sheet pixels after the downscale
// (never resampled, so small lettering / badges / eyes stay crisp). FILE is a JSON array (or {"stamps":[...]}) of
//   {"x":10,"y":40,"px":1,"at":"frame"|"anchor","poses":["idle"],"frames":[0,1],"pal":{"#":"#ffffff","o":"#202020"},"rows":["#o#","o#o"]}
// Each row char maps to a colour via pal (chars not in pal are transparent); every char is px x px sheet pixels; x,y are snapped to the px grid.
// at "frame" (default): x,y from the frame's top-left; "anchor": from the feet anchor (anchorX, anchorY). poses/frames limit where it is stamped.
// three.js is looked up at --vendor, $THREE_VENDOR, <game root>/vendor/three (the layout glb-preview.mjs uses); no CDN.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIME } from './serve.mjs';
import { runNode } from './vector-sheet.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const HEX = /^#[0-9a-fA-F]{6}$/;
/** Validate a stamp list (throws Error with a readable message). Returns the normalised list. */
export function parseStamps(json) {
  const list = Array.isArray(json) ? json : json?.stamps;
  if (!Array.isArray(list)) throw new Error('stamps: expected a JSON array (or {"stamps":[...]})');
  return list.map((m, i) => {
    const bad = (why) => new Error(`stamps[${i}]: ${why}`);
    if (!m || typeof m !== 'object') throw bad('not an object');
    const { x, y, px = 1, at = 'frame', pal, rows, poses, frames } = m;
    if (!Number.isInteger(x) || !Number.isInteger(y)) throw bad('x and y must be integers (sheet px)');
    if (!Number.isInteger(px) || px < 1 || px > 16) throw bad('px must be an integer 1..16');
    if (at !== 'frame' && at !== 'anchor') throw bad('at must be "frame" or "anchor"');
    if (!pal || typeof pal !== 'object' || !Object.values(pal).length || !Object.values(pal).every((c) => HEX.test(c))) throw bad('pal must map chars to #rrggbb');
    if (!Array.isArray(rows) || !rows.length || !rows.every((r) => typeof r === 'string' && r.length === rows[0].length && r.length > 0)) throw bad('rows must be equal-length non-empty strings');
    if (poses !== undefined && !(Array.isArray(poses) && poses.every((p) => typeof p === 'string'))) throw bad('poses must be an array of pose names');
    if (frames !== undefined && !(Array.isArray(frames) && frames.every((n) => Number.isInteger(n) && n >= 0))) throw bad('frames must be an array of frame indices');
    return { x, y, px, at, pal, rows, poses, frames };
  });
}

/**
 * Paint bitmap stamps onto a decoded RGBA sheet, in place. Pure and dependency-free (also injected into the render page via toString()).
 * img = {w, h, data: RGBA bytes}; layout = {frameW, frameH, anchorX, anchorY, frames, poses: {name: {row}}}.
 * Every stamped pixel is opaque and lands on integer sheet coordinates: the origin is snapped to the stamp's px grid, so nothing is resampled.
 * Returns the number of pixels written.
 */
export function stampBitmaps(img, stamps, layout) {
  const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  let n = 0;
  for (const m of stamps) {
    const px = m.px || 1, pal = {};
    for (const k of Object.keys(m.pal)) pal[k] = hex(m.pal[k]);
    for (const [pose, info] of Object.entries(layout.poses)) {
      if (m.poses && !m.poses.includes(pose)) continue;
      for (let fi = 0; fi < layout.frames; fi++) {
        if (m.frames && !m.frames.includes(fi)) continue;
        const bx = fi * layout.frameW + (m.at === 'anchor' ? layout.anchorX : 0), by = info.row * layout.frameH + (m.at === 'anchor' ? layout.anchorY : 0);
        const x0 = bx + px * Math.round(m.x / px), y0 = by + px * Math.round(m.y / px);
        m.rows.forEach((row, gy) => { for (let gx = 0; gx < row.length; gx++) {
          const c = pal[row[gx]]; if (!c) continue;
          for (let y = y0 + gy * px; y < y0 + (gy + 1) * px; y++) for (let x = x0 + gx * px; x < x0 + (gx + 1) * px; x++) {
            if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
            const i = (y * img.w + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = 255; n++;
          }
        } });
      }
    }
  }
  return n;
}

const PAGE = `<!doctype html><meta charset="utf-8"><body><script type="importmap">{"imports":{"three":"/__three/build/three.module.js","three/addons/":"/__three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const cfg = await (await fetch('/__cfg.json')).json();
const stampBitmaps = ${'${STAMP_FN}'};
const save = (name, body) => fetch('/__save/' + name, { method: 'POST', body });
try {
  const gltf = await new GLTFLoader().loadAsync('/__model/' + cfg.modelName);
  const model = gltf.scene; model.rotation.y = cfg.yaw * Math.PI / 180;
  const scene = new THREE.Scene(); scene.add(model);
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setClearColor(0x000000, 0);
  scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(-3, 5, 2); scene.add(sun); scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const mixer = new THREE.AnimationMixer(model), clips = gltf.animations || [];
  const byName = (n) => clips.find((c) => c.name === n) || clips.find((c) => c.name.toLowerCase() === n.toLowerCase()) || clips.find((c) => c.name.toLowerCase().includes(n.toLowerCase()));
  let rows = [];
  if (!clips.length) rows = [{ pose: 'idle', clip: null }];
  else if (cfg.map) { for (const [pose, name] of cfg.map) { const c = byName(name); if (c) rows.push({ pose, clip: c }); else console.warn('no clip matches ' + pose + '=' + name); } }
  else rows = clips.map((c) => ({ pose: (c.name || 'clip').toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'clip', clip: c }));
  const warnings = [];
  if (cfg.map && !rows.length) throw new Error('no --map entry matched a clip; clips: ' + clips.map((c) => c.name).join(', '));
  const N = cfg.frames, tOf = (row, i) => row.clip ? (i / N) * row.clip.duration : 0;
  const pose = (row, i) => { mixer.stopAllAction(); if (row.clip) { mixer.clipAction(row.clip).play(); mixer.setTime(tOf(row, i)); } model.updateMatrixWorld(true); };
  // pass 1: union bounding box over every sampled frame
  const U = new THREE.Box3(), b = new THREE.Box3();
  for (const row of rows) for (let i = 0; i < N; i++) { pose(row, i); b.setFromObject(model, true); if (!b.isEmpty()) U.union(b); }
  if (U.isEmpty()) throw new Error('model has no geometry');
  const sz = U.getSize(new THREE.Vector3()), ctr = U.getCenter(new THREE.Vector3());
  const fh = cfg.frameHeight, padPx = Math.round(fh * 0.06), ppu = (fh - 2 * padPx) / sz.y; // pixels per world unit
  const fw = cfg.frameWidth || Math.max(Math.round(sz.z * ppu + 2 * padPx), Math.round(fh * 0.75));
  const halfW = fw / ppu / 2, cam = new THREE.OrthographicCamera(-halfW, halfW, U.min.y + (fh - padPx) / ppu, U.min.y - padPx / ppu, 0.01, 1000);
  const span = Math.max(sz.x, sz.y, sz.z) * 4 + 10;
  cam.position.set(ctr.x - span, 0, ctr.z); cam.up.set(0, 1, 0); cam.lookAt(ctr.x, 0, ctr.z); // looks along +x; screen-right = +z
  cam.position.y = 0; cam.lookAt(new THREE.Vector3(ctr.x, 0, ctr.z)); cam.updateProjectionMatrix();
  const S = cfg.supersample; r.setPixelRatio(1); r.setSize(fw * S, fh * S, false);
  const c = document.createElement('canvas'); c.width = fw * N; c.height = fh * rows.length; const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  rows.forEach((row, ri) => { for (let i = 0; i < N; i++) { pose(row, i); r.render(scene, cam); g.drawImage(r.domElement, i * fw, ri * fh, fw, fh); } });
  const meta = { frameW: fw, frameH: fh, anchorX: Math.floor(fw / 2), anchorY: fh - padPx, poses: {} };
  rows.forEach((row, ri) => { meta.poses[row.pose] = { row: ri, frames: N, fps: cfg.fps }; });
  meta.clips = clips.map((c) => c.name);
  if (cfg.stamps.length) { const id = g.getImageData(0, 0, c.width, c.height); stampBitmaps({ w: c.width, h: c.height, data: id.data }, cfg.stamps, { frameW: fw, frameH: fh, anchorX: meta.anchorX, anchorY: meta.anchorY, frames: N, poses: meta.poses }); g.putImageData(id, 0, 0); }
  await save(cfg.id + '.sheet.png', c.toDataURL('image/png')); await save(cfg.id + '.sheet.json', JSON.stringify(meta, null, 2));
  window.__done = true;
} catch (e) { window.__error = String(e && e.stack || e); }
</script>`;

function parse(argv) {
  const o = { frames: 8, fps: 12, frameHeight: 256, yaw: 0, gpu: 'swiftshader', timeout: 120000 };
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (!a.startsWith('--')) continue; o[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i]; }
  o.supersample = o.supersample === undefined ? 1 : Number(o.supersample);
  for (const k of ['frames', 'fps', 'frameHeight', 'yaw', 'timeout']) o[k] = Number(o[k]);
  if (o.frameWidth) o.frameWidth = Number(o.frameWidth);
  return o;
}

export async function main(argv = process.argv.slice(2)) {
  const o = parse(argv);
  if (!o.model || !o.out || !(o.frames >= 1) || !(o.frameHeight >= 16)) { console.error('usage: node tools/model-to-sheet.mjs --model <file.glb|gltf> --out <dir> [--id name] [--frames 8] [--fps 12] [--map idle=Idle,walk=Walk] [--frame-height 256] [--frame-width W] [--yaw 0] [--vendor dir] [--supersample 1-4] [--stamps stamps.json]'); return 2; }
  if (!(Number.isInteger(o.supersample) && o.supersample >= 1 && o.supersample <= 4)) { console.error('bad --supersample (integer 1..4)'); return 2; }
  const model = path.resolve(o.model);
  if (!fs.existsSync(model)) { console.error('model not found: ' + model); return 3; }
  const vendors = [o.vendor, process.env.THREE_VENDOR, path.resolve(here, '../vendor/three'), path.resolve(process.cwd(), 'vendor/three')].filter(Boolean).map((p) => path.resolve(p));
  const vendor = vendors.find((v) => fs.existsSync(path.join(v, 'build/three.module.js')));
  if (!vendor) { console.error('three.js not found (looked in: ' + vendors.join(', ') + '). Vendor it at <game>/vendor/three or pass --vendor <dir> / THREE_VENDOR.'); return 3; }
  const id = o.id || path.basename(model).replace(/\.(glb|gltf)$/i, '');
  if (!/^[\w.-]+$/.test(id) || id.startsWith('.')) { console.error('bad --id ' + id); return 2; }
  let map = null;
  if (o.map) { map = o.map.split(',').map((s) => s.split('=').map((x) => x.trim())).filter((p) => p[0] && p[1]); if (!map.length || map.some((p) => !/^[\w-]+$/.test(p[0]))) { console.error('bad --map; expected pose=Clip,pose=Clip'); return 2; } }
  let stamps = [];
  if (o.stamps) {
    if (!fs.existsSync(o.stamps)) { console.error('stamps file not found: ' + o.stamps); return 3; }
    try { stamps = parseStamps(JSON.parse(fs.readFileSync(o.stamps, 'utf8'))); } catch (e) { console.error('bad --stamps: ' + e.message); return 2; }
  }
  const out = path.resolve(o.out); fs.mkdirSync(out, { recursive: true });
  // a glTF may reference sibling .bin/textures: serve the model's directory
  const modelDir = path.dirname(model), modelName = path.basename(model);
  const cfg = { id, modelName, frames: Math.floor(o.frames), fps: o.fps, frameHeight: Math.floor(o.frameHeight), frameWidth: o.frameWidth || null, yaw: o.yaw, map, supersample: o.supersample, stamps };
  const serveFrom = (root, p, res) => {
    const file = path.join(root, p);
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end('forbidden'); return; }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || (/\.glb$/i.test(file) ? 'model/gltf-binary' : 'application/octet-stream') }).end(fs.readFileSync(file));
  };
  const srv = http.createServer((req, res) => {
    try {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (req.method === 'POST' && p.startsWith('/__save/')) {
        const name = path.basename(p.slice(8)); if (!/^[\w.-]+$/.test(name) || name.startsWith('.')) { res.writeHead(400).end(); return; }
        const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
          let buf = Buffer.concat(chunks); if (name.endsWith('.png')) buf = Buffer.from(buf.toString().replace(/^data:image\/png;base64,/, ''), 'base64');
          fs.writeFileSync(path.join(out, name), buf); res.writeHead(200).end('ok');
        }); return;
      }
      if (p === '/__sheet.html') { res.writeHead(200, { 'content-type': MIME['.html'] }).end(PAGE.replace('${STAMP_FN}', () => stampBitmaps.toString())); return; }
      if (p === '/__cfg.json') { res.writeHead(200, { 'content-type': MIME['.json'] }).end(JSON.stringify(cfg)); return; }
      if (p.startsWith('/__three/')) return serveFrom(vendor, p.slice(8), res);
      if (p.startsWith('/__model/')) return serveFrom(modelDir, p.slice(8), res);
      res.writeHead(404).end('not found');
    } catch (e) { res.writeHead(500).end(String(e.message)); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  let code = 0;
  try {
    const r = await runNode([path.join(here, 'shot.mjs'), '--url', `http://127.0.0.1:${srv.address().port}/__sheet.html`, '--out', path.join(out, '.page.png'), '--size', '320x200',
      '--gpu', o.gpu, '--wait-for', 'window.__done||window.__error', '--eval', 'window.__error||"ok"', '--timeout', String(o.timeout)]);
    fs.rmSync(path.join(out, '.page.png'), { force: true });
    if (!(r.status === 0 && /"eval": "ok"/.test(r.stdout))) { console.error('model-to-sheet: render failed\n' + (r.stdout + r.stderr).slice(-700)); code = 1; }
  } finally { srv.close(); }
  if (code) return code;
  const meta = JSON.parse(fs.readFileSync(path.join(out, id + '.sheet.json'), 'utf8'));
  console.log(`ok   ${path.join(o.out, id + '.sheet.png')}  ${Object.keys(meta.poses).join(',')} x ${o.frames} frames @ ${meta.frameW}x${meta.frameH}${meta.clips.length ? '' : ' (no clips: rest pose)'}`);
  return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { process.exitCode = await main(); process.exit(process.exitCode); }
