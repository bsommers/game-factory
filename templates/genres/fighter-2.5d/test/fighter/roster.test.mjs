// Roster + assets parity: every fighter def validates against the engine, ids line up across ROSTER / LOOKS / the model manifest,
// move poses exist in the pose library, the two archetypes keep their identity, models are small and loadable.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateFighterDef, POSES, allMoves, frameDataTable } from '../../src/lib/fighter2d.js';
import { ROSTER, ROSTER_IDS, LOOKS, getFighter } from '../../src/data/roster.js';
import { STAGES } from '../../src/data/stages.js';
import { POSE_NAMES } from '../../src/render/pose/library.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/models/manifest.json'), 'utf8'));

test('every fighter def validates with no errors and its id matches its roster key', () => {
  for (const id of ROSTER_IDS) {
    const v = validateFighterDef(ROSTER[id], { poses: POSES });
    assert.deepEqual(v.errors, [], id);
    assert.equal(ROSTER[id].id, id);
  }
  assert.throws(() => getFighter('nobody'), /unknown fighter/);
});

test('ROSTER, LOOKS and the model manifest list the same ids; each model file exists, is a GLB and < 500 KB', () => {
  assert.deepEqual(Object.keys(LOOKS).sort(), [...ROSTER_IDS].sort());
  for (const id of ROSTER_IDS) {
    const e = manifest[id]; assert.ok(e, `manifest entry for ${id}`);
    const f = path.join(ROOT, e.file); assert.ok(fs.existsSync(f), e.file);
    const b = fs.readFileSync(f); assert.equal(b.toString('latin1', 0, 4), 'glTF', `${e.file} is a GLB`);
    assert.ok(b.length < 500 * 1024, `${e.file} is ${Math.round(b.length / 1024)} KB`);
    for (const k of ['hips', 'spine', 'chest', 'head', 'lUpperArm', 'rUpperArm', 'lThigh', 'rThigh']) assert.ok(e.bones?.[k], `${id} bones.${k}`);
    assert.ok(/^#[0-9a-f]{6}$/i.test(LOOKS[id].color), `${id} color`);
  }
});

test('every move pose and the throw pose have a procedural pose in the pose library', () => {
  for (const id of ROSTER_IDS) {
    const def = ROSTER[id];
    for (const mv of allMoves(def)) assert.ok(POSE_NAMES.includes(mv.pose), `${id} ${mv.id} pose ${mv.pose}`);
    assert.ok(POSE_NAMES.includes(def.throw.pose));
  }
});

test('archetypes: Red has an invulnerable rising anti-air and no projectile; Blue has a projectile special and a super', () => {
  const red = ROSTER.red, blue = ROSTER.blue;
  const aa = red.specials.find((s) => s.command === '623P');
  assert.ok(aa && aa.move.invuln && aa.move.motion.some((m) => m.vy > 0), 'Red 623P rises with invulnerability');
  assert.ok(!allMoves(red).some((m) => m.projectile && m !== red.super?.move), 'Red: no projectile special');
  assert.ok(blue.specials.some((s) => s.command === '236P' && s.move.projectile), 'Blue 236P projectile');
  for (const d of [red, blue]) assert.ok(d.super?.command === '236236P');
});

test('frame data table covers every move (docs: node tools/fighter-frame-data.mjs --roster src/data/roster.js)', () => {
  for (const id of ROSTER_IDS) {
    const rows = frameDataTable(ROSTER[id]);
    assert.equal(rows.length, allMoves(ROSTER[id]).length);
    for (const r of rows) assert.ok(r.startup >= 1 && r.total >= r.startup, `${id} ${r.id}`);
  }
});

test('stages: ids unique, walls wider than the max gap', () => {
  assert.equal(new Set(STAGES.map((s) => s.id)).size, STAGES.length);
  for (const s of STAGES) assert.ok(s.halfWidth * 2 > s.maxGap, s.id);
});
