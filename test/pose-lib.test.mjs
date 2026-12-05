// Rig-neutral humanoid pose library (tools/web/3d/pose-lib, lifted from the fighter-2.5d reference game): pose coverage and bone-map resolution. Node-only parts (no three.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { POSES, POSE_NAMES, BASE_ANIMS, MOVE_POSES, samplePose, blendSamples, plantFeet, mirrorSample, getPose } from '../tools/web/3d/pose-lib/library.js';

// ARCHITECTURE §4.3 base anims and §6 move vocabulary.
const SPEC_BASE = ['idle', 'walk', 'walkBack', 'crouch', 'jump', 'block', 'crouchBlock', 'hitHigh', 'hitLow', 'airHit', 'knockdown', 'getup', 'dizzy', 'ko', 'win', 'lose', 'intro', 'throw', 'thrown'];
const SPEC_MOVES = ['jab', 'straight', 'hook', 'uppercut', 'lowKick', 'midKick', 'highKick', 'roundhouse', 'sweep', 'crouchJab', 'crouchPunch', 'crouchKick', 'airPunch', 'airKick', 'divekick', 'projectile', 'spinAttack', 'risingAttack', 'dashAttack', 'headbutt', 'slam', 'grab', 'super', 'taunt'];

test('library covers every base anim and the whole move vocabulary', () => {
  for (const n of [...SPEC_BASE, ...SPEC_MOVES]) assert.ok(POSES[n], `missing pose ${n}`);
  assert.deepEqual([...BASE_ANIMS].sort(), [...SPEC_BASE].sort());
  assert.deepEqual([...MOVE_POSES].sort(), [...SPEC_MOVES].sort());
  assert.equal(POSE_NAMES.length, SPEC_BASE.length + SPEC_MOVES.length);
});

test('every pose samples finite angles for every canonical bone across t01', () => {
  for (const n of POSE_NAMES) for (const t of [0, 0.13, 0.3, 0.5, 0.77, 1]) {
    const s = samplePose(n, t);
    for (const b of CANONICAL_BONES) {
      assert.ok(Array.isArray(s.bones[b]) && s.bones[b].length === 3, `${n} ${b}`);
      for (const v of s.bones[b]) assert.ok(Number.isFinite(v), `${n}@${t} ${b}`);
    }
    assert.equal(s.root.length, 3);
  }
});

test('key times are within 0..1 and include both ends; moves start and end near the stance', () => {
  for (const n of POSE_NAMES) {
    const ts = Object.keys(POSES[n].keys).map(Number);
    assert.ok(ts.every((t) => t >= 0 && t <= 1), n);
    assert.ok(ts.includes(0) && ts.includes(1), n);
  }
  for (const n of SPEC_MOVES) {
    const a = samplePose(n, 0), b = samplePose(n, 1), mid = samplePose(n, 0.45);
    const diff = (x, y) => CANONICAL_BONES.reduce((s, k) => s + Math.abs(x.bones[k][0] - y.bones[k][0]) + Math.abs(x.bones[k][2] - y.bones[k][2]), 0);
    assert.ok(diff(a, mid) > 20, `${n} does not move`);
  }
});

test('unknown pose falls back to idle; loops wrap', () => {
  assert.equal(getPose('nope'), POSES.idle);
  assert.equal(samplePose('nope', 0.3).name, 'idle');
  assert.deepEqual(samplePose('idle', 1.25).bones.chest, samplePose('idle', 0.25).bones.chest);
});

test('air poses are not grounded; knockdown grounds on the body', () => {
  for (const n of ['jump', 'airHit', 'airPunch', 'airKick', 'divekick', 'thrown']) { const s = samplePose(n, 0.5); assert.equal(s.air, true, n); assert.equal(s.ground, null, n); }
  assert.equal(samplePose('knockdown', 1).ground, 'body');
  assert.equal(samplePose('jab', 0.4).ground, 'feet');
});

test('blendSamples interpolates and plantFeet equalizes leg reach', () => {
  const a = samplePose('idle', 0), b = samplePose('crouch', 0);
  const m = blendSamples(a, b, 0.5);
  assert.ok(Math.abs(m.bones.lThigh[0] - (a.bones.lThigh[0] + b.bones.lThigh[0]) / 2) < 1e-9);
  const s = { plant: 'both', bones: { hips: [0, 0, 0], lThigh: [30, 0, 0], lShin: [-10, 0, 0], rThigh: [-5, 0, 0], rShin: [-5, 0, 0] } };
  plantFeet(s, 1);
  const reach = (t, sh) => Math.cos(t * Math.PI / 180) + Math.cos((t + sh) * Math.PI / 180);
  assert.ok(Math.abs(reach(30, s.bones.lShin[0]) - reach(-5, s.bones.rShin[0])) < 1e-6);
  assert.ok(s.bones.rShin[0] <= 0, 'knee bends backward');
});

