#!/usr/bin/env node
// Map a rigged (or part-pivot) GLB onto a canonical humanoid bone set so game code can pose any character the same way.
// Canonical keys: hips spine chest neck head lUpperArm lForearm lHand rUpperArm rForearm rHand lThigh lShin lFoot rThigh rShin rFoot tail
// Works for Mixamo ("mixamorig:LeftArm"), Meshy/Blender rigify-basic ("upper_arm.L", "spine.003"), custom Blender rigs
// ("FrontL_Upper", "HindUpper.L", "Tail1": quadruped front legs -> arms, hind legs -> legs) and unskinned part models
// (mesh node names such as "DumbBunny_Arm_L"). Missing bones are null. Also reports rig type, bind-pose height, forward axis,
// a guessed clip map {idle, walk, run, win, special, intro} and the joint list.
//   node tools/3d/glb-rig-map.mjs model.glb [--json]
//   import { rigMap } from './glb-rig-map.mjs'; rigMap(bytes, { bones: { lHand: 'MyHand' }, clips: { win: 'Dance' } })
// Needs the factory's gltf-anim.js (templates/web-project/src/lib, or a game's src/lib); override with GLTF_ANIM=<path>.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const candidates = [process.env.GLTF_ANIM, '../../../templates/web-project/src/lib/gltf-anim.js', '../../src/lib/gltf-anim.js', '../../../src/lib/gltf-anim.js']
  .filter(Boolean).map((p) => path.resolve(here, p));
const animPath = candidates.find((p) => fs.existsSync(p));
if (!animPath) throw new Error('glb-rig-map: gltf-anim.js not found (set GLTF_ANIM)');
const A = await import(pathToFileURL(animPath).href);

export const CANON = ['hips', 'spine', 'chest', 'neck', 'head', 'lUpperArm', 'lForearm', 'lHand', 'rUpperArm', 'rForearm', 'rHand',
  'lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot', 'tail'];
export const CLIP_KEYS = ['idle', 'walk', 'run', 'win', 'special', 'intro'];

const END = /(_end|\.end|end$|top_?end|headfront|middle|index|thumb|pinky|ring|toe|finger|f_)/i;
/** 'l' | 'r' | null from a joint/part name (Left*, *.L, *_L, L_*, HindL_*, FrontR_*). */
export function sideOf(name) {
  const n = name.replace(/^mixamorig\d*:/i, '');
  if (/left/i.test(n)) return 'l';
  if (/right/i.test(n)) return 'r';
  if (/(?:[._\s-]|^)l(?:[._\s-]|$|\d)/i.test(n) || /(hind|front|fore|arm|leg|foot|hand|ear)l(?:[._\s-]|$)/i.test(n)) return 'l';
  if (/(?:[._\s-]|^)r(?:[._\s-]|$|\d)/i.test(n) || /(hind|front|fore|arm|leg|foot|hand|ear)r(?:[._\s-]|$)/i.test(n)) return 'r';
  return null;
}
const strip = (name) => name.replace(/^mixamorig\d*:/i, '').replace(/(left|right)/ig, '').replace(/(?:[._\s-]|^)[lr](?=[._\s-]|$)/ig, '').replace(/(hind|front|fore)[lr](?=[._\s-]|$)/ig, '$1').toLowerCase();

const LIMB = {
  upperArm: (s) => /upper_?arm|^arm$|^_?arm\b|front_?upper|frontupper|fore_?upper|^front_?leg_?upper/.test(s) || /^arm[._]?\d*$/.test(s),
  forearm: (s) => /fore_?arm|lower_?arm|front_?lower|frontlower|elbow/.test(s),
  hand: (s) => /^hand$|^hand[._]?\d*$|hand$|front_?paw|frontpaw|wrist/.test(s) && !/hand_?end/.test(s),
  thigh: (s) => /thigh|up_?leg|upper_?leg|hind_?upper|hindupper/.test(s),
  shin: (s) => /shin|calf|lower_?leg|^leg$|^leg[._]?\d*$|hind_?lower|hindlower|knee/.test(s),
  foot: (s) => /foot|hind_?paw|hindpaw|ankle/.test(s),
};

