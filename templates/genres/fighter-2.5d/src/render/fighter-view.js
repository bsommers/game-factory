// One fighter on screen: a cloned GLB, its rig-neutral poser (src/render/pose, = the factory's tools/3d/pose-lib), optional base
// clips, scaling to the sim's collision height, facing, grounding and hit flash. Driven only by a snapshot fighter record
// ({x, y (cm), face, anim, animFrame, animLen, state, vx, flash, invuln}) or by pose name + t01 (gallery / tests).
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { createPoser } from './pose/poser.js';
import { samplePose, blendSamples, getPose } from './pose/library.js';

const D2R = Math.PI / 180;
export const TURN = 36;          // degrees the body turns toward the camera (3/4 view instead of a flat profile)
const CORE_BONES = ['hips', 'spine', 'chest', 'neck', 'head'];
const _v = new THREE.Vector3();
const angDamp = (a, b, k, dt) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * (1 - Math.exp(-k * dt)); };

/** Strip horizontal root motion from a clip's hips position track (keeps the vertical bob): the sim owns x. */
function stripRootMotion(clip, hipsName, bind) {
  for (const tr of clip.tracks) {
    if (tr.name !== hipsName + '.position') continue;
    for (let i = 0; i < tr.values.length; i += 3) { tr.values[i] = bind.x; tr.values[i + 2] = bind.z; }
  }
  return clip;
}

