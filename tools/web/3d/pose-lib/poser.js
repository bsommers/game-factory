// Apply rig-neutral pose samples (library.js) to a three.js model: skinned rigs (bone aiming in a measured character frame)
// and part rigs (mesh parts re-parented under pivots). Renderer-generic: no game names. See README.md.
import * as THREE from 'three';
import { resolveBoneMap, CANONICAL_BONES } from './bones.js';
import { groupOf, plantFeet } from './library.js';

const D2R = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const CF = new THREE.Vector3(0, 0, 1), CL = new THREE.Vector3(1, 0, 0);   // character frame: +Z forward, +X left, +Y up
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion();

/** Per canonical bone: parent for accumulation, rest kind, tip bone, side, hinge flex direction (character frame). */
export const BONE_SPEC = {
  hips: { root: true },
  spine: { parent: 'hips', rest: 'bind', tip: ['chest', 'neck', 'head'] },
  chest: { parent: 'spine', rest: 'bind', tip: ['neck', 'head'] },
  neck: { parent: 'chest', rest: 'bind', tip: ['head'] },
  head: { parent: 'neck', rest: 'bind', tip: [] },
  lUpperArm: { parent: 'chest', rest: 'down', tip: ['lForearm', 'lHand'], side: 1, flex: CF, child: 'lForearm' },
  lForearm: { parent: 'lUpperArm', rest: 'down', tip: ['lHand'], side: 1 },
  lHand: { parent: 'lForearm', rest: 'down', tip: [], side: 1, optional: true },
  rUpperArm: { parent: 'chest', rest: 'down', tip: ['rForearm', 'rHand'], side: -1, flex: CF, child: 'rForearm' },
  rForearm: { parent: 'rUpperArm', rest: 'down', tip: ['rHand'], side: -1 },
  rHand: { parent: 'rForearm', rest: 'down', tip: [], side: -1, optional: true },
  lThigh: { parent: 'hips', rest: 'down', tip: ['lShin', 'lFoot'], side: 1, flex: CF.clone().negate(), child: 'lShin' },
  lShin: { parent: 'lThigh', rest: 'down', tip: ['lFoot'], side: 1 },
  lFoot: { parent: 'hips', rest: 'bind', tip: [], side: 1, level: true },
  rThigh: { parent: 'hips', rest: 'down', tip: ['rShin', 'rFoot'], side: -1, flex: CF.clone().negate(), child: 'rShin' },
  rShin: { parent: 'rThigh', rest: 'down', tip: ['rFoot'], side: -1 },
  rFoot: { parent: 'hips', rest: 'bind', tip: [], side: -1, level: true },
  tail: { parent: 'hips', rest: 'bind', tip: [] },
};
const ORDER = CANONICAL_BONES;

/** Quaternion (character frame) for euler-semantic angles [x, y, z] deg on a segment with rest direction `rest` and side `side`. */
export function semanticQuat(rest, ang, side = 1, out = new THREE.Quaternion()) {
  const [x, y, z] = ang;
  out.identity();
  if (!x && !y && !z) return out;
  const ax = _v1.copy(rest).cross(CF); if (ax.lengthSq() < 1e-6) ax.copy(CL); ax.normalize();
  const s = _v2.copy(CL).multiplyScalar(side >= 0 ? 1 : -1);
  const az = _v3.copy(rest).cross(s); if (az.lengthSq() < 1e-6) az.copy(UP).multiplyScalar(side >= 0 ? 1 : -1); az.normalize();
  if (y) out.setFromAxisAngle(_v4.copy(rest).normalize(), y * D2R);
  if (z) out.premultiply(_q4.setFromAxisAngle(az, z * D2R));
  if (x) out.premultiply(_q4.setFromAxisAngle(ax, x * D2R));
  return out;
}

/** Whole-body rotation about the hips: x pitch forward (about +L), y yaw left (about +Up), z roll toward the left (about -F). */
export function hipsQuat(ang, out = new THREE.Quaternion()) {
  const [x, y, z] = ang;
  out.setFromAxisAngle(UP, y * D2R);
  out.multiply(_q4.setFromAxisAngle(CL, x * D2R));
  out.multiply(_q4.setFromAxisAngle(_v4.set(0, 0, -1), z * D2R));
  return out;
}