/**
 * @param {Uint8Array|Buffer} bytes GLB file
 * @param {{bones?:object, clips?:object, forward?:string, rig?:string}} [over] explicit values win over the guesses
 */
export function rigMap(bytes, over = {}) {
  const model = A.parseAnimGLB(new Uint8Array(bytes)), warnings = [];
  const skinned = model.skins.length > 0;
  const idxs = skinned ? model.skins[0].joints : model.nodes.filter((n) => n.mesh !== undefined).map((n) => n.index);
  const nodes = idxs.map((i) => model.nodes[i]);
  const names = nodes.map((n) => n.name);
  const parentName = (name) => { const n = model.nodes.find((x) => x.name === name); const p = n ? model.parent[n.index] : -1; return p >= 0 ? model.nodes[p].name : null; };
  const rig = over.rig || (!skinned ? 'parts' : names.some((n) => /^mixamorig/i.test(n)) ? 'mixamo'
    : names.some((n) => /^upper_arm\.[LR]$|^spine\.00\d$/.test(n)) ? 'rigify' : 'skinned');
  const bones = Object.fromEntries(CANON.map((k) => [k, null]));
  const pick = (test, side) => names.find((n) => !END.test(n.replace(/^mixamorig\d*:/i, '')) && (side ? sideOf(n) === side : true) && test(strip(n), n)) ?? null;
  for (const side of ['l', 'r']) {
    for (const [k, test] of Object.entries(LIMB)) {
      let hit = pick(test, side);
      // mixamo "LeftArm" is the upper arm, "LeftLeg" the shin: strip() turns them into "arm" / "leg".
      bones[side + k[0].toUpperCase() + k.slice(1)] = hit;
    }
  }
  // part models: one mesh per limb ("Arm_L", "Foot_R"): the arm part is the upper-arm pivot, a foot-only leg is the thigh pivot.
  if (!skinned) {
    for (const s of ['l', 'r']) {
      if (!bones[s + 'UpperArm']) bones[s + 'UpperArm'] = pick((x) => /arm/.test(x), s);
      if (!bones[s + 'Thigh']) { const f = bones[s + 'Foot'] || pick((x) => /leg|foot/.test(x), s); if (f) { bones[s + 'Thigh'] = f; if (bones[s + 'Foot'] === f) bones[s + 'Foot'] = null; } }
    }
  }
  bones.head = pick((s) => /^head$|^head[._]?\d*$|head$|hood|helmet|skull/.test(s) && !/headtop|head_?end|headfront/.test(s));
  bones.neck = pick((s) => /neck/.test(s));
  bones.tail = names.find((n) => /tail/i.test(n) && !END.test(n)) ?? null;
  if (skinned) {
    const chain = (n) => { const out = []; let p = n; while (p) { out.push(p); p = parentName(p); } return out; };
    const shoulderish = (n) => n && /shoulder|clavicle/i.test(n);
    const ua = bones.lUpperArm || bones.rUpperArm, th = bones.lThigh || bones.rThigh;
    let chest = ua ? parentName(ua) : null; if (shoulderish(chest)) chest = parentName(chest);
    let hips = th ? parentName(th) : null;
    if (hips && /root|armature/i.test(hips) && names.includes(hips) === false) hips = null;
    bones.chest = chest; bones.hips = hips;
    if (rig === 'rigify') { // rigify-basic: spine(hips) spine.001 spine.002 spine.003(chest) spine.004(neck) spine.005(head)
      if (!bones.neck && names.includes('spine.004')) bones.neck = 'spine.004';
      if (!bones.head && names.includes('spine.005')) bones.head = 'spine.005';
    }
    if (chest && hips) {
      const up = chain(chest); const i = up.indexOf(hips);
      if (i > 1) bones.spine = up[i - 1]; else if (i === 1) bones.spine = null;
    }
    if (bones.spine === bones.hips || bones.spine === bones.chest) bones.spine = null;
  } else {
    const torso = pick((s) => /torso|body|chest|trunk/.test(s));
    bones.hips = pick((s) => /hips|pelvis/.test(s)) || torso; bones.chest = pick((s) => /chest/.test(s)) || torso;
  }
  Object.assign(bones, over.bones || {});
  for (const [k, v] of Object.entries(bones)) if (v && !model.nodes.some((n) => n.name === v)) { warnings.push(`bone ${k} -> "${v}" is not a node`); bones[k] = null; }

  // height + forward from the bind pose
  const pose = A.poseAt(model, null, 0), W = A.worldMatrices(model, pose);
  const b = A.posedBounds(model, null, 0);
  const pos = (name) => { const n = model.nodes.find((x) => x.name === name); return n ? [W[n.index][12], W[n.index][13], W[n.index][14]] : null; };
  let fwd = over.forward || null;
  if (!fwd) {
    const hf = model.nodes.find((n) => /headfront/i.test(n.name)), head = bones.head && pos(bones.head), hips = bones.hips && pos(bones.hips);
    let d = null;
    if (hf && head) { const p = pos(hf.name); d = [p[0] - head[0], p[2] - head[2]]; }
    else if (head && hips && Math.hypot(head[0] - hips[0], head[2] - hips[2]) > 0.25 * Math.abs(head[1] - hips[1])) d = [head[0] - hips[0], head[2] - hips[2]];
    fwd = !d ? '+Z' : Math.abs(d[1]) >= Math.abs(d[0]) ? (d[1] >= 0 ? '+Z' : '-Z') : (d[0] >= 0 ? '+X' : '-X');
    if (!d) warnings.push('forward axis not detectable, assumed +Z');
  }
  const clipNames = model.animations.map((a) => a.name), g = A.guessStates(clipNames), clips = {};
  for (const k of CLIP_KEYS) clips[k] = null;
  clips.idle = g.idle ?? null; clips.walk = g.walk ?? null; clips.run = g.run ?? null;
  clips.win = clipNames.find((n) => /win|victory|danc|cheer|celebr|outro/i.test(n)) ?? null;
  clips.special = clipNames.find((n) => /special|spin|power|shoot|box|attack|punch|kick|cast|squat/i.test(n) && !Object.values(clips).includes(n)) ?? null;
  clips.intro = clipNames.find((n) => /intro|summon|taunt|stomp|enter/i.test(n) && !Object.values(clips).includes(n)) ?? null;
  Object.assign(clips, over.clips || {});
  for (const [k, v] of Object.entries(clips)) if (v && !clipNames.includes(v)) { warnings.push(`clip ${k} -> "${v}" not in file`); clips[k] = null; }
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  return { rig, skinned, height: b ? r4(b.size[1]) : null, bounds: b && { min: b.min.map(r4), max: b.max.map(r4) }, forward: fwd, bones, clips,
    clipNames, joints: names, warnings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, flag] = process.argv.slice(2);
  if (!file) { console.error('usage: glb-rig-map.mjs model.glb [--json]'); process.exit(2); }
  const r = rigMap(fs.readFileSync(file));
  if (flag === '--json') { console.log(JSON.stringify(r, null, 2)); process.exit(0); }
  console.log(`${file}: rig=${r.rig} height=${r.height} forward=${r.forward} clips=[${r.clipNames.join(', ')}]`);
  for (const k of CANON) console.log(`  ${k.padEnd(10)} ${r.bones[k] ?? '-'}`);
  console.log('  clips', JSON.stringify(r.clips));
  for (const w of r.warnings) console.log('  warn', w);
}
