#!/usr/bin/env node
// Render a vector CHARS module to per-character sprite sheets via headless Chrome (zero deps).
//   node tools/vector-sheet.mjs --module src/art/chars/heroes.js --out out/sheets
//     [--poses idle,walk,...] [--poses-module src/art/biped.js] [--frames 8] [--fps 12] [--scale 1] [--frame WxH]
//     [--ids a,b] [--variant v] [--gpu swiftshader|vulkan|gl|none] [--timeout ms]
// The module exports CHARS: [{id, name, height, width, draw(ctx, a)}], a = {pose, phase, t, face, flash, variant, hp01}; characters draw
// facing right with feet at (0,0), up is -y. Writes <out>/<id>.sheet.png (one row per pose, N frames sampling phase 0..1, transparent),
// <out>/<id>.sheet.json ({frameW, frameH, anchorX, anchorY, poses:{<pose>:{row, frames, fps}}}: the sprite-override format) and
// <out>/contact.png (all characters, idle). The module is served from its repo root (nearest package.json upward), so relative imports work.
// An empty or missing CHARS is not an error: nothing is written except a note, exit 0.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MIME } from './serve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_POSES = ['idle', 'walk', 'attack1', 'attack2', 'attack3', 'jump', 'jumpAttack', 'hurt', 'down', 'getup', 'ko', 'special', 'throw', 'taunt', 'calm', 'enter'];

export function findRoot(file) {
  let d = path.dirname(path.resolve(file));
  for (let p = d; ; p = path.dirname(p)) { if (fs.existsSync(path.join(p, 'package.json'))) return p; if (p === path.dirname(p)) return d; }
}

// The page runs in Chrome: imports the module, draws, and POSTs PNGs/JSON back to the server below.
const PAGE = `<!doctype html><meta charset="utf-8"><body><script type="module">
const cfg = await (await fetch('/__cfg.json')).json();
const save = (name, body) => fetch('/__save/' + name, { method: 'POST', body });
const dataOf = (c) => c.toDataURL('image/png');
try {
  const mod = await import(cfg.module);
  const chars = (mod.CHARS || mod.default || []).filter((c) => c && typeof c.draw === 'function' && (!cfg.ids || cfg.ids.includes(c.id)));
  let poses = cfg.poses;
  if (!poses && cfg.posesModule) poses = (await import(cfg.posesModule)).POSES;
  poses = poses || cfg.defaultPoses;
  const report = { chars: [], errors: [] };
  const S = cfg.scale, N = cfg.frames;
  const cells = [];
  for (const ch of chars) {
    const h = ch.height || 160, w = ch.width || h * 0.4;
    let fw = Math.ceil(Math.max(w * 1.8, h * 1.15)), fh = Math.ceil(h * 1.4);
    if (cfg.frame) [fw, fh] = cfg.frame;
    const pad = Math.ceil(fh * 0.07), ax = Math.floor(fw / 2), ay = fh - pad;
    const c = document.createElement('canvas'); c.width = fw * N * S; c.height = fh * poses.length * S;
    const g = c.getContext('2d'); const meta = { frameW: fw * S, frameH: fh * S, anchorX: ax * S, anchorY: ay * S, poses: {} };
    poses.forEach((pose, row) => {
      meta.poses[pose] = { row, frames: N, fps: cfg.fps };
      for (let i = 0; i < N; i++) {
        const phase = i / N;
        g.save(); g.beginPath(); g.rect(i * fw * S, row * fh * S, fw * S, fh * S); g.clip();
        g.translate((i * fw + ax) * S, (row * fh + ay) * S); g.scale(S, S);
        try { g.save(); ch.draw(g, { pose, phase, t: phase, face: 1, flash: 0, variant: cfg.variant, hp01: 1 }); g.restore(); }
        catch (e) { report.errors.push(ch.id + '/' + pose + ': ' + e.message); }
        g.restore();
      }
    });
    await save(ch.id + '.sheet.png', dataOf(c)); await save(ch.id + '.sheet.json', JSON.stringify(meta, null, 2));
    report.chars.push({ id: ch.id, name: ch.name || ch.id, ...meta, poseCount: poses.length });
    cells.push({ ch, fw, fh, ax, ay, c, meta });
  }
  if (cells.length) {
    const cell = 220, cols = Math.min(cells.length, 8), rows = Math.ceil(cells.length / cols);
    const cc = document.createElement('canvas'); cc.width = cols * cell; cc.height = rows * (cell + 24);
    const g = cc.getContext('2d'); g.fillStyle = '#c9c4bb'; g.fillRect(0, 0, cc.width, cc.height);
    g.font = '13px sans-serif'; g.textAlign = 'center';
    cells.forEach(({ ch, fw, fh, ax, ay, c, meta }, i) => {
      const x = (i % cols) * cell, y = Math.floor(i / cols) * (cell + 24), k = Math.min(1, (cell - 10) / (fh * S)), row = Math.max(0, poses.indexOf('idle')) , fi = Math.floor(N * 0.45);
      g.drawImage(c, (fi * fw) * S, row * fh * S, fw * S, fh * S, x + (cell - fw * S * k) / 2, y + 4, fw * S * k, fh * S * k);
      g.fillStyle = '#111'; g.fillText(ch.id + ' (' + (ch.height || '?') + 'px)', x + cell / 2, y + cell + 14);
    });
    await save('contact.png', dataOf(cc));
  }
  await save('report.json', JSON.stringify(report));
  window.__done = true;
} catch (e) { window.__error = String(e && e.stack || e); }
</script>`;

