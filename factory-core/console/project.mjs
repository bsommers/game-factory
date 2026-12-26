import { closeSync, existsSync, lstatSync, openSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { checkDesign } from './design.mjs';

export function inside(root, file) {
  const base = realpathSync(root);
  let path = base;
  for (const part of file.split('/')) {
    if (!part || part === '.' || part === '..' || /[\\:\0]/.test(part)) throw new Error('Invalid project path');
    path = resolve(path, part);
    if (!path.startsWith(base + sep)) throw new Error('Path outside project');
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Symlink in ' + file);
  }
  return path;
}

export function read(root, file, limit, tail = false) {
  const path = inside(root,file), info = statSync(path);
  if (!info.isFile() || (!tail && info.size > limit)) throw new Error('Invalid or oversized ' + file);
  const start = Math.max(0, info.size - limit);
  const buf = Buffer.alloc(Math.min(info.size, limit)), fd = openSync(path, 'r');
  try {
    const text = buf.toString('utf8', 0, readSync(fd, buf, 0, buf.length, start));
    return start ? text.slice(text.indexOf('\n') + 1) : text;
  } finally { closeSync(fd); }
}

export function load(root) {
  const plan = JSON.parse(read(root, 'design/project.json', 1048576));
  const report = checkDesign(plan);
  if (!report.valid) throw new Error(report.errors.join('\n'));
  return { plan, report };
}

export function events(root, local=false) {
  const folder = '.flx/events', path = inside(root, folder);
  const seen = new Map(), warnings = [];
  if (existsSync(path)) {
    const files = readdirSync(path).filter(f => f.endsWith('.jsonl')).sort();
    if (files.length > 32) warnings.push('Showing the first 32 writers');
    for (const file of files.slice(0,32)) {
      let skipped = 0;
      for (const line of read(root, folder + '/' + file, 131072, true).split('\n')) {
        if (!line.trim()) continue;
        try {
          const e = JSON.parse(line);
          if (e.flx !== 1 || e.kind !== 'flx.event' || !Number.isFinite(Date.parse(e.t)) ||
              ![e.id,e.t,e.factory,e.type].every(s => typeof s === 'string' && s.length <= 128) ||
              ![e.station,e.run,e.state].every(s => s === undefined || typeof s === 'string' && s.length <= 128)) {
            skipped++; continue;
          }
          const { id,t,factory,station,run,type,state } = e;
          const labels = local && factory==='bgf' && typeof e.msg==='string'
              ? {message:e.msg.slice(0,400),origin:e.actor?.kind==='agent'?'Agent report':type==='flx:station.state'?'Dispatch':'Observer'} : {};
            seen.set(id, { id,t,factory,station,run,type,state,...labels });
        } catch { skipped++; }
      }
      if (skipped) warnings.push(file + ': skipped ' + skipped + ' malformed event(s)');
    }
  }
  const jobs = [...seen.values()].sort((a,b) => b.t.localeCompare(a.t) || b.id.localeCompare(a.id));
  return { jobs, warnings };
}

export function measure(root, target) {
  const info = statSync(inside(root,target.artifact), { throwIfNoEntry: false });
  const bytes = info?.isFile() ? info.size : null;
  const pct = target.maxBytes && bytes !== null ? bytes / target.maxBytes * 100 : null;
  const status = !bytes ? 'missing' : pct === null ? 'unbudgeted' : bytes > target.maxBytes ? 'over' :
    pct >= (target.warnPct ?? 90) ? 'warning' : 'ok';
  return { ...target, bytes, pct, status };
}

export function snapshot(root, source = root) {
  const { plan, report } = load(root);
  const { jobs, warnings } = events(source);
  const latest = row => {
    if (!row.station) return 'unbound';
    const matches = jobs.filter(j => j.station === row.station && j.state && (!row.factory || j.factory === row.factory));
    if (new Set(matches.map(j => j.factory)).size > 1) return 'ambiguous';
    return matches[0]?.state ?? 'unknown';
  };
  const assets = [];
  for (const e of plan.entities) for (const file of e.relations?.dataAt ?? []) {
    const stat = statSync(inside(source,file), { throwIfNoEntry: false });
    assets.push({ id:e.id, file, present:!!stat?.isFile(), modified:stat?.mtimeMs });
  }
  const targets = plan.targets.map(t => {
    const row = measure(source,t);
    const built = row.bytes && statSync(inside(source,t.artifact)).mtimeMs;
    return { ...row, build:latest(t), newerInputs:built ? assets.filter(a => a.modified > built).map(a => a.id) : [] };
  });
  return { game:plan.game, genres:plan.genres, styles:plan.styles, repos:plan.repos,
    entities:plan.entities.map(e => ({ ...e, detail:plan.details?.[e.id] })), tasks:plan.tasks.map(t => ({ ...t, state:latest(t) })),
    jobs:jobs.slice(0,100), targets, assets, warnings:[...report.warnings,...warnings] };
}