/** Collect {name, parent} for every node under root (for resolveBoneMap). */
export function nodeList(root) {
  const out = [];
  root.traverse((o) => { if (o !== root) out.push({ name: o.name, parent: o.parent && o.parent !== root ? o.parent.name : null, isBone: !!o.isBone, isMesh: !!o.isMesh }); });
  return out;
}

/** Find the character frame from left/right landmarks: returns { charQ (char->model), forward (model space) }. */
function measureFrame(get, root, forwardHint) {
  const pairs = [['lThigh', 'rThigh'], ['lUpperArm', 'rUpperArm'], ['lFoot', 'rFoot']];
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  for (const [a, b] of pairs) {
    const A = get(a), B = get(b);
    if (!A || !B) continue;
    const pa = A.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), pb = B.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const L = pa.sub(pb); L.y = 0;
    if (L.lengthSq() < 1e-8) continue;
    L.normalize();
    const F = new THREE.Vector3().crossVectors(L, UP).normalize();
    return { L, F };
  }
  const F = (forwardHint || new THREE.Vector3(0, 0, 1)).clone().normalize();
  return { L: new THREE.Vector3().crossVectors(UP, F).normalize(), F };
}

function parseForward(s) {
  const m = /^([+-])?([XYZ])$/i.exec(String(s || '+Z').trim()); if (!m) return new THREE.Vector3(0, 0, 1);
  const v = new THREE.Vector3(); v[m[2].toLowerCase()] = m[1] === '-' ? -1 : 1; return v;
}

/**
 * Skinned-rig poser. `root` = the model's scene root (its local frame is the "model space"). Call `capture()` once in bind pose
 * (before any AnimationMixer update), then every frame: (mixer.update or resetToBind) -> apply(sample) -> ground().
 */
export class SkinnedPoser {
  constructor(root, { bones = null, forward = '+Z' } = {}) {
    this.root = root; this.kind = 'skinned';
    const nodes = nodeList(root).filter((n) => n.isBone || !n.isMesh);
    this.map = resolveBoneMap(nodes, bones);
    this.obj = {};
    for (const b of ORDER) {
      const n = this.map[b]; const name = Array.isArray(n) ? n[0] : n;
      this.obj[b] = name ? root.getObjectByName(name) ?? null : null;
    }
    this.forwardHint = parseForward(forward);
    this.capture();
  }