// async (not spawnSync): this process must keep serving the page while Chrome runs
export function runNode(args) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] }); let stdout = '', stderr = '';
    c.stdout.on('data', (d) => { stdout += d; }); c.stderr.on('data', (d) => { stderr += d; });
    c.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function parse(argv) {
  const o = { frames: 8, fps: 12, scale: 1, gpu: 'swiftshader', timeout: 120000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (!a.startsWith('--')) continue;
    const k = a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase()); o[k] = argv[++i];
  }
  for (const k of ['frames', 'fps', 'scale', 'timeout']) o[k] = Number(o[k]);
  return o;
}

export async function main(argv = process.argv.slice(2)) {
  const o = parse(argv);
  if (!o.module || !o.out || !(o.frames >= 1) || !(o.scale > 0)) { console.error('usage: node tools/vector-sheet.mjs --module <chars.js> --out <dir> [--poses a,b] [--poses-module f.js] [--frames 8] [--fps 12] [--scale 1] [--frame WxH] [--ids a,b] [--variant v]'); return 2; }
  const modFile = path.resolve(o.module);
  if (!fs.existsSync(modFile)) { console.error('module not found: ' + modFile); return 3; }
  const root = findRoot(modFile), rel = (f) => '/' + path.relative(root, path.resolve(f)).split(path.sep).join('/');
  if (rel(modFile).startsWith('/..')) { console.error('module is outside its root'); return 2; }
  const out = path.resolve(o.out); fs.mkdirSync(out, { recursive: true });
  const cfg = { module: rel(modFile), posesModule: o.posesModule ? rel(o.posesModule) : null, poses: o.poses ? o.poses.split(',').map((s) => s.trim()).filter(Boolean) : null,
    defaultPoses: DEFAULT_POSES, frames: Math.floor(o.frames), fps: o.fps, scale: o.scale, ids: o.ids ? o.ids.split(',') : null, variant: o.variant ?? null,
    frame: o.frame ? o.frame.split('x').map(Number) : null };
  const written = [];
  const srv = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname);
      if (req.method === 'POST' && p.startsWith('/__save/')) {
        const name = path.basename(p.slice(8)); if (!/^[\w.-]+$/.test(name) || name.startsWith('.')) { res.writeHead(400).end(); return; }
        const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
          let buf = Buffer.concat(chunks); if (name.endsWith('.png')) buf = Buffer.from(buf.toString().replace(/^data:image\/png;base64,/, ''), 'base64');
          fs.writeFileSync(path.join(out, name), buf); written.push(name); res.writeHead(200).end('ok');
        }); return;
      }
      if (p === '/__vsheet.html') { res.writeHead(200, { 'content-type': MIME['.html'] }).end(PAGE); return; }
      if (p === '/__cfg.json') { res.writeHead(200, { 'content-type': MIME['.json'] }).end(JSON.stringify(cfg)); return; }
      const file = path.join(root, p);
      if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end('forbidden'); return; }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' }).end(fs.readFileSync(file));
    } catch (e) { res.writeHead(500).end(String(e.message)); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/__vsheet.html`;
  let code = 0;
  try {
    const r = await runNode([path.join(here, 'shot.mjs'), '--url', url, '--out', path.join(out, '.page.png'), '--size', '320x200', '--gpu', o.gpu,
      '--wait-for', 'window.__done||window.__error', '--eval', 'window.__error||"ok"', '--timeout', String(o.timeout)]);
    fs.rmSync(path.join(out, '.page.png'), { force: true });
    const ok = r.status === 0 && /"eval": "ok"/.test(r.stdout);
    if (!ok) { console.error('vector-sheet: render failed\n' + (r.stdout + r.stderr).slice(-600)); code = 1; }
  } finally { srv.close(); }
  if (code) return code;
  let report = { chars: [], errors: [] }; try { report = JSON.parse(fs.readFileSync(path.join(out, 'report.json'), 'utf8')); } catch { /* none */ }
  fs.rmSync(path.join(out, 'report.json'), { force: true });
  if (!report.chars.length) console.log(`vector-sheet: no characters in ${o.module} (CHARS empty or missing); nothing written`);
  for (const c of report.chars) console.log(`ok   ${path.join(o.out, c.id + '.sheet.png')}  ${c.poseCount} poses x ${o.frames} frames @ ${c.frameW}x${c.frameH}`);
  if (report.chars.length) console.log(`ok   ${path.join(o.out, 'contact.png')}`);
  for (const e of report.errors.slice(0, 20)) console.error('draw error: ' + e);
  if (report.errors.length) console.error(`${report.errors.length} draw error(s)`);
  return report.errors.length ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { process.exitCode = await main(); process.exit(process.exitCode); }