test('mirrorSample swaps sides', () => {
  const s = samplePose('jab', 0.45), m = mirrorSample(s);
  assert.deepEqual(m.bones.rUpperArm, [s.bones.lUpperArm[0], -s.bones.lUpperArm[1], s.bones.lUpperArm[2]]);
});


import { resolveBoneMap, splitSide, sanitizeNodeName, CANONICAL_BONES, CORE_BONES, mirrorBone } from '../tools/web/3d/pose-lib/bones.js';

const chain = (pairs) => pairs.map(([name, parent]) => ({ name, parent }));

const MIXAMO = chain([['Armature', null], ['mixamorig:Hips', 'Armature'], ['mixamorig:Spine', 'mixamorig:Hips'], ['mixamorig:Spine1', 'mixamorig:Spine'],
  ['mixamorig:Spine2', 'mixamorig:Spine1'], ['mixamorig:Neck', 'mixamorig:Spine2'], ['mixamorig:Head', 'mixamorig:Neck'], ['mixamorig:HeadTop_End', 'mixamorig:Head'],
  ...['Left', 'Right'].flatMap((s) => [[`mixamorig:${s}Shoulder`, 'mixamorig:Spine2'], [`mixamorig:${s}Arm`, `mixamorig:${s}Shoulder`], [`mixamorig:${s}ForeArm`, `mixamorig:${s}Arm`],
    [`mixamorig:${s}Hand`, `mixamorig:${s}ForeArm`], [`mixamorig:${s}UpLeg`, 'mixamorig:Hips'], [`mixamorig:${s}Leg`, `mixamorig:${s}UpLeg`], [`mixamorig:${s}Foot`, `mixamorig:${s}Leg`], [`mixamorig:${s}ToeBase`, `mixamorig:${s}Foot`]])]);
// three.js sanitizes names on load ("mixamorig:Hips" -> "mixamorigHips", "upper_arm.L" -> "upper_armL").
const sanitized = (nodes) => nodes.map((n) => ({ name: sanitizeNodeName(n.name), parent: n.parent && sanitizeNodeName(n.parent) }));
const RIGIFY = chain([['spine', null], ['spine.001', 'spine'], ['spine.002', 'spine.001'], ['spine.003', 'spine.002'], ['spine.004', 'spine.003'], ['spine.005', 'spine.004'],
  ['spine.006_end', 'spine.005'], ['headfront', 'spine.005'],
  ...['L', 'R'].flatMap((s) => [[`shoulder.${s}`, 'spine.003'], [`upper_arm.${s}`, `shoulder.${s}`], [`forearm.${s}`, `upper_arm.${s}`], [`hand.${s}`, `forearm.${s}`],
    [`thigh.${s}`, 'spine'], [`shin.${s}`, `thigh.${s}`], [`foot.${s}`, `shin.${s}`], [`toe.${s}`, `foot.${s}`]])]);
const QUAD = chain([['Root', null], ['Spine1', 'Root'], ['Spine2', 'Spine1'], ['Spine3', 'Spine2'], ['Neck', 'Spine3'], ['Head', 'Neck'], ['Tail1', 'Spine1'],
  ...['L', 'R'].flatMap((s) => [[`Front${s}_Upper`, 'Spine3'], [`Front${s}_Lower`, `Front${s}_Upper`], [`Hind${s}_Upper`, 'Spine1'], [`Hind${s}_Lower`, `Hind${s}_Upper`]])]);
const PARTS = ['Arm_R.001', 'Arm_L.001', 'Foot_R.001', 'Foot_L.001', 'Ear_R.001', 'Ear_L.001', 'Torso.001', 'Hood.001', 'Face.001'].map((n) => ({ name: 'Bun_' + n, parent: null }));