  /** Measure bind state: character frame, rest directions, hinge axes, tips, bind local rotations, sole offset. */
  capture() {
    const root = this.root; root.updateMatrixWorld(true);
    const { L, F } = measureFrame((b) => this.obj[b], root, this.forwardHint);
    this.forward = F.clone();
    const m = new THREE.Matrix4().makeBasis(L, UP, F);
    this.charQ = new THREE.Quaternion().setFromRotationMatrix(m);   // char -> model
    const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
    const toChar = rootQ.clone().multiply(this.charQ).invert();        // world -> char
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    this.bindLocal = {}; this.rest = {}; this.tip = {}; this.flexLocal = {}; this.len = {};
    const allBones = new Set(); root.traverse((o) => { if (o.isBone) allBones.add(o); });
    this.allBones = [...allBones];
    this.allBind = this.allBones.map((o) => [o.position.clone(), o.quaternion.clone(), o.scale.clone()]);
    for (const b of ORDER) {
      const o = this.obj[b]; if (!o) continue;
      this.bindLocal[b] = o.quaternion.clone();
      const spec = BONE_SPEC[b];
      // Tip: first present canonical tip, else the farthest direct child bone (HeadTop_End, toe, finger root, tail2).
      let tip = null;
      for (const t of spec.tip || []) if (this.obj[t] && this.obj[t] !== o) { tip = this.obj[t]; break; }
      if (!tip && !spec.root) {
        let best = 0;
        for (const c of o.children) {
          if (!c.isBone && c.type !== 'Object3D') continue;
          if (/headfront|eye|ear|jaw/i.test(c.name)) continue;
          const d = c.position.length(); if (d > best) { best = d; tip = c; }
        }
      }
      this.tip[b] = tip;
      const p = o.getWorldPosition(new THREE.Vector3());
      if (tip) {
        const dir = tip.getWorldPosition(new THREE.Vector3()).sub(p);
        this.len[b] = dir.clone().applyMatrix4(new THREE.Matrix4().extractRotation(rootInv)).length();
        dir.normalize().applyQuaternion(toChar);
        this.rest[b] = spec.rest === 'down' ? DOWN.clone() : spec.rest === 'up' ? UP.clone() : dir.clone();
        this.bindDir = this.bindDir || {}; this.bindDir[b] = dir.clone();
      } else this.rest[b] = spec.rest === 'down' ? DOWN.clone() : UP.clone();
      if (b === 'lFoot' || b === 'rFoot') { const r = this.rest[b]; if (Math.abs(r.y) > 0.9 || !tip) this.rest[b] = new THREE.Vector3(0, -0.3, 1).normalize(); }
      if (spec.flex) {
        const wq = o.getWorldQuaternion(new THREE.Quaternion());
        const flexW = spec.flex.clone().applyQuaternion(rootQ.clone().multiply(this.charQ));
        this.flexLocal[b] = flexW.applyQuaternion(wq.invert());
      }
    }
    // Leg length ratio (shin:thigh) for plantFeet, sole offset (foot bone height above the lowest vertex in bind).
    const lt = this.len.lThigh, ls = this.len.lShin;
    this.legRatio = lt && ls ? ls / lt : 1;
    const box = new THREE.Box3();
    root.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); box.union(bb); } });
    box.applyMatrix4(rootInv);
    this.bindBox = box;
    const footY = ['lFoot', 'rFoot', 'lShin', 'rShin'].map((b) => this.obj[b]).filter(Boolean)
      .map((o) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(rootInv).y);
    this.sole = footY.length ? Math.max(0, Math.min(...footY) - box.min.y) : 0;
    this.groundBones = ['lFoot', 'rFoot', 'lShin', 'rShin'].map((b) => this.obj[b]).filter(Boolean);
    for (const b of ['lFoot', 'rFoot']) if (this.tip[b]) this.groundBones.push(this.tip[b]);
    this.bodyBones = ORDER.map((b) => this.obj[b]).filter(Boolean).concat(Object.values(this.tip).filter(Boolean));
    if (!this.obj.lShin && !this.obj.lFoot) this.sole = 0;
  }

  /** Restore every bone of the skeleton to its bind transform (use when no clip drives the base). */
  resetToBind() {
    for (let i = 0; i < this.allBones.length; i++) {
      const o = this.allBones[i], [p, q, s] = this.allBind[i];
      o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s);
    }
  }

  /** Apply a pose sample (library.samplePose) on top of the current (bind or clip) state. */
  apply(sample, { weight = 1 } = {}) {
    const root = this.root; root.updateMatrixWorld(true);
    const W = sample.weights || {};
    const bonesIn = sample.bones;
    plantFeet(sample, this.legRatio);
    const worldChar = root.getWorldQuaternion(_q1).multiply(this.charQ).clone();
    const worldCharInv = worldChar.clone().invert();
    const accum = {};
    // Hips: whole-body delta rotation.
    accum.hips = hipsQuat(bonesIn.hips || [0, 0, 0], new THREE.Quaternion());
    const hips = this.obj.hips;
    if (hips) {
      const w = (W.hips ?? 1) * weight;
      if (w > 0) {
        const base = hips.quaternion.clone();
        const delta = worldChar.clone().multiply(accum.hips).multiply(worldCharInv);
        const wq = hips.getWorldQuaternion(new THREE.Quaternion());
        const pw = hips.parent.getWorldQuaternion(new THREE.Quaternion());
        hips.quaternion.copy(pw.invert().multiply(delta.multiply(wq)));
        if (w < 1) hips.quaternion.slerpQuaternions(base, hips.quaternion.clone(), w);
        hips.updateMatrixWorld(true);
      }
    }
    for (const b of ORDER) {
      if (b === 'hips') continue;
      const spec = BONE_SPEC[b];
      const ang = bonesIn[b] || [0, 0, 0];
      let par = spec.parent; while (par && !accum[par]) par = BONE_SPEC[par]?.parent;
      const parentAcc = par ? accum[par] : accum.hips;
      const own = semanticQuat(this.rest[b] || DOWN, ang, spec.side ?? 1, new THREE.Quaternion());
      const acc = spec.level ? accum.hips.clone().multiply(own) : parentAcc.clone().multiply(own);
      accum[b] = acc;
      const o = this.obj[b]; if (!o) continue;
      const w = (W[groupOf(b)] ?? 1) * weight; if (w <= 0) continue;
      if (spec.optional && !ang[0] && !ang[1] && !ang[2]) continue;      // hands follow the forearm unless posed
      const base = o.quaternion.clone();
      const wq = o.getWorldQuaternion(new THREE.Quaternion());
      const pw = o.parent.getWorldQuaternion(new THREE.Quaternion());
      let newW;
      const tip = this.tip[b];
      if (tip) {
        const want = this.rest[b].clone().applyQuaternion(acc).applyQuaternion(worldChar).normalize();
        const cur = tip.getWorldPosition(_v1).sub(o.getWorldPosition(_v2)).normalize();
        const q1 = new THREE.Quaternion().setFromUnitVectors(cur, want);
        if (this.flexLocal[b]) {
          // Two-vector alignment: also turn the hinge (elbow/knee) so the child bends in its natural plane.
          const childB = spec.child;
          const cAcc = acc.clone().multiply(semanticQuat(this.rest[childB] || DOWN, bonesIn[childB] || [0, 0, 0], spec.side, _q3));
          const cWant = (this.rest[childB] || DOWN).clone().applyQuaternion(cAcc).applyQuaternion(worldChar);
          let wantFlex = cWant.sub(want.clone().multiplyScalar(cWant.dot(want)));
          if (wantFlex.lengthSq() < 0.02) wantFlex = spec.flex.clone().applyQuaternion(acc).applyQuaternion(worldChar);
          wantFlex.sub(want.clone().multiplyScalar(wantFlex.dot(want))).normalize();
          const f1 = this.flexLocal[b].clone().applyQuaternion(wq).applyQuaternion(q1);
          f1.sub(want.clone().multiplyScalar(f1.dot(want)));
          if (f1.lengthSq() > 1e-6 && wantFlex.lengthSq() > 1e-6) {
            f1.normalize();
            const ang2 = Math.atan2(_v3.crossVectors(f1, wantFlex).dot(want), f1.dot(wantFlex));
            q1.premultiply(_q2.setFromAxisAngle(want, ang2));
          }
        }
        newW = q1.multiply(wq);
        // Twist: hinge bones already carry it through wantFlex; others turn about their own axis.
        if (ang[1] && !this.flexLocal[b]) newW.premultiply(_q2.setFromAxisAngle(want, ang[1] * D2R));
      } else {
        // No tip (head without an end bone, foot without toes): apply the own rotation as a delta.
        const delta = worldChar.clone().multiply(own).multiply(worldCharInv);
        newW = delta.multiply(wq);
      }
      o.quaternion.copy(pw.invert().multiply(newW));
      if (w < 1) o.quaternion.slerpQuaternions(base, o.quaternion.clone(), w);
      o.updateMatrixWorld(true);
    }
  }

  /** Lowest point (in `space` local coords) of the feet (mode 'feet') or the whole skeleton ('body'), minus the sole. */
  lowest(space, mode = 'feet') {
    const list = mode === 'body' || !this.groundBones.length ? this.bodyBones : this.groundBones;
    const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
    let min = Infinity;
    for (const o of list) { const y = o.getWorldPosition(_v1).applyMatrix4(inv).y; if (y < min) min = y; }
    const s = space.matrixWorld.clone().invert().multiply(this.root.matrixWorld); const k = new THREE.Vector3().setFromMatrixScale(s).y;
    const pad = mode === 'body' ? (this.bindBox.max.y - this.bindBox.min.y) * 0.06 : this.sole;
    return min - pad * k;
  }
}

