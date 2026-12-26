import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(),'bgf-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const env = {...process.env,BGF_HOME:join(base,'state'),BGF_HANDBOOK:base};
  mkdirSync(join(base,'catalog'));
  writeFileSync(join(base,'catalog/repos.json'),'{"repos":[{"id":"game-factory"}]}');
  const run = (...args)=>spawnSync(process.execPath,['bin/bgf',...args],{env,encoding:'utf8'});
  return {base,env,run};
}

test('bgf isolates edits, observes changed indexes and rejects unapproved dispatch',t=>{
  const {base,env,run} = fixture(t);
  const game = join(base,'Active Game');
  mkdirSync(join(game,'assets'),{recursive:true});
  const index = join(game,'assets/index.json');
  writeFileSync(index,'{"assets":[]}');
  const first = JSON.parse(run(game,'--status').stdout);
  assert.match(first.assets[0].id,/0 indexed/);
  writeFileSync(index,'{"assets":[{}]}');
  const plan = JSON.parse(run(game,'--plan').stdout);
  plan.game = 'Private draft';
  writeFileSync(first.planPath,JSON.stringify(plan));
  const next = JSON.parse(run(game,'--status').stdout);
  assert.equal(next.game,plan.game);
  assert.match(next.assets[0].id,/1 indexed/);
  assert.notEqual(run(game,'--dispatch','task.other').status,0);
  if (process.platform!=='win32') assert.equal(run(game,'--dispatch','task.validate').status,0);
  assert.notEqual(run('new',game,'Overwrite').status,0);
  env.BGF_HOME=join(game,'state');
  assert.notEqual(run(game,'--status').status,0);
  assert.deepEqual(readdirSync(game),['assets']);
});

test('bgf new includes briefs and native test layout',t=>{
  const {base,run} = fixture(t);
  for (const engine of ['web','godot']) {
    const dir = join(base,engine);
    const result = run('new',dir,'Example',...engine==='web'?[]:['--godot']);
    assert.equal(result.status,0,result.stderr);
    for (const file of ['assets/README.md','docs/GAME-PLAN.md','spec/README.md','design/project.json',engine==='web'?'test':'game/tests'])
      assert.ok(existsSync(join(dir,file)),file);
    assert.equal(JSON.parse(run(dir,'--plan').stdout).game,'Example');
  }
});

test('source overview keeps checkpoint, headings, sprites and indexed paths separate from worker events',t=>{
  const {base,run}=fixture(t);
  const game=join(base,'observer');
  mkdirSync(join(game,'docs'),{recursive:true});
  mkdirSync(join(game,'assets/game/sprites'),{recursive:true});
  writeFileSync(join(game,'docs/CHECKPOINT.md'),'---\nstatus: Awaiting review\n---\nPrivate body');
  writeFileSync(join(game,'docs/GAME-PLAN.md'),'## Goals\nPrivate body');
  writeFileSync(join(game,'assets/game/sprites/sprites.json'),JSON.stringify({characters:{bird:{name:'Bird',poses:{fly:{}}}}}));
  writeFileSync(join(game,'assets/index.json'),JSON.stringify({assets:[{path:'missing.png'},{path:'../outside'}]}));
  const result=run(game,'--status');
  const data=JSON.parse(result.stdout);
  assert.equal(data.overview[0].name,'Awaiting review');
  assert.ok(data.overview.some(row=>row.summary==='Goals'));
  assert.ok(data.overview.some(row=>row.name==='Bird' && row.summary==='fly'));
  assert.ok(!result.stdout.includes('Private body'));
  assert.equal(data.assets.filter(a=>!a.present).length,1);
  assert.equal(data.jobs.length,0);
  assert.equal(data.entities.length,1);
  assert.ok(data.warnings.includes('Skipped unsafe asset reference'));
});

test('agent reporting persists in the sidecar and never writes game events',t=>{
  const {base,run}=fixture(t);
  const game=join(base,'reports');mkdirSync(game);
  assert.notEqual(run(game,'--report','bad/path','--state','running').status,0);
  const event=JSON.parse(run(game,'--report','task.validate','--state','blocked').stdout);
  assert.match(event.id,/^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
  const data=JSON.parse(run(game,'--status').stdout);
  assert.equal(data.jobs[0].origin,'Agent report');
  assert.equal(data.tasks[0].state,'blocked');
  assert.deepEqual(readdirSync(game),[]);
});