export class FighterView {
  /**
   * @param {object} o { id, gltf, entry (manifest entry: bones, forward, rig, clips, tint), height (m: draw at the sim pushbox
   *   height so bodies and hitboxes share one scale), width (pushbox w, cm: torso keep-out for separateFighters), side (0|1) }
   */
  constructor({ id, gltf, entry = {}, height = 1.7, width = 70, side = 0 }) {
    this.id = id; this.entry = entry; this.side = side;
    this.coreHalf = (width || 70) / 200;
    const model = skeletonClone(gltf.scene);
    this.mats = [];
    const seen = new Map();
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      const ms = [].concat(o.material).map((m) => {
        if (!seen.has(m)) {
          const c = m.clone();
          if (entry.tint && c.color && !c.map) c.color.lerp(new THREE.Color(entry.tint), 0.2);
          if (c.emissive) { c.userData.baseEmissive = c.emissive.clone(); c.userData.baseEI = c.emissiveIntensity ?? 1; }
          seen.set(m, c); this.mats.push(c);
        }
        return seen.get(m);
      });
      o.material = Array.isArray(o.material) ? ms : ms[0];
    });
    this.group = new THREE.Group(); this.group.name = 'fighter_' + id;
    this.holder = new THREE.Group(); this.group.add(this.holder);
    this.holder.add(model); this.model = model;
    this.group.updateMatrixWorld(true);
    this.poser = createPoser(model, { bones: entry.bones || null, forward: entry.forward || '+Z', rig: entry.rig });
    const bb = this.poser.bindBox;
    // Centre the body (hips) over the group origin (= sim x).
    const hips = this.poser.obj?.hips;
    const c = hips ? hips.getWorldPosition(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().copy(model.matrixWorld).invert()) : bb.getCenter(new THREE.Vector3());
    const cm = c.clone().applyQuaternion(model.quaternion).multiply(model.scale);
    model.position.x -= cm.x; model.position.z -= cm.z;
    model.updateMatrixWorld(true);
    this.height = height;
    this.k = height / Math.max(1e-3, bb.max.y - bb.min.y);
    this.holder.scale.setScalar(this.k);
    this.baseY = -bb.min.y * this.k;
    this.holder.position.y = this.baseY;
    const F = this.poser.forward;
    this.yawOff = Math.atan2(F.x, F.z);
    // Optional base clips (manifest entry.clips = {idle: 'clipName', walk: ..., win: ...}); poses with s.clip blend over them.
    this.mixer = null; this.actions = {}; this.activeClip = null; this.clipW = 0;
    if (gltf.animations?.length && this.poser.kind === 'skinned' && entry.clips) {
      this.mixer = new THREE.AnimationMixer(model);
      for (const [k, name] of Object.entries(entry.clips)) {
        const src = name && gltf.animations.find((a) => a.name === name);
        if (!src) continue;
        const clip = src.clone();
        if (hips) stripRootMotion(clip, hips.name, this.poser.bindPos ?? hips.position.clone());
        const a = this.mixer.clipAction(clip); a.setEffectiveWeight(0); a.play();
        this.actions[k] = a;
      }
    }
    this.cur = null; this.from = null; this.blendT = 1; this.blendDur = 0.1; this.anim = null; this.phase = 0; this.animTime = 0;
    this.yaw = null; this.time = 0; this.flash = 0;
  }

  /** Set a pose directly (gallery, tests). */
  pose(name, t01, face = 1, x = 0) {
    return this.update({ x: x * 100, y: 0, face, anim: name, animFrame: t01, animLen: 1, state: 'gallery', flash: 99 }, 0, { forceT: t01 });
  }

  update(f, dt, opts = {}) {
    this.time += dt;
    const anim = getPose(f.anim) === getPose('idle') && f.anim !== 'idle' ? 'idle' : f.anim;
    const def = getPose(anim);
    if (anim !== this.anim) {
      this.from = this.cur; this.blendT = 0; this.anim = anim; this.animTime = 0;
      this.blendDur = /^(hit|airHit|block)/.test(anim) ? 0.04 : def.loop ? 0.14 : 0.07;
      if (!def.loop) this.phase = 0;
    }
    this.animTime += dt; this.blendT += dt;
    let t01;
    if (opts.forceT != null) t01 = opts.forceT;
    else if (def.loop) {
      const speed = /^walk/.test(anim) ? Math.max(0.6, Math.min(1.8, Math.abs(f.vx ?? 3) / 3)) : 1;
      this.phase += dt * speed / (def.period || 1); t01 = this.phase;
    } else t01 = f.animLen > 0 ? (f.animFrame ?? 0) / f.animLen : Math.min(1, this.animTime / 0.6);
    let s = samplePose(anim, t01);
    const action = s.clip ? this.actions[s.clip] : null;
    if (!action) s = { ...s, weights: { hips: 1, spine: 1, head: 1, arms: 1, legs: 1, tail: 1 } };
    const blended = this.from && dt > 0 && this.blendT < this.blendDur ? blendSamples(this.from, s, this.blendT / this.blendDur) : s;
    this.cur = s;
    this.poser.resetToBind();
    if (this.mixer) {
      this.clipW = action === this.activeClip ? Math.min(1, this.clipW + dt / 0.15) : 0;
      this.activeClip = action;
      for (const a of Object.values(this.actions)) a.setEffectiveWeight(a === action ? Math.max(0.001, this.clipW) : 0);
      this.mixer.update(action ? dt : 0);
      if (!action) this.poser.resetToBind();
    }
    // Facing: the model's forward points along +X (face 1) or -X, turned toward the camera by TURN.
    const theta = (f.face >= 0 ? 90 - TURN : -90 + TURN) * D2R - this.yawOff;
    this.yaw = this.yaw == null || dt === 0 ? theta : angDamp(this.yaw, theta, 18, dt);
    this.group.rotation.y = this.yaw;
    this.group.position.set(f.x / 100, f.y / 100, 0);
    this.holder.position.y = this.baseY;
    this.group.updateMatrixWorld(true);
    this.poser.apply(blended);
    const r = blended.root || [0, 0, 0];                       // root offset (fractions of height) along the facing
    this.group.position.x += r[0] * this.height * (f.face >= 0 ? 1 : -1);
    this.group.position.y += r[1] * this.height;
    this.group.updateMatrixWorld(true);
    if (blended.ground && (f.y ?? 0) <= 1) {                   // feet (or the lying body) on the floor
      const low = this.poser.lowest(this.group, blended.ground);
      if (Number.isFinite(low)) { this.holder.position.y -= low; this.group.updateMatrixWorld(true); }
    }
    const fl = f.flash ?? 99, hot = fl < 8 ? 1 - fl / 8 : 0;   // hit flash + wake-up invulnerability blink
    const blink = f.invuln && Math.floor(this.time * 20) % 2 === 0 ? 0.25 : 0;
    this.flash = hot;
    for (const m of this.mats) {
      if (!m.emissive) continue;
      if (hot > 0 || blink > 0) { // warm flash on a hit, a short cool glint on a block
        if (f.blocking) m.emissive.setRGB(0.45, 0.65, 1); else m.emissive.setRGB(1, 0.5 * hot + blink, 0.4 * hot + blink);
        m.emissiveIntensity = (f.blocking ? 0.3 : 0.6) * hot + blink;
      }
      else if (m.userData.baseEmissive) { m.emissive.copy(m.userData.baseEmissive); m.emissiveIntensity = m.userData.baseEI; }
    }
    return blended;
  }

  /** Posed body interval along x (spine chain hips..head) padded by half the pushbox width: what separateFighters keeps apart. */
  coreSpan() {
    let lo = Infinity, hi = -Infinity;
    for (const k of CORE_BONES) {
      const b = this.poser.obj?.[k]; if (!b) continue;
      const x = b.getWorldPosition(_v).x; if (x < lo) lo = x; if (x > hi) hi = x;
    }
    if (!Number.isFinite(lo)) lo = hi = this.group.position.x;
    return [lo - this.coreHalf, hi + this.coreHalf];
  }

  /** Visual-only horizontal nudge (never fed back to the sim). */
  shift(dx) { this.group.position.x += dx; this.group.updateMatrixWorld(true); }

  headPos(out = new THREE.Vector3()) {
    const h = this.poser.obj?.head || this.poser.pivots?.head;
    return h ? h.getWorldPosition(out) : out.set(this.group.position.x, this.group.position.y + this.height * 0.9, 0);
  }

  dispose() { this.group.removeFromParent(); for (const m of this.mats) m.dispose(); this.mixer?.stopAllAction(); }
}
