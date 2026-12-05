// Headless three.js check of the fighter view (run by view.test.mjs with tools/3d/three-node-loader.mjs; no WebGL needed):
// loads both GLBs, builds a FighterView per side at the sim's collision height, plays a bot match and poses both bodies from the
// snapshots exactly like src/render/view.js, then prints JSON metrics: scale, grounding, facing, pose motion and body overlap.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const { FighterView } = await import(path.join(ROOT, 'src/render/fighter-view.js'));
const { separateFighters } = await import(path.join(ROOT, 'src/render/separate.js'));
const { ROSTER } = await import(path.join(ROOT, 'src/data/roster.js'));
const { LADDER } = await import(path.join(ROOT, 'src/data/ladder.js'));
const { createGame } = await import(path.join(ROOT, 'src/sim/game.js'));
const { createBot } = await import(path.join(ROOT, 'src/sim/autopilot.js'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/models/manifest.json'), 'utf8'));

async function loadGltf(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  return new Promise((res, rej) => new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '', res, rej));
}
function bbox(fv) {
  const box = new THREE.Box3();
  fv.group.updateMatrixWorld(true);
  fv.group.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingBox(); box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
  return box;
}
const scene = new THREE.Scene();
const out = { fighters: {}, frames: 0, overlapFrames: 0, maxOverlap: 0, floatFrames: 0, sinkFrames: 0, facingErrors: 0, anims: {} };
const views = {};
for (const id of Object.keys(ROSTER)) {
  const gltf = await loadGltf(manifest[id].file);
  const mk = (side) => new FighterView({ id, gltf, entry: manifest[id], height: ROSTER[id].pushbox.h / 100, width: ROSTER[id].pushbox.w, side });
  const fv = mk(0); scene.add(fv.group);
  fv.pose('idle', 0.25, 1);
  const idle = bbox(fv), hand0 = fv.poser.obj.rHand.getWorldPosition(new THREE.Vector3());
  fv.pose('straight', 0.4, 1);
  const hand1 = fv.poser.obj.rHand.getWorldPosition(new THREE.Vector3()), foot = fv.poser.obj.rFoot.getWorldPosition(new THREE.Vector3());
  fv.pose('highKick', 0.45, 1);
  const kick = fv.poser.obj.rFoot.getWorldPosition(new THREE.Vector3());
  out.fighters[id] = { want: ROSTER[id].pushbox.h / 100, idleH: idle.max.y - idle.min.y, idleMinY: idle.min.y, punchReach: hand1.distanceTo(hand0), kickRise: kick.y - foot.y };
  views[id] = mk;
  fv.dispose();
}
for (const lv of LADDER) {
  const g = createGame({ seed: 4, level: { ...lv, introFrames: 30 } }), bot = createBot({ skill: 1, seed: 4 });
  const fvs = [views[lv.p1](0), views[lv.p2](1)];
  for (const f of fvs) scene.add(f.group);
  for (let i = 0; i < 60 * 40 && !g.outcome; i++) {
    g.update(1 / 60, bot.decide(g));
    if (i % 4) continue;
    const s = g.snapshot();
    fvs.forEach((fv, k) => fv.update(s.fighters[k], 4 / 60));
    separateFighters(fvs, s.fighters);
    out.frames++;
    const [a, b] = fvs.map((fv) => fv.coreSpan()), dir = Math.sign(s.fighters[1].x - s.fighters[0].x) || 1;
    const ov = dir > 0 ? a[1] - b[0] : b[1] - a[0];
    const grounded = s.fighters.every((f) => f.y <= 1 && !['throw', 'thrown'].includes(f.state));
    if (grounded && ov > 0.02) { out.overlapFrames++; out.maxOverlap = Math.max(out.maxOverlap, ov); }
    s.fighters.forEach((f, k) => {
      out.anims[f.anim] = (out.anims[f.anim] ?? 0) + 1;
      // airborne, lying and jump-squat frames have no feet on the floor by design; a deep crouch may push a toe ~10 cm into it
      if (f.y > 1 || ['knockdown', 'ko', 'thrown', 'getup'].includes(f.state) || ['airHit', 'jump'].includes(f.anim)) return;
      const bb = bbox(fvs[k]);
      if (bb.min.y > 0.08) { out.floatFrames++; (out.floatAnims ??= {})[f.anim] = (out.floatAnims[f.anim] ?? 0) + 1; }
      if (bb.min.y < -0.12) { out.sinkFrames++; (out.sinkAnims ??= {})[f.anim] = (out.sinkAnims[f.anim] ?? 0) + 1; }
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(fvs[k].group.quaternion);
      if (Math.sign(fwd.x) !== f.face) out.facingErrors++;
    });
  }
  for (const f of fvs) f.dispose();
}
console.log(JSON.stringify(out));
