import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {journal,sourceFlows} from '../factory-core/console/observer.mjs';
import {projectFlow} from '../factory-core/console/flows.mjs';

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'flows-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
test('watch only emits real transitions and distinguishes dispatch',t=>{
  const log=journal(fixture(t)), data={assets:[],jobs:[],tasks:[],warnings:[]};
  log.watch(data);log.watch(data);
  data.assets.push({file:'src/a.js',modified:1,present:true});log.watch(data);
  data.assets[0].modified++;log.watch(data);
  data.assets=[];log.watch(data);
  log.job({id:'a',item:'task.check',state:'succeeded'});
  const rows=log.merge(data).jobs;
  assert.deepEqual(rows.map(r=>r.type),['flx:station.state','bgf:file.removed','bgf:file.changed','bgf:file.added','bgf:watch.started']);
  assert.equal(rows[0].origin,'Dispatch');
});
test('scene order, proposal milestones and chapter links are read without execution',t=>{
  const root=fixture(t);
  mkdirSync(join(root,'src/levels'),{recursive:true});mkdirSync(join(root,'docs'));
  writeFileSync(join(root,'src/levels/scenes.js'),"throw Error();\nexport const SCENES = [\n{id:'a',name:'Start',bg:'sun'},\n{id:'b',name:'End',bg:'sea'}\n];");
  writeFileSync(join(root,'docs/GAME-PLAN.md'),'| 1. Road | Day | Run | Jump |\n## Milestones (Proposal)\n1. **Test** Run\n2. **Review** Show');
  const data={warnings:[],entities:[],tasks:[]};
  data.sourceFlows=sourceFlows(root,data);
  assert.deepEqual(projectFlow(data,'levels').edges,[['scene.a','scene.b']]);
  assert.equal(projectFlow(data,'story').nodes[0].name,'1. Road');
  assert.equal(projectFlow(data,'tasks').nodes[0].kind,'Proposal');
});
test('task dependencies point forward, story branches remain distinct',()=>{
  const data={tasks:[],entities:[{kind:'task',id:'task.a',relations:{requires:['task.b']}},{kind:'task',id:'task.b'},
    {kind:'beat',id:'beat.a',relations:{nextBeat:['beat.b','beat.c']}},{kind:'beat',id:'beat.b'},{kind:'beat',id:'beat.c'}]};
  assert.deepEqual(projectFlow(data,'tasks').edges,[['task.b','task.a']]);
  assert.equal(projectFlow(data,'story').edges.length,2);
});
