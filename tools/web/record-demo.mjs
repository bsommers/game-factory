#!/usr/bin/env node
// Gameplay demo recorder: headless Chrome (CDP Page.startScreencast) -> constant-fps resample -> ffmpeg, crossfades, optional title card, poster, webm.
// Games run on requestAnimationFrame with no frame-step hook, so capture is realtime; frames are resampled to a fixed fps by timestamp.
// Realtime capture lessons (docs/GENRE-BRAWLER-25D.md "Demo video"): use @start to skip to the interesting moment without recording the lead-in,
// and --jobs N to record segments in parallel (each in its own Chrome) so a 2-minute reel does not take 2 minutes of wall clock per segment.
// Temp files go under <project>/out/demo-tmp-*, never /tmp, and are removed afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const HELP = `usage: node tools/record-demo.mjs --segments "level:style:seconds[@start],..." --out FILE.mp4 [options]
  --url PATH         game url (default "/index.html?autostart=1&bot=1&seed=1"); a level and a style query param are added per segment
  --segments LIST    level:style:seconds[@start], e.g. stage-1:toon:14,stage-7:pixel16:12@50
                     level/style are free-form ids ([A-Za-z0-9._-]); "-" or empty omits that param. @start = seconds of the game's own clock
                     (window.__game.t) that run unrecorded before recording begins
  --level-param NAME query param that carries the level id (default "level"; alias --param NAME)
  --style-param NAME query param that carries the style (default "style")
  --jobs N           record N segments in parallel, each in its own headless Chrome (default 1)
  --fps N            output frame rate (default 30)      --size WxH   (default 1280x720)
  --out FILE         output .mp4 (H.264 yuv420p, faststart, CRF 23)   [--webm]  also write FILE.webm
  --poster FILE.png  write a poster frame (--poster-at S: time in s, default min(half, 8))
                 [--title-card "text"]  caption over the first 2.5 s
  --fade S           crossfade seconds (default 0.4)     --chrome PATH   chrome binary`;

const ID = /^[A-Za-z0-9._-]+$/;
export function parseSegments(s) {
  if (!s) throw new Error('--segments is required');
  return s.split(',').map(x => x.trim()).filter(Boolean).map(part => {
    const [level, style, rest, ...extra] = part.split(':');
    if (extra.length) throw new Error(`too many fields in "${part}"`);
    const [secs, startStr, ...more] = (rest ?? '').split('@');
    if (more.length) throw new Error(`bad @start in "${part}"`);
    const seconds = Number(secs);
    const start = startStr === undefined ? 0 : Number(startStr);
    if (startStr !== undefined && !(startStr !== '' && start >= 0 && start <= 600)) throw new Error(`bad @start in "${part}"`);
    if (!level || !(level === '-' || ID.test(level))) throw new Error(`bad segment level in "${part}"`);
    if (style === undefined || !(style === '' || style === '-' || ID.test(style))) throw new Error(`bad style in "${part}"`);
    if (!(seconds > 0 && seconds <= 600)) throw new Error(`bad seconds in "${part}"`);
    return { level: level === '-' ? '' : level, style: style === '-' ? '' : style, seconds, start };
  });
}

/** Build the page URL for a segment: adds the level/style query params named by o.levelParam / o.styleParam (empty values are omitted). */
export function segmentUrl(base, seg, { levelParam = 'level', styleParam = 'style' } = {}) {
  const u = new URL(base);
  if (seg.level) u.searchParams.set(levelParam, seg.level);
  if (seg.style) u.searchParams.set(styleParam, seg.style);
  return u.href;
}

export function parseArgs(argv) {
  const o = { url: '/index.html?autostart=1&bot=1&seed=1', fps: 30, size: '1280x720', fade: 0.4, webm: false, levelParam: 'level', styleParam: 'style' };
  const flags = new Set(['webm', 'help']);
  const known = new Set(['url', 'segments', 'fps', 'size', 'out', 'webm', 'poster', 'posterAt', 'titleCard', 'fade', 'chrome', 'jobs', 'help', 'levelParam', 'styleParam', 'param']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Error('unexpected argument ' + a);
    let k = a.slice(2), v; const eq = k.indexOf('=');
    if (eq >= 0) { v = k.slice(eq + 1); k = k.slice(0, eq); }
    k = k.replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (!known.has(k)) throw new Error('unknown option --' + k);
    if (k === 'param') k = 'levelParam';
    if (flags.has(k)) o[k] = v === undefined ? true : v !== 'false';
    else { v ??= argv[++i]; if (v === undefined) throw new Error(`--${k} needs a value`); o[k] = v; }
  }
  if (o.help) return o;
  for (const k of ['levelParam', 'styleParam']) if (!/^[A-Za-z_][\w.-]*$/.test(String(o[k]))) throw new Error(`bad --${k === 'levelParam' ? 'level-param' : 'style-param'}`);
  o.fps = Number(o.fps); o.fade = Number(o.fade); o.jobs = o.jobs === undefined ? 1 : Number(o.jobs);
  if (!(Number.isInteger(o.jobs) && o.jobs >= 1 && o.jobs <= 32)) throw new Error('bad --jobs');
  if (!(o.fps >= 1 && o.fps <= 120)) throw new Error('bad --fps');
  if (!(o.fade >= 0 && o.fade < 5)) throw new Error('bad --fade');
  const m = /^(\d+)x(\d+)$/.exec(o.size);
  if (!m || +m[1] < 16 || +m[2] < 16) throw new Error('bad --size ' + o.size);
  o.W = +m[1] - (+m[1] % 2); o.H = +m[2] - (+m[2] % 2);
  if (!o.out || !o.out.endsWith('.mp4')) throw new Error('--out FILE.mp4 is required');
  o.segs = parseSegments(o.segments);
  for (const s of o.segs) if (s.seconds <= o.fade * 2) throw new Error('segment shorter than 2x fade');
  return o;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const need = (bin) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;

async function openPage(chromeBin, profile, W, H) {
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio', '--hide-scrollbars',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`, 'about:blank'];
  if (process.getuid?.() === 0) args.unshift('--no-sandbox');
  const chrome = spawn(chromeBin, args, { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  let exited = false, err = ''; chrome.on('exit', () => { exited = true; }); chrome.on('error', e => { err += e; exited = true; });
  chrome.stderr.on('data', d => { err = (err + d).slice(-500); });
  const portFile = path.join(profile, 'DevToolsActivePort'); let port;
  for (let i = 0; !port; i++) {
    if (exited || i > 400) throw new Error('chrome failed to start: ' + err);
    if (fs.existsSync(portFile)) { const l = fs.readFileSync(portFile, 'utf8').split('\n'); if (l[1]) port = Number(l[0]); }
    if (!port) await sleep(50);
  }
  let wsUrl;
  for (let i = 0; i < 100 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch {} if (!wsUrl) await sleep(50); }
  if (!wsUrl) throw new Error('no chrome page target');
  const ws = new WebSocket(wsUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('cdp socket error')); });
  let id = 0; const pending = new Map(), handlers = [];
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } else if (m.method) handlers.forEach(h => h(m.method, m.params)); };
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const close = () => { try { ws.close(); } catch {} try { process.kill(-chrome.pid, 'SIGKILL'); } catch {} };
  return { send, on: h => handlers.push(h), close };
}

