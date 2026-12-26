import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { emitKeypressEvents } from 'node:readline';

async function operate(req,res,control) {
  const send = (status,body) => res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(body));
  if (req.headers.origin !== 'http://' + req.headers.host || !control.authorized(req.headers.authorization))
    return send(403,{error:'Unlock controls with the operator token.'});
  if (req.headers['content-type'] !== 'application/json') return send(415,{error:'JSON required'});
  const chunks = [];
  let length = 0;
  try {
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 1100000) return send(413,{error:'Request too large'});
      chunks.push(chunk);
    }
    const result = await control.action(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    send(200,{ok:true,result});
  } catch (err) {
    send(err.status ?? 400,{error:err.status ? err.message : 'Invalid request or unavailable project file.'});
  }
}

export function server(get,control) {
  const resources = new Map([['/', ['text/html','index.html']], ['/flows.mjs',['text/javascript','flows.mjs']],['/console.js',['text/javascript','console.js']],
    ['/style.css',['text/css','style.css']]]);
  return createServer((req,res) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    if (!['127.0.0.1','localhost'].includes(req.headers.host?.split(':')[0]) ||
        (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) return res.writeHead(403).end();
    if (control && req.method === 'POST' && req.url === '/api/control') return operate(req,res,control);
    if (req.method !== 'GET') return res.writeHead(405).end();
    if (resources.has(req.url)) {
      const [mime,file] = resources.get(req.url);
      return res.writeHead(200, {'Content-Type':mime+'; charset=utf-8'}).end(readFileSync(new URL(file,import.meta.url)));
    }
    if (req.url !== '/api/status') return res.writeHead(404).end();
    res.setHeader('Content-Type','application/json');
    try { res.end(JSON.stringify({...get(),control:control?.view()})); }
    catch { res.writeHead(422).end(JSON.stringify({ error:'Plan unavailable. Run gf design validate.' })); }
  });
}

const safe = value => String(value ?? '').replace(/[\x00-\x1f\x7f-\x9f]/g,' ');
export function terminal(get) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('gf tui needs a terminal');
  const views = ['tasks','jobs','targets','entities','assets','inventory'];
  let tab = 0, offset = 0;
  function draw() {
    let lines;
    try {
      const s = get(), key = views[tab], rows = s[key];
      lines = [s.game + '   ·   ' + key + '   ' + rows.length,
        '← → view   ↑ ↓ scroll   q quit', ...rows.slice(offset).map(r =>
          [r.id,r.name,r.station,r.type,r.state,r.status,r.sync,r.file,r.summary].filter(Boolean).join('  '))];
    } catch (err) { lines = [err.message,'q quit']; }
    process.stdout.write('\x1b[2J\x1b[H' + lines.slice(0,process.stdout.rows-1).map(l => safe(l).slice(0,process.stdout.columns-1)).join('\n'));
  }
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  const timer = setInterval(draw,2000);
  process.stdin.on('keypress',(_,k) => {
    if (k.name === 'q' || (k.ctrl && k.name === 'c')) {
      clearInterval(timer); process.stdin.setRawMode(false); process.stdin.pause(); console.log(); return;
    }
    if (['left','right'].includes(k.name)) { tab = (tab + (k.name === 'left' ? -1 : 1) + views.length) % views.length; offset = 0; }
    if (k.name === 'down') offset++;
    if (k.name === 'up') offset = Math.max(0,offset-1);
    draw();
  });
  draw();
}
