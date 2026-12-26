import { appendFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { events, inside, read } from './project.mjs';

// Standard ULID, monotonic within a writer even when several paths change in one tick.
let previous = 0n;
function ulid() {
  const now = BigInt(Date.now()) << 80n;
  previous = now > previous ? now + BigInt('0x'+randomBytes(10).toString('hex')) : previous+1n;
  let id = '', n = previous;
  for (let i=0;i<26;i++,n >>= 5n) id = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'[Number(n & 31n)] + id;
  return id;
}

export function journal(root) {
  let baseline, warning;
  function log(type,msg,extra={}) {
    const row = {flx:1,kind:'flx.event',id:ulid(),t:new Date().toISOString(),factory:'bgf',
      type,actor:{kind:'service',id:'bgf'},msg:msg.slice(0,400),...extra};
    mkdirSync(inside(root,'.flx/events'),{recursive:true});
    appendFileSync(inside(root,'.flx/events/bgf.jsonl'),JSON.stringify(row)+'\n',{mode:0o600});
    return row;
  }
  function report(station,state) {
    if (!/^[a-z][a-z0-9_.-]{0,127}$/.test(station) ||
        !['queued','running','blocked','succeeded','failed','cancelled'].includes(state))
      throw Error('Invalid task ID or report state');
    return log('flx:station.state',station,{station,state,actor:{kind:'agent',id:'bgf-cli'}});
  }
  function job(row) {
    try {
      const station = /^[a-z][a-z0-9_.-]{0,127}$/.test(row.item) ? row.item : 'worker';
      log('flx:station.state',row.item,{station,run:'job.'+row.id,state:row.state});
    } catch { warning='Could not record job in private FLX log'; }
  }
  function watch(data) {
    const files = new Map(data.assets.filter(a=>a.present).map(a=>[a.file,a.modified+'-'+a.bytes]));
    if (!baseline) log('bgf:watch.started',files.size+' files observed');
    else {
      const changes = [];
      for (const [path,stamp] of files) {
        if (baseline.get(path)!==stamp) changes.push([baseline.has(path)?'changed':'added',path]);
      }
      for (const path of baseline.keys()) if (!files.has(path)) changes.push(['removed',path]);
      for (const [verb,path] of changes.slice(0,24)) log('bgf:file.'+verb,path);
      if (changes.length>24) log('bgf:batch',String(changes.length-24)+' additional changes');
    }
    baseline=files;
  }
  function merge(data) {
    const local=events(root,true);
    if (warning) data.warnings.push(warning);
    data.warnings.push(...local.warnings);
    for (const task of data.tasks) {
      const e=local.jobs.find(j=>j.type==='flx:station.state' && j.station===task.id);
      if (e && ['unbound','unknown'].includes(task.state)) task.state=e.state;
    }
    data.jobs=[...data.jobs,...local.jobs].sort((a,b)=>b.t.localeCompare(a.t)||b.id.localeCompare(a.id)).slice(0,100);
    return data;
  }
  return {watch,job,merge,report};
}

// Read only the literal scene header convention. Never import project JavaScript.
export function sourceFlows(source,data) {
  const result = {levels:[],story:[],tasks:[]};
  const text = file => {
    try {
      const stat=statSync(inside(source,file),{throwIfNoEntry:false});
      if (!stat?.isFile()) return '';
      return read(source,file,262144);
    } catch { data.warnings.push('Could not read '+file); return ''; }
  };
  const scenes=text('src/levels/scenes.js').split(/export\s+const\s+SCENES\s*=\s*\[/)[1]?.split(/^\s*\];/m)[0] ?? '';
  for (const m of scenes.matchAll(/^\s*\{\s*id:\s*['"]([\w.-]+)['"],\s*name:\s*['"]([^'"\n]{1,100})['"],\s*bg:\s*['"]([^'"\n]{1,100})['"]/gm)) {
    result.levels.push({id:'scene.'+m[1],name:m[2],summary:'Backdrop · '+m[3],kind:'Scene'});
  }
  let milestones=false;
  for (const line of text('docs/GAME-PLAN.md').split(/\r?\n/)) {
    if (/^## /.test(line)) milestones=/^## Milestones/i.test(line);
    const cells=line.split('|').map(s=>s.trim());
    if (cells.length===6 && /^\d+\. /.test(cells[1])) {
      result.story.push({id:'chapter.'+cells[1].split('.')[0],name:cells[1].slice(0,120),
        summary:cells.slice(2,5).join(' • ').replaceAll('**','').slice(0,800),kind:'Chapter'});
    }
    const m=milestones && line.match(/^(\d+)\.\s+\*\*([^*]+)\*\*(.*)$/);
    if (m) result.tasks.push({id:'milestone.'+m[1],name:m[2].slice(0,120),summary:m[3].trim().slice(0,500),kind:'Proposal'});
  }
  return result;
}

export function extraFiles(source) {
  const files=[];
  for (const dir of ['src','src/core','src/levels','src/sim','src/ui','levels','levels/drafts','test']) {
    try {
      for (const name of readdirSync(inside(source,dir)).sort()) {
        if (/^[\w.-]+\.(js|mjs|json|ts)$/.test(name)) files.push(dir+'/'+name);
        if (files.length>=200) return files;
      }
    } catch { /* optional directory */ }
  }
  return files;
}