test('mixamo (raw and sanitized names)', () => {
  for (const nodes of [MIXAMO, sanitized(MIXAMO)]) {
    const m = resolveBoneMap(nodes);
    const k = (s) => sanitizeNodeName(m[s]);
    assert.equal(k('hips'), 'mixamorigHips'); assert.equal(k('chest'), 'mixamorigSpine2'); assert.equal(k('spine'), 'mixamorigSpine');
    assert.equal(k('head'), 'mixamorigHead'); assert.equal(k('neck'), 'mixamorigNeck');
    assert.equal(k('lUpperArm'), 'mixamorigLeftArm'); assert.equal(k('rForearm'), 'mixamorigRightForeArm');
    assert.equal(k('lThigh'), 'mixamorigLeftUpLeg'); assert.equal(k('lShin'), 'mixamorigLeftLeg'); assert.equal(k('rFoot'), 'mixamorigRightFoot');
  }
});

test('rigify / Meshy (sanitized)', () => {
  const m = resolveBoneMap(sanitized(RIGIFY));
  assert.deepEqual([m.hips, m.spine, m.chest, m.neck, m.head], ['spine', 'spine001', 'spine003', 'spine004', 'spine005']);
  assert.deepEqual([m.lUpperArm, m.lForearm, m.lHand, m.rThigh, m.rShin, m.rFoot], ['upper_armL', 'forearmL', 'handL', 'thighR', 'shinR', 'footR']);
});

test('custom quadruped-ish rig resolves arms to front legs, legs to hind legs, tail', () => {
  const m = resolveBoneMap(QUAD);
  assert.equal(m.hips, 'Spine1'); assert.equal(m.chest, 'Spine3'); assert.equal(m.head, 'Head'); assert.equal(m.neck, 'Neck');
  assert.equal(m.lUpperArm, 'FrontL_Upper'); assert.equal(m.rForearm, 'FrontR_Lower'); assert.equal(m.lThigh, 'HindL_Upper'); assert.equal(m.rShin, 'HindR_Lower');
  assert.equal(m.tail, 'Tail1');
});

test('part rig by name; manifest entries win', () => {
  const m = resolveBoneMap(PARTS, null, { parts: true });
  assert.equal(m.lUpperArm, 'Bun_Arm_L.001'); assert.equal(m.rUpperArm, 'Bun_Arm_R.001'); assert.equal(m.lFoot, 'Bun_Foot_L.001'); assert.equal(m.hips, 'Bun_Torso.001');
  const m2 = resolveBoneMap(PARTS, { head: 'Bun_Hood.001', lThigh: ['Bun_Foot_L.001'] }, { parts: true });
  assert.equal(m2.head, 'Bun_Hood.001'); assert.deepEqual(m2.lThigh, ['Bun_Foot_L.001']);
  for (const b of CANONICAL_BONES) assert.ok(b in m2);
});

test('manifest names resolve against sanitized node names', () => {
  const m = resolveBoneMap(sanitized(MIXAMO), { hips: 'mixamorig:Hips', lHand: 'mixamorig:LeftHand' });
  assert.equal(m.hips, 'mixamorigHips'); assert.equal(m.lHand, 'mixamorigLeftHand');
});

test('splitSide and mirrorBone', () => {
  assert.deepEqual(splitSide('upper_arm.L'), { side: 'l', base: 'upperarm' });
  assert.deepEqual(splitSide('upper_armR'), { side: 'r', base: 'upperarm' });
  assert.deepEqual(splitSide('mixamorig:LeftForeArm'), { side: 'l', base: 'forearm' });
  assert.deepEqual(splitSide('FrontL_Upper'), { side: 'l', base: 'frontupper' });
  assert.equal(splitSide('spine.001').side, null);
  assert.equal(mirrorBone('lThigh'), 'rThigh'); assert.equal(mirrorBone('hips'), 'hips');
  assert.ok(CORE_BONES.every((b) => CANONICAL_BONES.includes(b)));
});

test('pose vocabulary matches the fighter2d engine (every move pose and base anim has a pose)', async () => {
  const F = await import('../templates/web-project/src/lib/fighter2d.js');
  for (const n of [...F.POSES, ...F.BASE_ANIMS]) assert.ok(POSES[n], `pose-lib lacks ${n}`);
});
test('pose-lib stays dependency-free except three (poser.js only)', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../tools/web/3d/pose-lib/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    const specs = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
    for (const s of specs) assert.ok(s.startsWith('./') || s === 'three' || s.startsWith('three/addons/'), `${f} imports ${s}`);
    if (f !== 'poser.js' && f !== 'gallery.js') assert.ok(!specs.includes('three'), `${f} must not need three`);
  }
});