/**
 * Part-rig poser: a model made of separate meshes (no skin). Mapped parts (manifest `bones` -> node names) are re-parented under
 * pivot groups at their joint (limbs: top of bbox; head: bottom); unmapped meshes follow the part they overlap most.
 */
export class PartPoser {
  constructor(root, { bones = null, forward = '+Z' } = {}) {
    this.root = root; this.kind = 'parts';
    root.updateMatrixWorld(true);
    const nodes = nodeList(root);
    this.map = resolveBoneMap(nodes, bones, { parts: true });
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const meshes = []; root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const boxOf = (o) => { const b = new THREE.Box3().setFromObject(o); return b.applyMatrix4(rootInv); };
    const objsOf = (b) => { const n = this.map[b]; if (!n) return []; return (Array.isArray(n) ? n : [n]).map((x) => root.getObjectByName(x)).filter(Boolean); };
    // Limb parts: an arm is the first mapped of upper/fore/hand; a leg the first of thigh/shin/foot.
    const groups = {
      body: objsOf('hips').concat(objsOf('spine'), objsOf('chest')),
      head: objsOf('head').concat(objsOf('neck')),
      lArm: objsOf('lUpperArm').concat(objsOf('lForearm'), objsOf('lHand')),
      rArm: objsOf('rUpperArm').concat(objsOf('rForearm'), objsOf('rHand')),
      lLeg: objsOf('lThigh').concat(objsOf('lShin'), objsOf('lFoot')),
      rLeg: objsOf('rThigh').concat(objsOf('rShin'), objsOf('rFoot')),
      tail: objsOf('tail'),
    };
    const all = new THREE.Box3(); for (const m of meshes) all.union(boxOf(m));
    this.bindBox = all;
    const gbox = {};
    for (const [g, list] of Object.entries(groups)) { if (!list.length) continue; const b = new THREE.Box3(); for (const o of list) b.union(boxOf(o)); gbox[g] = b; }
    // Character frame from left/right part centres.
    const cen = (g) => gbox[g]?.getCenter(new THREE.Vector3());
    let L = null;
    for (const [a, b] of [['lArm', 'rArm'], ['lLeg', 'rLeg']]) { if (gbox[a] && gbox[b]) { L = cen(a).sub(cen(b)); L.y = 0; if (L.lengthSq() > 1e-8) break; L = null; } }
    const F = L ? new THREE.Vector3().crossVectors(L.normalize(), UP).normalize() : parseForward(forward);
    if (!L) L = new THREE.Vector3().crossVectors(UP, F).normalize();
    this.forward = F.clone();
    this.charQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(L, UP, F));
    this.charQInv = this.charQ.clone().invert();
    // Assign unmapped meshes to the group whose box they overlap most (else body).
    const assigned = new Map(); for (const [g, list] of Object.entries(groups)) for (const o of list) o.traverse((m) => { if (m.isMesh) assigned.set(m, g); });
    for (const m of meshes) {
      if (assigned.has(m)) continue;
      const b = boxOf(m); let best = 'body', score = -Infinity;
      const c = b.getCenter(new THREE.Vector3());
      for (const [g, gb] of Object.entries(gbox)) {
        const ib = b.clone().intersect(gb); const ov = ib.isEmpty() ? 0 : ib.getSize(new THREE.Vector3()).toArray().reduce((p, q) => p * q, 1);
        const vol = b.getSize(new THREE.Vector3()).toArray().reduce((p, q) => p * Math.max(q, 1e-4), 1);
        const s = ov / vol * 10 - gb.distanceToPoint(c) / Math.max(1e-3, all.max.y - all.min.y) + (g === 'body' ? 0.05 : 0);
        if (s > score) { score = s; best = g; }
      }
      assigned.set(m, best);
      (groups[best] ||= []).push(m);
    }
    // Pivots: body at the hips (bottom-centre of the body box, raised to leg-top), others at their joints.
    const H = all.max.y - all.min.y;
    const bodyB = gbox.body || all;
    const legTop = Math.max(gbox.lLeg?.max.y ?? all.min.y + H * 0.3, gbox.rLeg?.max.y ?? all.min.y + H * 0.3);
    const hipP = new THREE.Vector3((bodyB.min.x + bodyB.max.x) / 2, Math.min(legTop, bodyB.max.y), (bodyB.min.z + bodyB.max.z) / 2);
    const holder = new THREE.Group(); holder.name = 'partHolder';
    root.add(holder);
    const body = new THREE.Group(); body.name = 'pivot_body'; body.position.copy(hipP); holder.add(body); body.updateMatrixWorld(true);
    this.pivots = { body };
    const mkPivot = (g, at) => { const p = new THREE.Group(); p.name = 'pivot_' + g; body.add(p); p.position.copy(at).sub(hipP); p.updateMatrixWorld(true); this.pivots[g] = p; return p; };
    for (const g of ['head', 'lArm', 'rArm', 'lLeg', 'rLeg', 'tail']) {
      const b = gbox[g]; if (!b) continue;
      const c = b.getCenter(new THREE.Vector3());
      const at = g === 'head' ? new THREE.Vector3(c.x, b.min.y, c.z)
        : g === 'tail' ? b.clampPoint(hipP, new THREE.Vector3())
          : new THREE.Vector3(c.x, b.max.y - (b.max.y - b.min.y) * (g.endsWith('Arm') ? 0.15 : 0.05), c.z);
      mkPivot(g, at);
      this.restLen = this.restLen || {}; this.restLen[g] = Math.max(1e-3, b.max.y - b.min.y);
    }
    root.updateMatrixWorld(true);
    for (const m of meshes) { const g = assigned.get(m) || 'body'; (this.pivots[g] || body).attach(m); }
    this.meshes = meshes;
    this.H = H;
    this.legRatio = 1;
  }

  resetToBind() { for (const p of Object.values(this.pivots)) p.quaternion.identity(); }

  /** Map a char-frame rotation into the pivot's parent space (model space here). */
  _toModel(q) { return this.charQ.clone().multiply(q).multiply(this.charQInv); }

  apply(sample, { weight = 1 } = {}) {
    const B = sample.bones; const Z = [0, 0, 0];
    plantFeet(sample, 1);
    const hipsQ = hipsQuat(B.hips || Z, new THREE.Quaternion());
    // The torso is one piece: hips * spine * chest (each about the vertical rest axis).
    const torso = semanticQuat(UP, B.spine || Z, 1, new THREE.Quaternion()).multiply(semanticQuat(UP, B.chest || Z, 1, _q2));
    const body = hipsQ.clone().multiply(torso);
    this.pivots.body.quaternion.slerpQuaternions(new THREE.Quaternion(), this._toModel(body), weight);
    const torsoInv = torso.clone().invert();
    const limb = (g, up, lo, side, legs) => {
      const p = this.pivots[g]; if (!p) return;
      const q1 = semanticQuat(DOWN, B[up] || Z, side, new THREE.Quaternion());
      const q2 = q1.clone().multiply(semanticQuat(DOWN, B[lo] || Z, side, _q3));
      const d = DOWN.clone().applyQuaternion(q1).add(DOWN.clone().applyQuaternion(q2).multiplyScalar(0.9)).normalize();
      let q = new THREE.Quaternion().setFromUnitVectors(DOWN, d);
      if (legs) q = torsoInv.clone().multiply(q);                // legs ride the hips, not the torso
      p.quaternion.slerpQuaternions(new THREE.Quaternion(), this._toModel(q), weight);
    };
    limb('lArm', 'lUpperArm', 'lForearm', 1, false); limb('rArm', 'rUpperArm', 'rForearm', -1, false);
    limb('lLeg', 'lThigh', 'lShin', 1, true); limb('rLeg', 'rThigh', 'rShin', -1, true);
    if (this.pivots.head) {
      const q = semanticQuat(UP, B.neck || Z, 1, new THREE.Quaternion()).multiply(semanticQuat(UP, B.head || Z, 1, _q2));
      this.pivots.head.quaternion.slerpQuaternions(new THREE.Quaternion(), this._toModel(q), weight);
    }
    if (this.pivots.tail) this.pivots.tail.quaternion.slerpQuaternions(new THREE.Quaternion(), this._toModel(semanticQuat(UP, B.tail || Z, 1, new THREE.Quaternion())), weight);
    this.root.updateMatrixWorld(true);
  }

  lowest(space) {
    const inv = new THREE.Matrix4().copy(space.matrixWorld).invert();
    let min = Infinity; const box = new THREE.Box3();
    for (const m of this.meshes) {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.copy(m.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(inv, m.matrixWorld));
      if (box.min.y < min) min = box.min.y;
    }
    return min;
  }
}
const _m = new THREE.Matrix4();

/** Pick the poser for a model: SkinnedPoser when it has a skeleton, PartPoser otherwise (or when rig === 'parts'). */
export function createPoser(root, opts = {}) {
  let skinned = false; root.traverse((o) => { if (o.isSkinnedMesh) skinned = true; });
  return (opts.rig === 'parts' || !skinned) ? new PartPoser(root, opts) : new SkinnedPoser(root, opts);
}
