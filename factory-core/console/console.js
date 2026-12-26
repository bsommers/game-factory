import { flowPanel } from './flows.mjs';
const drawFlow=flowPanel();
const $ = id => document.getElementById(id);
const views = { overview:'Source overview', flows:'Flow map', tasks:'Work queue', jobs:'Pipeline', entities:'Design board', assets:'Assets', targets:'Platform matrix', inventory:'Repositories' };
let selected = 'entities', data, last;
function add(parent, tag, text, style) {
  const node = document.createElement(tag);
  if (style) node.className = style;
  node.textContent = text;
  parent.append(node);
  return node;
}
for (const [key,name] of Object.entries(views)) {
  const button = add($('tabs'),'button',name);
  button.hidden = key === 'overview';
  button.onclick = () => { selected = key; $('search').value = ''; render(); };
}
const color = state => ['over','failed','missing'].includes(state) ? 'bad' :
  ['blocked','warning','queued','unverified'].includes(state) ? 'warn' :
  ['ok','present','succeeded','matched'].includes(state) ? 'good' : '';
let token = '', draft, selectedEntity;
async function request(action, values = {}) {
  const response = await fetch('/api/control', {method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer ' + token},
    body:JSON.stringify({action,revision:data.control.revision,...values})});
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Action failed');
  return payload.result;
}
function button(parent,text,fn) {
  const btn = add(parent,'button',text,'action');
  btn.onclick = async () => {
    btn.disabled = true;
    try { await fn(); }
    catch (err) { $('feedback').textContent = err.message; }
    finally { btn.disabled = false; }
  };
}
function lock() {
  token = ''; draft = null; $('fields').replaceChildren();
  $('feedback').textContent = ''; render();
}
$('dismiss').onclick = () => $('unlock').close();
$('unlock').onclose = () => { $('secret').value = ''; };
$('login').onsubmit = async event => {
  event.preventDefault();
  token = $('secret').value.trim();
  try {
    await request('read');
    $('unlock').close(); render();
  } catch (err) { token = ''; $('authError').textContent = err.message; }
};
async function edit(id) {
  draft = await request('read');
  selectedEntity = id;
  const fields = $('fields');
  fields.replaceChildren();
  $('editError').textContent = '';
  $('editTitle').textContent = id ? 'Edit ' + id : 'Edit project plan';
  if (id) {
    const entity = draft.plan.entities.find(e => e.id === id);
    if (!entity) throw new Error('Entry changed. Refresh and retry.');
    for (const key of ['name','summary','tags']) {
      const label = add(fields,'label',key === 'tags' ? 'Tags, separated by commas' : key);
      const field = add(label,key === 'summary' ? 'textarea' : 'input','');
      field.id = 'field-' + key;
      field.value = key === 'tags' ? (entity.tags ?? []).join(', ') : entity[key] ?? '';
    }
  } else {
    const field = add(fields,'textarea','');
    field.id = 'plan'; field.setAttribute('aria-label','Project JSON'); field.spellcheck = false;
    field.value = JSON.stringify(draft.plan,null,2);
  }
  $('editor').showModal();
}
$('discard').onclick = () => $('editor').close();
$('save').onclick = async () => {
  $('save').disabled = true;
  try {
    let plan = draft.plan;
    if (selectedEntity) {
      const entity = plan.entities.find(e => e.id === selectedEntity);
      entity.name = $('field-name').value.trim();
      entity.summary = $('field-summary').value;
      entity.tags = $('field-tags').value.split(',').map(s => s.trim()).filter(Boolean);
    } else plan = JSON.parse($('plan').value);
    await request('save',{plan,revision:draft.revision});
    $('editor').close(); $('feedback').textContent = 'Plan saved.'; await refreshNow();
  } catch (err) { $('editError').textContent = err.message; }
  finally { $('save').disabled = false; }
};
async function dispatch(action,id,extra={}) {
  if (!confirm(action + ' · ' + id + (extra.profile ? ' / ' + extra.profile : '') + ' — proceed?')) return;
  await request(action,{id,...extra});
  $('feedback').textContent = action + ' · ' + id + ' accepted';
  await refreshNow();
}
function controls() {
  const c = data.control;
  $('operator').hidden = !c;
  if (!c) return;
  $('actions').replaceChildren(); $('activity').replaceChildren();
  $('mode').textContent = token ? 'Operator session' : 'Controls locked';
  $('access').textContent = token ? 'Local operator' : 'Read-only workspace';
  if (token) {
    button($('actions'),'Edit plan',() => edit());
    button($('actions'),'Lock',lock);
  } else button($('actions'),'Unlock controls',() => {
    $('authError').textContent = ''; $('unlock').showModal();
  });
  if (c.session) {
    const s = c.session;
    const line = add($('activity'),'div',s.target + ' / ' + s.profile + (s.watch ? ' · watching · reloads ' + s.reloads : '') + ' ' + (s.notice ?? ''));
    if (token) button(line,'Stop emulator',() => dispatch('stop',s.target));
  }
  for (const job of c.history.slice(0,4)) {
    const line = add($('activity'),'div',job.started.slice(11,19) + ' UTC · ' + job.kind + ' · ' + job.item + ' · ' + job.state + ' ' + (job.reason ?? ''),color(job.state));
    if (token && job.state === 'running') button(line,'Cancel',() => dispatch('cancel',job.id));
  }
}
function card(row) {
  const allowed = !data.control?.allowed || data.control.allowed.includes(row.id);
  const el = add($('view'),'article','');
  const pill = text => add(el,'span',text,'pill ' + color(text));
  const title = text => add(el,'h3',text);
  const info = text => add(el,'p',text);
  const note = text => add(el,'small',text);
  switch (selected) {
    case 'overview':
      pill(row.kind); title(row.name);
      if (row.summary) info(row.summary);
      note([row.file,new Date(row.modified).toLocaleString()].filter(Boolean).join(' · '));
      break;
    case 'entities':
      pill(row.kind); title(row.name); if (row.summary) info(row.summary);
      for (const [key,value] of Object.entries(row.detail ?? {}))
        info(key + ' · ' + (Array.isArray(value) ? value.join(', ') : typeof value === 'object' ? JSON.stringify(value) : value));
      for (const [key,links] of Object.entries(row.relations ?? {})) note(key + ' → ' + links.join(', '));
      note([row.id,...(row.tags ?? [])].join(' · '));
      if (token) button(el,'Edit entry',() => edit(row.id));
      break;
    case 'assets':
      pill(row.present ? 'present' : 'missing'); title(row.id); info(row.file); if (row.modified) note(new Date(row.modified).toLocaleString() + (row.bytes == null ? '' : ' · ' + row.bytes + ' bytes')); break;
    case 'targets':
      pill(row.status); title(row.id); info(row.preset + ' · ' + row.inputs.join(', '));
      note(row.artifact + ' · ' + (row.bytes ?? '—') + ' bytes');
      if (row.maxBytes) {
        const bar = add(el,'progress','');
        bar.max = row.maxBytes; bar.value = row.bytes ?? 0; bar.setAttribute('aria-label',row.id + ' byte usage');
        note((row.pct == null ? '—' : row.pct.toFixed(1) + '%') + ' of ' + row.maxBytes + ' bytes');
      }
      note('Build · ' + row.build);
      for (const rule of row.constraints ?? []) note(rule);
      for (const p of row.profiles) note(p.id + ' · ' + p.emulator + (p.installed ? ' available' : ' unavailable'));
      if (token && allowed && data.control.builder) button(el,'Build',() => dispatch('build',row.id));
      for (const p of row.profiles) {
        if (!token || data.control.session || !data.control.emulators.includes(p.emulator)) continue;
        button(el,'Launch ' + p.id,() => dispatch('launch',row.id,{profile:p.id}));
        button(el,'Watch ' + p.id,() => dispatch('launch',row.id,{profile:p.id,watch:true}));
      }
      if (row.newerInputs.length) note('Newer inputs · ' + row.newerInputs.join(', ')); break;
    case 'inventory':
      pill(row.sync); title(row.id); info([row.role,row.checkout,row.visibility].filter(Boolean).join(' · '));
      if (row.local) note(row.local + (row.dirty ? ' · modified' : ''));
      if (row.ahead != null) note('↑ ' + row.ahead + '   ↓ ' + row.behind);
      if (row.checks) note('Default branch · ' + row.checks);
      if (row.issues != null) note(row.issues + ' issues · ' + row.prs + ' PRs'); break;
    case 'tasks':
      pill(row.state); title(data.entities.find(e => e.id === row.id)?.name ?? row.id);
      info([row.factory,row.station,row.owner].filter(Boolean).join(' · '));
      if (token && allowed && data.control.worker) button(el,'Dispatch',() => dispatch('task',row.id));
      break;
    case 'jobs':
      pill(row.origin ?? 'Source FLX'); title(row.message ?? row.station ?? row.factory); info([row.type,row.state].filter(Boolean).join(' · '));
      note([row.factory,row.run,row.t].filter(Boolean).join(' · ')); break;
  }
}
function render() {
  if (!data) return;
  controls();
  $('game').textContent = data.game;
  $('latest').onclick=()=>{selected='jobs';$('search').value='';render();};
  $('tags').textContent = [...data.genres,...data.styles].join('  /  ');
  $('tabs').firstElementChild.hidden = !data.overview;
  if (data.overview) $('tags').textContent = 'Read-only source · Design edits stay private';
  $('metrics').replaceChildren();
  for (const [label,n] of (data.overview ? [
    ['Watched files',data.overview.filter(r=>r.kind==='Watched file').length],
    ['Sprites',data.overview.filter(r=>r.kind==='Sprite').length],
    ['Missing files',data.assets.filter(a=>!a.present).length],['Recent events',data.jobs.length]
  ] : [['Design entries',data.entities.length],['Missing files',data.assets.filter(a => !a.present).length],
    ['Build targets',data.targets.length],['Recent events',data.jobs.length]])) {
    const metric = add($('metrics'),'div',label,'metric');
    add(metric,'strong',n);
  }
  [...$('tabs').children].forEach((button,i) => button.setAttribute('aria-pressed',String(Object.keys(views)[i] === selected)));
  $('alerts').textContent = data.warnings.join(' · ');
  if (selected==='jobs' && data.overview) {
    $('alerts').textContent += ' Observer tracks file changes. Dispatch tracks bgf jobs. Source FLX comes from the game.';
  }
  $('search').hidden = selected==='flows';
  drawFlow(selected==='flows'?data:null);
  $('title').textContent = views[selected];
  const latest=data.jobs[0];
  $('latest').hidden=!latest;
  if(latest) $('latest').textContent='↗ Pipeline · '+(latest.origin??'Source FLX')+' · '+(latest.message??latest.station??latest.factory)+' · '+(latest.state??latest.type)+' · '+new Date(latest.t).toLocaleString();
  $('view').replaceChildren();
  if (selected==='flows') return;
  const query = $('search').value.toLowerCase();
  const results = data[selected].filter(row => JSON.stringify(row).toLowerCase().includes(query));
  results.forEach(card);
  if (!results.length) add($('view'),'p', query ? 'No matching entries.' : selected === 'inventory' ?
    'Pass --inventory with a gf scan --json report.' : 'No entries yet.');
}
$('search').oninput = render;
async function refreshNow() {
  try {
    const response = await fetch('/api/status');
    if (!response.ok) throw new Error();
    const body = await response.text();
    if (last !== body) { data = JSON.parse(body);
      if (last === undefined && data.overview) selected = data.sourceFlows?.levels?.length ? 'flows' : 'overview';
      if (!data.overview && selected === 'overview') selected = 'entities';
      render(); last = body; }
    $('health').textContent = data.overview ? '● POLLED ' + new Date().toLocaleTimeString() : '● LOCAL · LIVE';
  } catch { $('health').textContent = '● STALE · CHECK PLAN'; }
}
async function refresh() {
  await refreshNow();
  setTimeout(refresh,2000);
}
refresh();
