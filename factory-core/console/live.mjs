// One local operator session. Commands come from the launcher, never the plan or HTTP.
import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { accessSync, constants, lstatSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { checkDesign } from './design.mjs';
import { save } from './commands.mjs';
import { events, inside, load, measure } from './project.mjs';

const file = 'design/project.json';
const revision = plan => createHash('sha256').update(JSON.stringify(plan)).digest('hex');
const problem = (status, message) => Object.assign(new Error(message), { status });

export function operatorToken(root, path) {
  const parent = relative(realpathSync(root),realpathSync(dirname(path)));
  if (!(isAbsolute(parent) || parent === '..' || parent.startsWith('..' + sep)))
    throw new Error('Keep the control file outside the project');
  if (!lstatSync(path,{throwIfNoEntry:false}))
    writeFileSync(path, randomBytes(32).toString('hex') + '\n', {flag:'wx',mode:0o600});
  const st = lstatSync(path);
  if (!st.isFile() || st.size > 128 || (process.getuid && (st.uid !== process.getuid() || (st.mode & 0o077))))
    throw new Error('Expected an owner-only control file');
  const token = readFileSync(path,'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid control file');
  return token;
}

function program(path) {
  if (!isAbsolute(path) || !statSync(path).isFile()) throw new Error('Expected an absolute executable file');
  accessSync(path, constants.X_OK);
  return realpathSync(path);
}

function artifact(root,t) {
  const row = measure(root,t);
  if (['missing','over'].includes(row.status)) throw problem(422,'Artifact is ' + row.status);
  const path = inside(root,t.artifact);
  const s = statSync(path,{bigint:true});
  return {path,stamp:[s.ino,s.size,s.mtimeNs,s.ctimeNs].join('/')};
}

function start(root, executable, args) {
  const child = spawn(executable,args,{cwd:root,shell:false,stdio:'ignore',windowsHide:true});
  const result = new Promise(resolve => {
    child.once('error',() => resolve({code:null}));
    child.once('exit',(code,signal) => resolve({code,signal}));
  });
  return {child,result};
}

async function stop(proc) {
  if (!proc) return;
  proc.child.kill('SIGTERM');
  const timer = setTimeout(() => proc.child.kill('SIGKILL'),2500);
  await proc.result;
  clearTimeout(timer);
}

export class Coordinator {
  constructor(root, {builder,worker,emulator = [], allowed, token, onJob} = {}) {
    this.root = resolve(root);
    this.builder = builder && program(builder);
    this.worker = worker && program(worker);
    this.runners = new Map();
    for (const pair of emulator) {
      const i = pair.indexOf('=');
      if (i < 1 || !/^[a-z][a-z0-9-]*$/.test(pair.slice(0,i))) throw new Error('Expected emulator=absolute-path');
      this.runners.set(pair.slice(0,i),program(pair.slice(i+1)));
    }
    this.token = token;
    this.history = [];
    this.allowed = allowed;
    this.onJob = onJob;
  }

  authorized(header) {
    if (!this.token || !header) return false;
    const a = Buffer.from(header), b = Buffer.from('Bearer ' + this.token);
    return a.length === b.length && timingSafeEqual(a,b);
  }

  view() {
    const s = this.session;
    return {
      allowed:this.allowed, builder:!!this.builder, worker:!!this.worker, emulators:[...this.runners.keys()],
      revision:revision(load(this.root).plan), history:this.history,
      session:s && {target:s.target.id,profile:s.profile,watch:s.watch,reloads:s.reloads,notice:s.notice},
    };
  }

  action(body) {
    if (!body || typeof body !== 'object') throw problem(400,'Expected JSON object');
    if (body.action === 'stop') return this.stopEmulator();
    if (body.action === 'cancel') {
      if (!this.job || this.job.row.id !== body.id) throw problem(409,'Build is no longer running');
      this.job.row.state = 'cancelling';
      return stop(this.job.proc);
    }
    const {plan} = load(this.root);
    const rev = revision(plan);
    if (body.action === 'read') return {plan,revision:rev};
    if (body.revision !== rev) throw problem(409,'Plan changed. Copy your edits and reopen the latest plan.');
    if (this.job || this.closing) throw problem(409,'A job is running or the console is closing');
    if (body.action === 'save') {
      const report = checkDesign(body.plan);
      if (!report.valid) throw problem(422,report.errors.slice(0,6).join('\n'));
      if (this.session && JSON.stringify(this.session.target) !==
          JSON.stringify(body.plan.targets.find(t => t.id === this.session.target.id)))
        throw problem(409,'Stop the emulator before changing its target');
      for (const t of body.plan.targets) inside(this.root,t.artifact);
      for (const e of body.plan.entities) for (const path of e.relations?.dataAt ?? []) inside(this.root,path);
      save(this.root,body.plan,false);
      return {revision:revision(body.plan)};
    }
    if (body.action === 'task') {
      const task = plan.tasks.find(t => t.id === body.id);
      if (!task) throw problem(404,'Unknown task');
      return this.dispatch('task',task,this.worker);
    }
    const target = plan.targets.find(t => t.id === body.id);
    if (!target) throw problem(404,'Unknown target');
    if (body.action === 'build') return this.dispatch('build',target,this.builder);
    if (body.action === 'launch') return this.launch(target,body.profile,body.watch === true);
    throw problem(400,'Unknown action');
  }

  dispatch(kind,item,executable) {
    if (this.allowed && !this.allowed.includes(item.id)) throw problem(403,'Job not enabled for this session');
    if (!executable) throw problem(403,'No operator-approved program for this job');
    const row = {id:randomBytes(8).toString('hex'),kind,item:item.id,state:'running',started:new Date().toISOString()};
    if (kind === 'build') inside(this.root,item.artifact);
    const proc = start(this.root,executable,[item.id,inside(this.root,file)]);
    this.history.unshift(row);
    this.onJob?.(row);
    this.history.length = Math.min(30,this.history.length);
    const job = this.job = {proc,row};
    job.done = proc.result.then(async ({code}) => {
      row.code = code;
      row.state = row.state === 'cancelling' ? 'cancelled' : code === 0 ? 'succeeded' : 'failed';
      if (kind === 'build' && row.state === 'succeeded') {
        try {
          artifact(this.root,item);
          if (this.session?.target.id === item.id && this.session.watch) await this.reload(this.session);
        } catch (e) { row.state = 'failed'; row.reason = e.status ? e.message : 'Artifact check failed'; }
      }
      row.finished = new Date().toISOString();
      this.onJob?.(row);
      this.job = null;
    });
    return row;
  }

  latest(t) {
    if (!t.station || !t.factory) return null;
    return events(this.root).jobs.find(e => e.type === 'flx:station.state' &&
      e.factory === t.factory && e.station === t.station);
  }

  launch(target,profile,watch) {
    if (this.session) throw problem(409,'Stop the active emulator first');
    const p = target.profiles.find(p => p.id === profile);
    const executable = p && this.runners.get(p.emulator);
    if (!executable) throw problem(403,'Profile has no operator-approved emulator');
    const rom = artifact(this.root,target);
    const s = this.session = {target,profile,watch,executable,reloads:0,last:this.latest(target)};
    this.open(s,rom);
    if (watch) s.timer = setInterval(() => this.poll(s),1000);
    return this.view().session;
  }

  open(s,rom) {
    const proc = s.proc = start(this.root,s.executable,[rom.path]);
    s.stamp = rom.stamp;
    proc.result.then(({code}) => {
      if (this.session === s && s.proc === proc && !s.replacing) {
        clearInterval(s.timer);
        this.session = null;
        this.lastExit = code;
      }
    });
  }

  async poll(s) {
    if (s !== this.session || s.replacing || this.job) return;
    try {
      const e = this.latest(s.target);
      if (!e || (s.last && (e.id === s.last.id || e.t < s.last.t))) return;
      s.last = e;
      if (e.state === 'succeeded') await this.reload(s);
    } catch { s.notice = 'Reload skipped. Check the plan, stream and artifact.'; }
  }

  async reload(s) {
    if (s !== this.session || s.replacing || this.closing) return;
    const current = load(this.root).plan.targets.find(t => t.id === s.target.id);
    if (JSON.stringify(current) !== JSON.stringify(s.target)) {
      s.notice = 'Target changed. Start a new session.'; return;
    }
    const rom = artifact(this.root,current);
    if (rom.stamp === s.stamp) return;
    program(s.executable);
    s.replacing = true;
    try {
      await stop(s.proc);
      if (s !== this.session || this.closing) return;
      this.open(s,artifact(this.root,current));
      s.reloads++; s.notice = undefined;
    } catch (err) {
      await this.stopEmulator();
      throw err;
    } finally { s.replacing = false; }
  }

  async stopEmulator() {
    const s = this.session;
    this.session = null;
    clearInterval(s?.timer);
    await stop(s?.proc);
  }

  async close() {
    this.closing = true;
    if (this.job) this.job.row.state = 'cancelling';
    await Promise.all([stop(this.job?.proc),this.stopEmulator()]);
  }
}