function ffmpeg(args, input) {
  return new Promise((res, rej) => {
    const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', d => { err += d; });
    p.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg failed: ' + err.slice(-600))));
    if (input) input(p.stdin);
  });
}

async function recordSegment(chromeBin, base, seg, o, idx) {
  const profile = fs.mkdtempSync(path.join(o.tmp, `profile-${idx}-`));
  const page = await openPage(chromeBin, profile, o.W, o.H);
  try { return await recordOn(page, base, seg, o, idx); } finally { page.close(); }
}

async function recordOn(page, base, seg, o, idx) {
  await page.send('Page.enable'); await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: o.W, height: o.H, deviceScaleFactor: 1, mobile: false });
  const u = new URL(segmentUrl(base, seg, o));
  const frames = [];
  await page.send('Page.navigate', { url: u.href });
  for (let i = 0; i < 300; i++) { // wait for the sim to publish window.__game
    const r = await page.send('Runtime.evaluate', { expression: '!!window.__game', returnByValue: true }).catch(() => ({}));
    if (r.result?.value) break; await sleep(100);
  }
  await sleep(300);
  // Unrecorded lead-in: wait for the game's own sim clock (window.__game.t, seconds) so parallel/slow runs still hit the same moment.
  // Wall-clock cap of 4x + 30 s keeps a stalled page from hanging; an ended game (outcome set) stops the wait too.
  const deadline = Date.now() + seg.start * 4000 + 30000;
  while (seg.start > 0 && Date.now() < deadline) {
    const r = await page.send('Runtime.evaluate', { expression: '({ t: window.__game?.t ?? 0, over: !!window.__game?.outcome })', returnByValue: true }).catch(() => ({}));
    if (r.result?.value && (r.result.value.t >= seg.start || r.result.value.over)) break;
    await sleep(100);
  }
  let t0 = null;
  page.on((m, p) => {
    if (m !== 'Page.screencastFrame') return;
    page.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
    const t = p.metadata.timestamp * 1000; t0 ??= t;
    frames.push({ t: t - t0, buf: Buffer.from(p.data, 'base64') });
  });
  await page.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: o.W, maxHeight: o.H, everyNthFrame: 1 });
  await sleep(seg.seconds * 1000 + 200);
  await page.send('Page.stopScreencast');
  const st = await page.send('Runtime.evaluate', { expression: 'JSON.stringify({t: window.__game?.t, x: window.__game?.snapshot?.().player?.x, raf: performance.now()})', returnByValue: true }).catch(() => ({}));
  console.error(`segment ${idx}: ${frames.length} frames; game ${st.result?.value ?? '?'}`);
  if (!frames.length) throw new Error(`no frames captured for segment ${idx} (${seg.level || '-'})`);
  const out = path.join(o.tmp, `seg-${idx}.mp4`);
  const n = Math.round(seg.seconds * o.fps);
  await ffmpeg(['-f', 'image2pipe', '-framerate', String(o.fps), '-c:v', 'mjpeg', '-i', '-', '-vf', `scale=${o.W}:${o.H}:force_original_aspect_ratio=decrease,pad=${o.W}:${o.H}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-r', String(o.fps), out], stdin => {
    let k = 0; // sample-and-hold: newest frame at or before each output tick
    for (let i = 0; i < n; i++) { const t = (i / o.fps) * 1000; while (k + 1 < frames.length && frames[k + 1].t <= t) k++; stdin.write(frames[k].buf); }
    stdin.end();
  });
  return out;
}

async function main() {
  let o;
  try { o = parseArgs(process.argv.slice(2)); } catch (e) { console.error('record-demo: ' + e.message + '\n' + HELP); return 2; }
  if (o.help) { console.log(HELP); return 0; }
  if (!need('ffmpeg')) { console.error('record-demo: ffmpeg not found'); return 1; }
  const chromeBin = o.chrome ?? ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].map(n => ['/usr/bin/', '/usr/local/bin/'].map(d => d + n).find(p => fs.existsSync(p))).find(Boolean);
  if (!chromeBin || !fs.existsSync(chromeBin)) { console.error('record-demo: Chrome/Chromium not found (use --chrome PATH)'); return 1; }
  const { startStatic, REPO_ROOT } = await import('./serve.mjs');
  const outRoot = path.join(REPO_ROOT, 'out'); fs.mkdirSync(outRoot, { recursive: true });
  o.tmp = fs.mkdtempSync(path.join(outRoot, 'demo-tmp-'));
  let srv;
  try {
    let base = o.url;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(base)) { srv = await startStatic({ root: REPO_ROOT, port: 0 }); base = srv.url + (base.startsWith('/') ? '' : '/') + base; }
    const clips = new Array(o.segs.length); let next = 0;
    const worker = async () => { // each job drives its own Chrome (own profile dir); the static server is shared
      for (let i = next++; i < o.segs.length; i = next++) {
        const seg = o.segs[i]; console.error(`recording ${seg.level || '-'} (${seg.style || '-'}, ${seg.seconds}s${seg.start ? ` @${seg.start}` : ''})`);
        clips[i] = await recordSegment(chromeBin, base, seg, o, i);
      }
    };
    await Promise.all(Array.from({ length: Math.min(o.jobs, o.segs.length) }, worker));
    // chain xfade: offset_k = sum(d_0..d_k) - fade*(k+1)
    const inputs = clips.flatMap(c => ['-i', c]); const f = o.fade; let filt = '', acc = o.segs[0].seconds, last = '0:v';
    for (let k = 1; k < clips.length; k++) {
      const label = k === clips.length - 1 ? 'vx' : `x${k}`;
      filt += `[${last}][${k}:v]xfade=transition=fade:duration=${f}:offset=${(acc - f).toFixed(3)}[${label}];`; acc += o.segs[k].seconds - f; last = label;
    }
    if (clips.length === 1) { filt = '[0:v]null[vx];'; }
    filt += o.titleCard ? `[vx]drawtext=text='${String(o.titleCard).replace(/['\\:%]/g, ' ')}':fontcolor=white:fontsize=${Math.round(o.H / 12)}:box=1:boxcolor=black@0.55:boxborderw=18:x=(w-text_w)/2:y=h*0.08:enable='lt(t,2.5)'[vout]` : '[vx]null[vout]';
    fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
    await ffmpeg([...inputs, '-filter_complex', filt, '-map', '[vout]', '-c:v', 'libx264', '-crf', '23', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', String(o.fps), '-an', o.out]);
    if (o.webm) await ffmpeg(['-i', o.out, '-c:v', 'libvpx-vp9', '-crf', '34', '-b:v', '0', '-an', o.out.replace(/\.mp4$/, '.webm')]);
    if (o.poster) { fs.mkdirSync(path.dirname(path.resolve(o.poster)), { recursive: true }); await ffmpeg(['-ss', String(o.posterAt === undefined ? Math.min(acc / 2, 8) : Math.min(Number(o.posterAt), acc - 0.1)), '-i', o.out, '-frames:v', '1', o.poster]); }
    console.log(JSON.stringify({ ok: true, out: o.out, seconds: +acc.toFixed(2), segments: o.segs.length }));
    return 0;
  } catch (e) { console.error('record-demo: ' + (e.message ?? e)); return 1; }
  finally { try { await srv?.close(); } catch {} fs.rmSync(o.tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { process.exitCode = await main(); process.exit(process.exitCode); }
