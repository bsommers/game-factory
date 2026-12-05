#!/usr/bin/env node
// Procedural character spec JSON -> SKINNED GLB (glTF 2.0 binary) with a canonical humanoid bone set and animation clips.
// Runs in Node with three.js for geometry/math (via three-node-loader); writes the GLB itself (no FileReader/Blob needed).
//   node --import <game>/tools/3d/three-node-loader.mjs build-character-glb.mjs spec.json out.glb [--json]
//   import { buildCharacter, skinnedGLB } from './build-character-glb.mjs'; fs.writeFileSync(out, skinnedGLB(buildCharacter(spec)));
//
// Output conventions: metres, Y up, faces +Z, character's left = +X, feet on y=0, every bone has an identity rest rotation
// (so a game can pose bones with parent-space Euler angles), uniform scale. Bones (node names):
//   hips spine chest neck head  upperArm.L forearm.L hand.L  upperArm.R forearm.R hand.R
//   thigh.L shin.L foot.L  thigh.R shin.R foot.R  [tail tail.001 tail.002]  [cape cape.001]
// Clips: idle (guard bounce, loops), walk, win. Materials are flat PBR colours (toon-friendly); patterned materials
// (stripes, brindle, tabby, two-tone suits) use COLOR_0 vertex colours with a white base colour.
//
// Spec (all optional except name; colours are "#rrggbb" or a key of spec.materials):
// { "name": "Cujo", "height": 1.9, "species": "human|dog|cat|rabbit", "detail": 1 (0.3..1, scales segment counts: smaller GLBs),
//   "proportions": { legLength .45, torsoLength .30, neckLength .03, headRadius .10, shoulderWidth .24, hipWidth .12,
//                    armLength .40, chest 1, waist 1, belly 1, hips 1, armThickness 1, legThickness 1, handSize 1, footSize 1,
//                    headWidth 1, armAngle 14 },
//   "materials": { "<name>": { "color": "#hex", "roughness": .8, "metalness": 0, "emissive": "#hex", "glow": 1,
//                  "pattern": [ { "type": "stripes|brindle|tabby|sides|below|above|front|spots", "color": "#hex", ... } ] } },
//   "body": { torso, arms, legs, hands, feet, neck, head, tail: "<material>" },        // which material paints each region
//   "head": { "snout": { "length", "width", "height", "material" }, "nose": "<mat>", "jowls": bool, "fangs": bool,
//             "ears": { "type": "floppy|pointy|long|round", "length", "width", "material", "inner": "<mat>" },
//             "eyes": { "size", "iris": "<mat>", "spacing" }, "brows": "angry|neutral|none", "whiskers": bool,
//             "mouth": bool, "hair": "<mat>" },
//   "tail": { "type": "short|long|curl|stub", "length", "thickness", "material" },
//   "cape": { "material", "lining", "length", "width" },
//   "collar": { "material", "spikes": "<mat>", "tag": "<mat>" },  "mask": { "type": "domino", "material" },
//   "gloves": { "material", "cuff": bool },  "boots": { "material", "height" },  "belt": { "material", "buckle": "<mat>" },
//   "emblem": { "shape": "ring|star|bolt|diamond|paw", "material", "back": "<mat>", "size" },
//   "hat": { "type": "toilet|cap|none", ... },  "prop": { "type": "plunger|staff|none", "hand": "r|l" } }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- noise + patterns
const fract = (x) => x - Math.floor(x);
const hash3 = (x, y, z) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t), u = s(xf), v = s(yf), w = s(zf);
  const l = (a, b, t) => a + (b - a) * t, h = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** mask 0..1 of a pattern at unit-space point p (part = region name, ctx = skeleton landmarks). */
function patternMask(pt, p, part, ctx) {
  const n = vnoise(p.x * 18, p.y * 18, p.z * 18);
  switch (pt.type) {
    case 'stripes': { const f = pt.frequency ?? 120; return smooth(0.55, 0.75, 0.5 + 0.5 * Math.sin(p.y * f + n * 3)); }
    case 'tabby': { const f = pt.frequency ?? 95; const a = Math.atan2(p.x, p.z);
      return smooth(0.5, 0.72, 0.5 + 0.5 * Math.sin(p.y * f + Math.cos(a * 2) * 1.5 + n * 2.5)) * (part === 'belly' ? 0 : 1); }
    case 'brindle': { const a = Math.atan2(p.x, p.z), n2 = vnoise(p.x * 60, p.y * 14, p.z * 60), n3 = vnoise(p.x * 9 + 3, p.y * 9, p.z * 9);
      return smooth(0.72, 0.86, 0.5 + 0.5 * Math.sin(a * (pt.frequency ?? 16) + p.y * 30 + n * 2.2 + n2 * 2)) * smooth(0.25, 0.45, n3) * (pt.amount ?? 1); }
    case 'spots': return smooth(0.62, 0.7, vnoise(p.x * 30 + 7, p.y * 30, p.z * 30));
    case 'sides': { if (part !== 'torso' && !(pt.parts || []).includes(part)) return 0; const w = (pt.width ?? 0.55) * ctx.torsoRx(p.y); return smooth(w * 0.92, w * 1.08, Math.abs(p.x)); }
    case 'below': return (pt.parts && !pt.parts.includes(part)) ? 0 : p.y < (pt.y ?? ctx.hipY) * ctx.unit ? 1 : 0;
    case 'above': return (pt.parts && !pt.parts.includes(part)) ? 0 : p.y > (pt.y ?? ctx.hipY) * ctx.unit ? 1 : 0;
    case 'front': { if (!(pt.parts || ['torso']).includes(part)) return 0; const w = (pt.width ?? 0.5) * ctx.torsoRx(p.y);
      return p.z > 0 ? smooth(w * 1.1, w * 0.9, Math.abs(p.x)) * smooth(0.0, 0.03, p.z) : 0; }
    default: return 0;
  }
}

// ---------------------------------------------------------------- primitives (unit space, world rest pose)
// spec.detail (0.3..1, default 1) scales every primitive's segment count: 0.5 gives about a third of the triangles (small web GLBs).
let DETAIL = 1;
const D = (seg, min = 6) => (DETAIL === 1 ? seg : Math.max(min, Math.round(seg * DETAIL)));
const xform = (geo, m) => { geo.applyMatrix4(m); return geo; };
const clean = (geo) => { for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k); if (!geo.index) { const n = geo.attributes.position.count; geo.setIndex([...Array(n).keys()]); } return geo; };
function ell(c, r, rot = [0, 0, 0], seg = 24) {
  seg = D(seg, 8);
  const g = new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.7)));
  return clean(xform(g, new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(...r))));
}
const orient = (a, b) => new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
function cyl(a, b, r1, r2 = r1, seg = 16, open = false) {
  seg = D(seg);
  const h = a.distanceTo(b), g = new THREE.CylinderGeometry(r2, r1, h, seg, 1, open);
  return clean(xform(g, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), orient(a, b), V(1, 1, 1))));
}
function cone(base, tip, r, seg = 12, squash = 1, roll = 0) {
  seg = D(seg, 5);
  const h = base.distanceTo(tip), g = new THREE.ConeGeometry(r, h, seg);
  g.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, squash)); g.applyMatrix4(new THREE.Matrix4().makeRotationY(roll));
  return clean(xform(g, new THREE.Matrix4().compose(base.clone().add(tip).multiplyScalar(0.5), orient(base, tip), V(1, 1, 1))));
}
function torus(c, R, r, rot = [Math.PI / 2, 0, 0], scale = [1, 1, 1], seg = 32) {
  seg = D(seg, 8);
  const g = new THREE.TorusGeometry(R, r, 10, seg);
  return clean(xform(g, new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(...scale))));
}
function lathe(profile, c, seg = 28, scale = [1, 1, 1]) {
  seg = D(seg, 8);
  const g = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(Math.max(x, 1e-4), y)), seg);
  return clean(xform(g, new THREE.Matrix4().compose(c, new THREE.Quaternion(), V(...scale))));
}
/** Rounded box as a superellipsoid (no addons needed): size [x,y,z], radius ~ corner roundness. */
function rbox(c, size, radius, rot = [0, 0, 0]) {
  const g = new THREE.SphereGeometry(1, 24, 16), P = g.attributes.position, e = Math.min(0.6, Math.max(0.12, (radius / Math.min(...size)) * 1.6));
  for (let i = 0; i < P.count; i++) { const f = (v) => Math.sign(v) * Math.abs(v) ** e; P.setXYZ(i, f(P.getX(i)) * size[0] / 2, f(P.getY(i)) * size[1] / 2, f(P.getZ(i)) * size[2] / 2); }
  g.computeVertexNormals();
  return clean(xform(g, new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(1, 1, 1))));
}
/** Smooth lofted tube through centers with elliptical rings [rx, rz] (rz = the axis closest to world Z / Y), capped ends. */
function loft(centers, radii, { seg = 24, capA = true, capB = true, capRings = 5, ref = null } = {}) {
  seg = D(seg, 8); capRings = D(capRings, 2);
  const pos = [], idx = [], rings = [];
  const frames = centers.map((c, i) => {
    const t = (i === 0 ? centers[1].clone().sub(c) : i === centers.length - 1 ? c.clone().sub(centers[i - 1]) : centers[i + 1].clone().sub(centers[i - 1])).normalize();
    let r0 = ref ? ref.clone() : Math.abs(t.x) > 0.9 ? V(0, 0, 1) : V(1, 0, 0);
    const side = r0.sub(t.clone().multiplyScalar(r0.dot(t))).normalize(), other = t.clone().cross(side).normalize();
    return { t, side, other };
  });
  const ringAt = (c, f, rx, rz) => { const ring = []; for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2;
    ring.push(c.clone().addScaledVector(f.side, Math.cos(a) * rx).addScaledVector(f.other, Math.sin(a) * rz)); } return ring; };
  const capPts = (end, f, rx, rz, dir) => { const out = []; for (let j = 1; j <= capRings; j++) { const ph = (j / (capRings + 1)) * Math.PI / 2;
    const c = end.clone().addScaledVector(f.t, dir * Math.sin(ph) * Math.min(rx, rz) * 0.9); out.push(ringAt(c, f, rx * Math.cos(ph), rz * Math.cos(ph))); }
    return out; };
  if (capA) rings.push(...capPts(centers[0], frames[0], ...radii[0], -1).reverse());
  centers.forEach((c, i) => rings.push(ringAt(c, frames[i], ...radii[i])));
  if (capB) rings.push(...capPts(centers.at(-1), frames.at(-1), ...radii.at(-1), 1));
  for (const r of rings) for (const p of r) pos.push(p.x, p.y, p.z);
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) {
    const a = i * seg + k, b = i * seg + ((k + 1) % seg), c = (i + 1) * seg + k, d = (i + 1) * seg + ((k + 1) % seg);
    idx.push(a, c, b, b, c, d);
  }
  const addTip = (pt, ringI, flip) => { const ti = pos.length / 3; pos.push(pt.x, pt.y, pt.z);
    for (let k = 0; k < seg; k++) { const a = ringI * seg + k, b = ringI * seg + ((k + 1) % seg); flip ? idx.push(ti, a, b) : idx.push(ti, b, a); } };
  const minr = (r) => Math.min(...r) * 0.9;
  if (capA) addTip(centers[0].clone().addScaledVector(frames[0].t, -minr(radii[0])), 0, false); else addTip(centers[0], 0, false);
  if (capB) addTip(centers.at(-1).clone().addScaledVector(frames.at(-1).t, minr(radii.at(-1))), rings.length - 1, true); else addTip(centers.at(-1), rings.length - 1, true);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  // orientation sanity: make normals point outward (winding depends on frame handedness)
  g.computeVertexNormals();
  const n = g.attributes.normal, P = g.attributes.position, mid = centers[Math.floor(centers.length / 2)];
  const k0 = (capA ? capRings : 0) * seg + Math.floor(centers.length / 2) * seg;
  const out = V(P.getX(k0), P.getY(k0), P.getZ(k0)).sub(mid);
  if (out.dot(V(n.getX(k0), n.getY(k0), n.getZ(k0))) < 0) { const I = g.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } g.computeVertexNormals(); }
  return g;
}
/** Two-sided curved sheet (cape) from a grid function f(u,v)->Vector3; returns [outer, inner] geometries. */
function sheet(f, nu = 24, nv = 16, thick = 0.004) {
  const mk = (sign) => {
    const pos = [], idx = [], uv = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = f(i / nu, j / nv); pos.push(p.x, p.y, p.z + sign * thick); uv.push(i / nu, j / nv); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; sign < 0 ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    g.userData.v = Float32Array.from(uv.filter((_, k) => k % 2 === 1)); return g;
  };
  return [mk(-1), mk(1)];
}

// ---------------------------------------------------------------- the builder
const DEFAULT_P = { legLength: 0.45, torsoLength: 0.30, neckLength: 0.03, headRadius: 0.10, shoulderWidth: 0.24, hipWidth: 0.12, armLength: 0.40,
  chest: 1, waist: 1, belly: 1, hips: 1, armThickness: 1, legThickness: 1, handSize: 1, footSize: 1, headWidth: 1, armAngle: 14 };
const SPECIES = {
  human: { skin: '#e0ac83', ears: { type: 'round' }, eyes: { size: 0.016, spacing: 0.036 } },
  dog: { skin: '#c99a5b', ears: { type: 'floppy' }, snout: { length: 0.075, width: 0.05, height: 0.045 }, eyes: { size: 0.017, spacing: 0.04 } },
  cat: { skin: '#9a6a3a', ears: { type: 'pointy' }, eyes: { size: 0.022, spacing: 0.04 }, whiskers: true },
  rabbit: { skin: '#e8dcc8', ears: { type: 'long' }, eyes: { size: 0.02, spacing: 0.042 } },
};

export function buildCharacter(spec) {
  DETAIL = Math.min(1, Math.max(0.3, Number(spec.detail) || 1));
  const sp = SPECIES[spec.species] || SPECIES.human;
  const P = { ...DEFAULT_P, ...(spec.proportions || {}) };
  const mats = new Map();
  const defMat = (name, d) => { if (!mats.has(name)) mats.set(name, { name, roughness: 0.8, metalness: 0, ...d }); return name; };
  for (const [k, m] of Object.entries(spec.materials || {})) defMat(k, m);
  defMat('skin', { color: sp.skin, roughness: 0.85 });
  const H = (spec.head || {}), B = { torso: 'skin', arms: 'skin', legs: 'skin', hands: 'skin', feet: 'skin', neck: 'skin', head: 'skin', tail: 'skin', ...(spec.body || {}) };
  /** resolve "#hex" or material name -> material name (creating anonymous colour materials). */
  const M = (v, fallback, extra = {}) => { if (!v) return fallback; if (mats.has(v)) return v; if (/^#/.test(v)) return defMat(`${v.slice(1)}${extra.glow ? '_glow' : ''}`, { color: v, ...extra }); return fallback; };
  defMat('eyeWhite', { color: '#f6f3ec', roughness: 0.25 }); defMat('pupil', { color: '#0d0b0a', roughness: 0.2 });
  defMat('dark', { color: '#1b1412', roughness: 0.6 });

  // ---- skeleton (unit space: H ~ 1)
  const hipY = P.legLength, ankleY = 0.045, kneeY = ankleY + (hipY - ankleY) * 0.5;
  const spineY = hipY + P.torsoLength * 0.3, chestY = hipY + P.torsoLength * 0.62, neckY = hipY + P.torsoLength, headY = neckY + P.neckLength;
  const hr = P.headRadius, headC = V(0, headY + hr * 0.9, 0.005);
  const shY = neckY - 0.035, shX = P.shoulderWidth / 2, a = P.armAngle * DEG;
  const upper = P.armLength * 0.42, fore = P.armLength * 0.38, hand = P.armLength * 0.2;
  const chestRx = 0.115 * P.chest, chestRz = 0.075 * P.chest, waistRx = 0.098 * P.waist, waistRz = 0.068 * P.belly, hipRx = 0.1 * P.hips, hipRz = 0.07 * P.hips;
  const torsoRings = [[hipY - 0.065, hipRx * 0.75, hipRz * 0.8, 0], [hipY, hipRx, hipRz, 0], [spineY, waistRx, waistRz, 0.006 * (P.belly - 1) * 10],
    [chestY, chestRx, chestRz, 0.004], [shY, chestRx * 0.97, chestRz * 0.9, -0.004], [neckY - 0.008, 0.05 * Math.sqrt(P.chest) * (P.neckThickness ?? 1), 0.045 * (P.neckThickness ?? 1), -0.006]];
  const torsoRx = (y) => { for (let i = 0; i < torsoRings.length - 1; i++) { const [y0, r0] = torsoRings[i], [y1, r1] = torsoRings[i + 1]; if (y <= y1) return r0 + (r1 - r0) * Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); } return torsoRings.at(-1)[1]; };
  const bones = [];  // {name, parent, pos (unit, world rest), tip}
  const bone = (name, parent, pos, tip) => { bones.push({ name, parent, pos, tip }); return name; };
  bone('hips', null, V(0, hipY, 0)); bone('spine', 'hips', V(0, spineY, 0)); bone('chest', 'spine', V(0, chestY, 0));
  bone('neck', 'chest', V(0, neckY, 0)); bone('head', 'neck', V(0, headY, 0), V(0, headY + hr * 2, 0));
  const lim = {};
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    const d = V(sx * Math.sin(a), -Math.cos(a), 0), sh = V(sx * shX, shY, 0), el = sh.clone().addScaledVector(d, upper).add(V(0, 0, -0.008)), wr = el.clone().addScaledVector(d, fore).add(V(0, 0, 0.012));
    bone(`upperArm.${s}`, 'chest', sh); bone(`forearm.${s}`, `upperArm.${s}`, el); bone(`hand.${s}`, `forearm.${s}`, wr, wr.clone().addScaledVector(d, hand));
    const hp = V(sx * P.hipWidth / 2, hipY - 0.03, 0), kn = V(sx * P.hipWidth / 2 * 1.02, kneeY, 0.012), an = V(sx * P.hipWidth / 2 * 1.04, ankleY, -0.006);
    const footLen = 0.13 * P.footSize;
    bone(`thigh.${s}`, 'hips', hp); bone(`shin.${s}`, `thigh.${s}`, kn); bone(`foot.${s}`, `shin.${s}`, an, V(an.x, 0.02, footLen * 0.9));
    lim[s] = { sx, d, sh, el, wr, hp, kn, an, footLen };
  }
  const T = spec.tail && spec.tail.type !== 'none' ? { length: 0.3, thickness: 1, type: 'long', ...spec.tail } : null;
  let tailPts = null;
  if (T) {
    const root = V(0, hipY - 0.02, -hipRz * 0.85), L = T.length;
    const curve = T.type === 'short' || T.type === 'stub' ? [V(0, 0.4, -1), V(0, 0.75, -0.65)] : T.type === 'curl' ? [V(0, 0.2, -1), V(0.15, 1, -0.3)] : [V(0, -0.55, -0.85), V(0, 1, -0.25)];
    const p1 = root.clone().addScaledVector(curve[0].normalize(), L * 0.35), p2 = p1.clone().addScaledVector(curve[0].clone().add(curve[1]).normalize(), L * 0.33), p3 = p2.clone().addScaledVector(curve[1].normalize(), L * 0.32);
    bone('tail', 'hips', root); bone('tail.001', 'tail', p1); bone('tail.002', 'tail.001', p2, p3);
    tailPts = [root, p1, p2, p3];
  }
  const C = spec.cape ? { length: 0.5, width: 1, ...spec.cape } : null;
  if (C) { bone('cape', 'chest', V(0, shY + 0.01, -chestRz - 0.012)); bone('cape.001', 'cape', V(0, shY - C.length * 0.5, -chestRz - 0.045), V(0, shY - C.length, -chestRz - 0.08)); }
  const bi = new Map(bones.map((b, i) => [b.name, i]));
  const seg = (b) => { const kids = bones.filter((x) => x.parent === b.name && !/^(upperArm|thigh|tail|cape)/.test(x.name) || (x.parent === b.name && b.name.startsWith('tail')) || (x.parent === b.name && b.name.startsWith('cape')));
    const end = b.tip || (kids[0] ? kids[0].pos : b.pos.clone().add(V(0, 0.05, 0))); return [b.pos, end]; };
  const segs = new Map(bones.map((b) => [b.name, seg(b)]));

  // ---- parts
  const parts = [];
  const add = (geo, mat, skin, region) => { parts.push({ geo, mat, skin, region }); return geo; };
  const body = (r) => B[r];
  // torso
  add(loft(torsoRings.map(([y, , , z]) => V(0, y, z)), torsoRings.map(([, rx, rz]) => [rx, rz]), { seg: 32, capB: false, ref: V(1, 0, 0) }), body('torso'), ['hips', 'spine', 'chest', 'neck'], 'torso');
  // neck
  const neckR = 0.042 * Math.sqrt(P.chest) * (P.neckThickness ?? 1);
  add(loft([V(0, neckY - 0.03, -0.004), V(0, headY + hr * 0.5, 0)], [[neckR, neckR * 0.95], [neckR * 0.95, neckR * 0.9]], { seg: 20 }), body('neck'), ['chest', 'neck', 'head'], 'neck');
  // arms + hands
  for (const s of ['L', 'R']) {
    const L = lim[s], th = 0.034 * P.armThickness;
    add(loft([L.sh.clone().add(V(-L.sx * 0.01, 0.006, 0)), L.sh.clone().lerp(L.el, 0.5), L.el, L.el.clone().lerp(L.wr, 0.55), L.wr],
      [[th * 1.15, th * 1.1], [th, th * 0.95], [th * 0.82, th * 0.8], [th * 0.86, th * 0.8], [th * 0.68, th * 0.62]], { seg: 20, ref: V(0, 0, 1) }),
    body('arms'), [`upperArm.${s}`, `forearm.${s}`, 'chest'], 'arms');
    const hs = P.handSize, hc = L.wr.clone().addScaledVector(L.d, hand * 0.5), hm = M(spec.gloves?.material, body('hands'));
    add(ell(hc, [0.036 * hs, 0.045 * hs, 0.04 * hs], [0, 0, -L.sx * a]), hm, `hand.${s}`, 'hands');
    add(ell(hc.clone().add(V(-L.sx * 0.02 * hs, 0.012 * hs, 0.03 * hs)), [0.014 * hs, 0.022 * hs, 0.014 * hs], [0.4, 0, -L.sx * 0.4]), hm, `hand.${s}`, 'hands');
    if (spec.gloves && spec.gloves.cuff !== false) add(cyl(L.wr.clone().addScaledVector(L.d, -0.03), L.wr.clone().addScaledVector(L.d, 0.012), th * 0.75, th * 1.05, 18), hm, [`forearm.${s}`, `hand.${s}`], 'hands');
  }
  // legs + feet
  for (const s of ['L', 'R']) {
    const L = lim[s], th = 0.052 * P.legThickness;
    add(loft([L.hp.clone().add(V(0, 0.03, 0)), L.hp.clone().lerp(L.kn, 0.45), L.kn, L.kn.clone().lerp(L.an, 0.45), L.an.clone().add(V(0, 0.01, 0))],
      [[th * 1.12, th * 1.1], [th, th * 0.98], [th * 0.74, th * 0.74], [th * 0.72, th * 0.74], [th * 0.5, th * 0.5]], { seg: 22, ref: V(1, 0, 0) }),
    body('legs'), [`thigh.${s}`, `shin.${s}`, 'hips'], 'legs');
    const fm = M(spec.boots?.material, body('feet')), fl = L.footLen, fs2 = P.footSize;
    add(ell(V(L.an.x, 0.036, fl * 0.32), [0.046 * fs2, 0.036, fl * 0.56]), fm, `foot.${s}`, 'feet');
    if (spec.species && spec.species !== 'human' && !spec.boots) for (let t = -1; t <= 1; t++) add(ell(V(L.an.x + t * 0.022 * fs2, 0.022, fl * 0.82), [0.016 * fs2, 0.02, 0.022]), fm, `foot.${s}`, 'feet');
    if (spec.boots) { const bh = spec.boots.height ?? 0.12; add(loft([V(L.an.x, 0.03, -0.004), V(L.an.x, bh, 0.003)], [[th * 0.62, th * 0.66], [th * 0.68, th * 0.7]], { seg: 20, capA: false, capB: false }), fm, [`foot.${s}`, `shin.${s}`], 'feet');
      add(torus(V(L.an.x, bh, 0.003), th * 0.69, 0.007, [Math.PI / 2, 0, 0]), fm, `shin.${s}`, 'feet'); }
  }
  // head
  const hw = P.headWidth, species = spec.species || 'human';
  const hR = species === 'cat' ? [hr * 1.08 * hw, hr * 0.95, hr * 0.98] : species === 'dog' ? [hr * 1.02 * hw, hr * 0.98, hr * 1.0] : [hr * 0.86 * hw, hr * 1.04, hr * 0.94];
  add(ell(headC, hR, [0, 0, 0], 32), body('head'), 'head', 'head');
  const surfZ = (x, y) => headC.z + hR[2] * Math.sqrt(Math.max(0.05, 1 - ((x - headC.x) / hR[0]) ** 2 - ((y - headC.y) / hR[1]) ** 2));
  if (species === 'cat') { // cheeks fluff
    for (const sx of [1, -1]) add(ell(V(sx * hR[0] * 0.72, headC.y - hR[1] * 0.35, headC.z + hR[2] * 0.25), [hr * 0.42, hr * 0.36, hr * 0.5]), body('head'), 'head', 'head');
  }
  const E = { ...sp.eyes, ...(H.eyes || {}) }, eyeY = headC.y + (species === 'human' ? 0.05 : 0.18) * hR[1];
  const eyeMat = M(E.iris, defMat('iris', { color: '#3b2412', roughness: 0.3 })), glowEyes = E.glow;
  if (glowEyes) mats.get(eyeMat).emissive = mats.get(eyeMat).emissive || mats.get(eyeMat).color, mats.get(eyeMat).glow = glowEyes;
  // mask (domino) sits under the eyes
  if (spec.mask) {
    const mm = M(spec.mask.material, defMat('mask', { color: '#1f9a3a', roughness: 0.5 }));
    const shell = loft([-1.0, -0.5, 0, 0.5, 1.0].map((t) => { const x = t * hR[0] * 0.95, y = eyeY + 0.006 - Math.abs(t) * 0.004; return V(x, y, surfZ(x, y) - 0.012); }),
      [0.9, 1, 1, 1, 0.9].map((k) => [0.013 * k, 0.03 * k]), { seg: 16, ref: V(0, 1, 0) });
    add(shell, mm, 'head', 'mask');
    for (const sx of [1, -1]) add(cone(V(sx * hR[0] * 0.9, eyeY + 0.004, surfZ(sx * hR[0] * 0.9, eyeY) - 0.03), V(sx * hR[0] * 1.12, eyeY + 0.02, headC.z - hR[2] * 0.05), 0.02, 10, 0.4), mm, 'head', 'mask');
  }
  for (const sx of [1, -1]) {
    const ex = sx * E.spacing * (hR[0] / hr), ez = surfZ(ex, eyeY) - E.size * 0.35 + (spec.mask ? 0.008 : 0);
    add(ell(V(ex, eyeY, ez), [E.size, E.size * (species === 'cat' ? 1.15 : 1), E.size * 0.7]), M(E.sclera, 'eyeWhite'), 'head', 'eyes');
    add(ell(V(ex, eyeY - E.size * 0.05, ez + E.size * 0.5), [E.size * 0.62, E.size * (species === 'cat' ? 0.8 : 0.62), E.size * 0.3]), eyeMat, 'head', 'eyes');
    if (!glowEyes) add(ell(V(ex, eyeY - E.size * 0.05, ez + E.size * 0.68), [E.size * (species === 'cat' ? 0.18 : 0.32), E.size * (species === 'cat' ? 0.62 : 0.32), E.size * 0.18]), 'pupil', 'head', 'eyes');
    else add(ell(V(ex + sx * E.size * 0.15, eyeY + E.size * 0.25, ez + E.size * 0.66), [E.size * 0.16, E.size * 0.16, E.size * 0.1]), 'eyeWhite', 'head', 'eyes');
    const brows = H.brows ?? 'neutral';
    if (brows !== 'none') {
      const by = eyeY + E.size * 1.45, bx = ex, tilt = brows === 'angry' ? 0.45 : brows === 'worried' ? -0.35 : 0.08;
      add(ell(V(bx, by, surfZ(bx, by) + 0.002), [E.size * 1.15, E.size * 0.3, E.size * 0.35], [0, 0, sx * tilt]), M(H.browMaterial, 'dark'), 'head', 'brows');
    }
  }
  // ears
  const EA = { ...sp.ears, ...(H.ears || {}) }, earM = M(EA.material, body('head')), earIn = M(EA.inner, earM);
  for (const sx of [1, -1]) {
    if (EA.type === 'floppy') {
      const L = EA.length ?? 0.09, W = EA.width ?? 0.05, top = V(sx * hR[0] * 0.8, headC.y + hR[1] * 0.78, headC.z - hR[2] * 0.12);
      add(ell(top.clone().add(V(sx * 0.012, -0.004, 0)), [0.018, 0.02, W * 0.5], [0, 0, 0]), earM, 'head', 'ears'); // fold
      add(ell(top.clone().add(V(sx * (hR[0] * 0.22 + 0.012), -L * 0.48, 0.012)), [0.016, L * 0.56, W * 0.5], [0.18, 0, sx * 0.22]), earM, 'head', 'ears');
    } else if (EA.type === 'pointy' || EA.type === 'long') {
      const L = EA.length ?? (EA.type === 'long' ? 0.2 : 0.07), W = EA.width ?? (EA.type === 'long' ? 0.03 : 0.035);
      const base = V(sx * hR[0] * 0.55, headC.y + hR[1] * 0.72, headC.z - hR[2] * 0.05), tip = base.clone().add(V(sx * L * 0.35, L, -L * 0.05));
      if (EA.type === 'pointy') { add(cone(base, tip, W, 16, 0.45), earM, 'head', 'ears'); add(cone(base.clone().add(V(0, 0.004, 0.009)), tip.clone().lerp(base, 0.2).add(V(0, 0, 0.009)), W * 0.62, 12, 0.3), earIn, 'head', 'ears'); }
      else { add(ell(base.clone().lerp(tip, 0.5), [W, L * 0.55, W * 0.45], [0, 0, -sx * 0.3]), earM, 'head', 'ears'); add(ell(base.clone().lerp(tip, 0.5).add(V(0, 0, 0.008)), [W * 0.6, L * 0.45, W * 0.3], [0, 0, -sx * 0.3]), earIn, 'head', 'ears'); }
    } else if (EA.type === 'round') add(ell(V(sx * hR[0] * 0.98, eyeY - 0.01, headC.z - 0.005), [0.012, 0.024, 0.018]), earM, 'head', 'ears');
  }
  // snout / muzzle / nose / mouth
  const noseM = M(H.nose, defMat('nose', { color: '#1c1412', roughness: 0.35 }));
  if (species === 'dog') {
    const S = { ...sp.snout, ...(H.snout || {}) }, sm = M(S.material, body('head')), sy = headC.y - hR[1] * 0.3, sz0 = headC.z + hR[2] * 0.45;
    const tipZ = headC.z + hR[2] + S.length;
    add(loft([V(0, sy + 0.01, sz0), V(0, sy, sz0 + (tipZ - sz0) * 0.55), V(0, sy - 0.004, tipZ)], [[S.width, S.height], [S.width * 0.92, S.height * 0.9], [S.width * 0.8, S.height * 0.78]], { seg: 24, ref: V(1, 0, 0) }), sm, 'head', 'snout');
    add(ell(V(0, sy + S.height * 0.5, tipZ + S.height * 0.55), [S.width * 0.45, S.height * 0.32, S.height * 0.28]), noseM, 'head', 'nose');
    if (H.jowls) for (const sx of [1, -1]) add(ell(V(sx * S.width * 0.62, sy - S.height * 0.45, sz0 + (tipZ - sz0) * 0.62), [S.width * 0.5, S.height * 0.62, (tipZ - sz0) * 0.42]), sm, 'head', 'snout');
    add(ell(V(0, sy - S.height * 0.95, sz0 + (tipZ - sz0) * 0.45), [S.width * 0.55, S.height * 0.25, (tipZ - sz0) * 0.4]), sm, 'head', 'snout'); // chin
    if (H.mouth !== false) add(ell(V(0, sy - S.height * 0.62, tipZ - 0.004), [S.width * 0.55, 0.006, 0.012]), 'dark', 'head', 'mouth');
    if (H.fangs) for (const sx of [1, -1]) add(cone(V(sx * S.width * 0.45, sy - S.height * 0.55, tipZ - 0.012), V(sx * S.width * 0.45, sy - S.height * 0.55 - 0.03, tipZ - 0.008), 0.008, 8), defMat('tooth', { color: '#f2eee2', roughness: 0.3 }), 'head', 'teeth');
  } else if (species === 'cat' || species === 'rabbit') {
    const my = headC.y - hR[1] * 0.38, mz = surfZ(0, my);
    for (const sx of [1, -1]) add(ell(V(sx * 0.02, my, mz - 0.004), [0.024, 0.019, 0.017]), M(H.muzzle, body('head')), 'head', 'snout');
    add(ell(V(0, my + 0.02, mz + 0.008), [0.012, 0.008, 0.008]), M(H.nose, defMat('pinkNose', { color: '#e58a96', roughness: 0.4 })), 'head', 'nose');
    add(ell(V(0, my - 0.022, mz - 0.01), [0.014, 0.01, 0.012]), M(H.muzzle, body('head')), 'head', 'snout');
    if (H.whiskers ?? sp.whiskers) for (const sx of [1, -1]) for (const k of [-1, 0, 1]) {
      const o = V(sx * 0.035, my + 0.003 + k * 0.006, mz + 0.004); add(cyl(o, o.clone().add(V(sx * 0.075, k * 0.014 + 0.004, -0.01)), 0.0018, 0.0012, 5), defMat('whisker', { color: '#f4f0e6', roughness: 0.5 }), 'head', 'whiskers');
    }
    if (species === 'rabbit') for (const sx of [1, -1]) add(rbox(V(sx * 0.006, my - 0.032, mz), [0.011, 0.016, 0.006], 0.002), defMat('tooth', { color: '#f2eee2', roughness: 0.3 }), 'head', 'teeth');
  } else { // human
    const ny = eyeY - hR[1] * 0.32; add(ell(V(0, ny, surfZ(0, ny) + 0.004), [0.014, 0.02, 0.016]), body('head'), 'head', 'nose');
    if (H.mouth !== false) { const my = eyeY - hR[1] * 0.6; add(ell(V(0, my, surfZ(0, my) - 0.002), [0.024, 0.005, 0.008]), M(H.mouthMaterial, defMat('lips', { color: '#8a4a42', roughness: 0.5 })), 'head', 'mouth'); }
    if (H.hair) add(ell(headC.clone().add(V(0, hR[1] * 0.18, -hR[2] * 0.1)), [hR[0] * 1.04, hR[1] * 0.9, hR[2] * 1.02]), M(H.hair, 'dark'), 'head', 'hair');
    if (H.stubble) { const sy2 = eyeY - hR[1] * 0.62; add(ell(V(0, sy2, headC.z + 0.006), [hR[0] * 0.8, hR[1] * 0.38, hR[2] * 0.93]), M(H.stubble, 'dark'), 'head', 'stubble'); }
  }
  // tail
  if (T) {
    const th = 0.03 * T.thickness * (T.type === 'short' || T.type === 'stub' ? 1.15 : 0.75);
    const cr = new THREE.CatmullRomCurve3(tailPts), N = 14, cps = cr.getPoints(N);
    add(loft(cps, cps.map((_, i) => { const k = 1 - 0.55 * (i / N); return [th * k, th * k]; }), { seg: 16 }), M(T.material, body('tail')), ['tail', 'tail.001', 'tail.002', 'hips'], 'tail');
  }
  // collar
  if (spec.collar) {
    const cm = M(spec.collar.material, defMat('collar', { color: '#6b3f1f', roughness: 0.5 })), cy = neckY + 0.008, R = neckR * 1.12;
    add(torus(V(0, cy, -0.002), R, 0.012, [Math.PI / 2, 0, 0], [1, 1, 1.6]), cm, 'neck', 'collar');
    if (spec.collar.spikes) { const sm = M(spec.collar.spikes, defMat('metal', { color: '#c9ccd2', roughness: 0.3, metalness: 0.85 }));
      for (let k = 0; k < 10; k++) { const ang = (k / 10) * Math.PI * 2, dir = V(Math.sin(ang), 0, Math.cos(ang)), b = V(0, cy, -0.002).addScaledVector(dir, R + 0.008);
        add(cone(b, b.clone().addScaledVector(dir, 0.03), 0.009, 10), sm, 'neck', 'collar'); } }
    if (spec.collar.tag) add(ell(V(0, cy - 0.022, R + 0.012), [0.014, 0.016, 0.004]), M(spec.collar.tag, defMat('gold', { color: '#e3bd45', roughness: 0.3, metalness: 0.8 })), 'neck', 'collar');
  }
  // belt
  if (spec.belt) {
    const bm = M(spec.belt.material, 'dark'), by = hipY + 0.015;
    add(torus(V(0, by, 0.002), 1, 0.011, [Math.PI / 2, 0, 0], [torsoRx(by) + 0.006, hipRz + 0.008, 1]), bm, ['hips', 'spine'], 'belt');
    if (spec.belt.buckle) add(rbox(V(0, by, hipRz + 0.012), [0.04, 0.03, 0.01], 0.004), M(spec.belt.buckle, 'gold'), 'hips', 'belt');
  }
  // emblem
  if (spec.emblem) {
    const em = M(spec.emblem.material, defMat('emblem', { color: '#b8ff3a', emissive: '#7dff3a', glow: 2, roughness: 0.3 }));
    const sz = (spec.emblem.size ?? 1) * 0.045, cy = chestY + 0.02, cz = chestRz * 1.0 + 0.006, c = V(0, cy, cz);
    if (spec.emblem.back) add(ell(c.clone().add(V(0, 0, -0.004)), [sz * 1.25, sz * 1.25, 0.006]), M(spec.emblem.back, 'dark'), 'chest', 'emblem');
    const shape = spec.emblem.shape || 'ring';
    if (shape === 'ring') { add(torus(c.clone().add(V(0, 0, 0.004)), sz * 0.85, sz * 0.2, [0, 0, 0]), em, 'chest', 'emblem'); add(ell(c.clone().add(V(0, 0, 0.003)), [sz * 0.3, sz * 0.3, 0.004]), em, 'chest', 'emblem'); }
    else if (shape === 'diamond') add(ell(c, [sz * 0.7, sz, 0.008], [0, 0, Math.PI / 4]), em, 'chest', 'emblem');
    else if (shape === 'paw') { add(ell(c.clone().add(V(0, -sz * 0.25, 0)), [sz * 0.5, sz * 0.4, 0.008]), em, 'chest', 'emblem'); for (let k = -1.5; k <= 1.5; k++) add(ell(c.clone().add(V(k * sz * 0.34, sz * (0.45 - Math.abs(k) * 0.12), 0)), [sz * 0.16, sz * 0.2, 0.007]), em, 'chest', 'emblem'); }
    else { // star / bolt as extruded shapes
      const s = new THREE.Shape(); const pts = shape === 'bolt' ? [[-0.3, 1], [0.45, 1], [0.05, 0.15], [0.5, 0.15], [-0.4, -1], [-0.05, -0.1], [-0.5, -0.1]] : [...Array(10).keys()].map((k) => { const r = k % 2 ? 0.45 : 1, t = (k / 10) * Math.PI * 2; return [Math.sin(t) * r, Math.cos(t) * r]; });
      pts.forEach(([x, y], k) => (k ? s.lineTo(x * sz, y * sz) : s.moveTo(x * sz, y * sz)));
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 }); g.translate(c.x, c.y, c.z - 0.002);
      add(clean(g), em, 'chest', 'emblem');
    }
  }
  // cape (+ a band around the neck)
  if (C) {
    const cm = M(C.material, defMat('cape', { color: '#c4161c', roughness: 0.7 })), lm = M(C.lining, cm), w0 = shX + 0.03, w1 = (shX + 0.07) * (C.width ?? 1) * 1.35;
    const f = (u, v) => { const x = (u * 2 - 1), w = w0 + (w1 - w0) * v, y = shY + 0.02 - v * C.length;
      const zb = -chestRz - 0.012 - v * 0.07 + chestRz * 0.95 * (1 - v) ** 3 * x * x - 0.012 * Math.sin(u * Math.PI * 6) * v * v;
      return V(x * w, y, zb); };
    const [outer, inner] = sheet(f, 28, 18, 0.0035);
    for (const [g, m] of [[outer, cm], [inner, lm]]) { const vs = g.userData.v; add(g, m, (i) => { const v = vs[i];
      if (v < 0.12) return [['chest', 1]]; if (v < 0.45) { const t = (v - 0.12) / 0.33; return [['chest', 1 - t], ['cape', t]]; } const t = Math.min(1, (v - 0.45) / 0.4); return [['cape', 1 - t], ['cape.001', t]]; }, 'cape'); }
    add(torus(V(0, neckY + 0.0, -0.006), neckR * 1.25, 0.009, [Math.PI / 2 + 0.25, 0, 0], [1, 1, 1.3]), cm, 'neck', 'cape');
    for (const sx of [1, -1]) add(ell(V(sx * neckR * 1.05, neckY - 0.012, neckR * 0.9), [0.014, 0.014, 0.006]), M(C.clasp, defMat('gold', { color: '#e3bd45', roughness: 0.3, metalness: 0.8 })), 'chest', 'cape');
  }
  // hat
  if (spec.hat?.type === 'toilet') {
    const pm = M(spec.hat.material, defMat('porcelain', { color: '#f4f6f8', roughness: 0.15 })), wm = M(spec.hat.water, defMat('water', { color: '#4fa3d9', roughness: 0.1 }));
    const top = V(0, headC.y + hR[1] * 0.92, headC.z), s = (spec.hat.size ?? 1) * hr / 0.1;
    add(lathe([[0.075, 0], [0.06, 0.01], [0.045, 0.04], [0.05, 0.06], [0.085, 0.085], [0.1, 0.11], [0.098, 0.12]].map(([x, y]) => [x * s, y * s]), top, 32, [1, 1, 1.18]), pm, 'head', 'hat');
    add(torus(top.clone().add(V(0, 0.12 * s, 0)), 0.088 * s, 0.012 * s, [Math.PI / 2, 0, 0], [1, 1.18, 1]), M(spec.hat.seat, pm), 'head', 'hat');
    add(ell(top.clone().add(V(0, 0.112 * s, 0.005)), [0.075 * s, 0.006 * s, 0.085 * s]), wm, 'head', 'hat');
    add(rbox(top.clone().add(V(0, 0.19 * s, -0.135 * s)), [0.19 * s, 0.2 * s, 0.07 * s], 0.02 * s), pm, 'head', 'hat');
    add(rbox(top.clone().add(V(0, 0.295 * s, -0.135 * s)), [0.205 * s, 0.018 * s, 0.085 * s], 0.008 * s), pm, 'head', 'hat');
    add(rbox(top.clone().add(V(0, 0.2 * s, -0.088 * s)), [0.17 * s, 0.17 * s, 0.014 * s], 0.006 * s, [-0.12, 0, 0]), M(spec.hat.seat, pm), 'head', 'hat'); // raised lid
    add(rbox(top.clone().add(V(0.07 * s, 0.265 * s, -0.098 * s)), [0.035 * s, 0.01 * s, 0.012 * s], 0.004 * s), defMat('metal', { color: '#c9ccd2', roughness: 0.3, metalness: 0.85 }), 'head', 'hat');
  } else if (spec.hat?.type === 'cap') {
    const cm = M(spec.hat.material, 'dark'); add(ell(headC.clone().add(V(0, hR[1] * 0.35, -0.004)), [hR[0] * 1.05, hR[1] * 0.7, hR[2] * 1.05]), cm, 'head', 'hat');
    add(ell(headC.clone().add(V(0, hR[1] * 0.45, hR[2] * 0.95)), [hR[0] * 0.8, 0.008, hR[2] * 0.6]), cm, 'head', 'hat');
  }
  // prop held in a hand
  if (spec.prop?.type === 'plunger' || spec.prop?.type === 'staff') {
    const s = (spec.prop.hand || 'r').toUpperCase(), L = lim[s], hc = L.wr.clone().addScaledVector(L.d, hand * 0.5);
    const dir = V(0, -0.55, 0.85).normalize(), len = spec.prop.length ?? 0.5, a0 = hc.clone().addScaledVector(dir, -0.1), b0 = hc.clone().addScaledVector(dir, len);
    add(cyl(a0, b0, 0.011, 0.011, 12), M(spec.prop.handle, defMat('wood', { color: '#a8743f', roughness: 0.7 })), `hand.${s}`, 'prop');
    if (spec.prop.type === 'plunger') { const q = orient(V(0, 0, 0), dir.clone().negate());
      const g = lathe([[0.012, 0.0], [0.03, -0.01], [0.055, -0.04], [0.062, -0.065], [0.058, -0.068]], V(0, 0, 0), 28); g.applyQuaternion(q); g.translate(b0.x, b0.y, b0.z);
      add(g, M(spec.prop.cup, defMat('rubber', { color: '#c8202a', roughness: 0.55 })), `hand.${s}`, 'prop'); }
  }

  // ---- bake: weights, colours, scale
  const ctx = { hipY, unit: 1, torsoRx };
  const segDist = (p, [a0, b0]) => { const ab = b0.clone().sub(a0), t = Math.min(1, Math.max(0, p.clone().sub(a0).dot(ab) / (ab.lengthSq() || 1))); return p.distanceTo(a0.clone().addScaledVector(ab, t)); };
  const prims = new Map();
  for (const part of parts) {
    const g = part.geo, P0 = g.attributes.position, N0 = g.attributes.normal || (g.computeVertexNormals(), g.attributes.normal), n = P0.count;
    const mat = mats.get(part.mat) || mats.get('skin');
    let pr = prims.get(mat.name); if (!pr) prims.set(mat.name, pr = { mat: mat.name, pos: [], nor: [], col: [], jnt: [], wgt: [], idx: [] });
    const base = pr.pos.length / 3, pv = V();
    for (let i = 0; i < n; i++) {
      pv.set(P0.getX(i), P0.getY(i), P0.getZ(i)); pr.pos.push(pv.x, pv.y, pv.z); pr.nor.push(N0.getX(i), N0.getY(i), N0.getZ(i));
      let w;
      if (typeof part.skin === 'string') w = [[part.skin, 1]];
      else if (typeof part.skin === 'function') w = part.skin(i);
      else { w = part.skin.map((b) => [b, 1 / (segDist(pv, segs.get(b)) + 0.012) ** 4]); w.sort((x, y) => y[1] - x[1]); w = w.slice(0, 4); }
      const sum = w.reduce((s, x) => s + x[1], 0); w = w.map(([b, x]) => [bi.get(b), x / sum]); while (w.length < 4) w.push([0, 0]);
      pr.jnt.push(...w.map((x) => x[0])); pr.wgt.push(...w.map((x) => x[1]));
      // colour (pattern regions)
      let c = new THREE.Color(mat.color || '#ffffff');
      for (const pt of mat.pattern || []) { const k = patternMask(pt, pv, part.region, ctx); if (k > 0) c = c.lerp(new THREE.Color(pt.color), k); }
      pr.col.push(c.r, c.g, c.b);
    }
    const I = g.index.array; for (let i = 0; i < I.length; i++) pr.idx.push(base + I[i]);
  }
  // scale to the requested height (bbox top incl. hats and ears)
  let ymax = 0; for (const pr of prims.values()) for (let i = 1; i < pr.pos.length; i += 3) ymax = Math.max(ymax, pr.pos[i]);
  const height = spec.height ?? 1.7, s = height / ymax;
  for (const pr of prims.values()) for (let i = 0; i < pr.pos.length; i++) pr.pos[i] *= s;
  const outBones = bones.map((b) => ({ name: b.name, parent: b.parent, world: b.pos.clone().multiplyScalar(s) }));
  const materials = [...mats.values()].filter((m) => prims.has(m.name)).map((m) => ({ ...m, vertexColors: !!(m.pattern && m.pattern.length) }));
  const clips = buildClips({ bones: outBones, s, P, spec, armAngle: a });
  // marker node (not a joint) in front of the face, like Meshy/Mixamo rigs: lets tools detect the forward axis (+Z)
  const markers = [{ name: 'headfront', parent: 'head', world: V(0, headC.y, headC.z + hR[2] + 0.06).multiplyScalar(s) }];
  return { name: spec.name || 'character', bones: outBones, markers, primitives: [...prims.values()], materials, clips, height };
}

// ---------------------------------------------------------------- clips
/** Procedural clips on identity-rest bones. Angles: radians, parent-space XYZ Euler. -X raises a limb forward, +Z/-Z abducts L/R arms. */
function buildClips({ bones, s, spec, armAngle }) {
  const has = new Set(bones.map((b) => b.name)), hips0 = bones.find((b) => b.name === 'hips').world;
  const sample = (name, dur, fn, fps = 30) => {
    const n = Math.round(dur * fps) + 1, times = Float32Array.from({ length: n }, (_, i) => (i / (n - 1)) * dur), rot = new Map(), hipT = [];
    for (let i = 0; i < n; i++) {
      const ph = (times[i] / dur) * Math.PI * 2, pose = fn(ph, times[i]);
      for (const b of bones) { const e = pose[b.name] || [0, 0, 0]; const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], 'XYZ'));
        if (!rot.has(b.name)) rot.set(b.name, []); rot.get(b.name).push(q.x, q.y, q.z, q.w); }
      const o = pose.$hips || [0, 0, 0]; hipT.push(hips0.x + o[0] * s, hips0.y + o[1] * s, hips0.z + o[2] * s);
    }
    const tracks = [...rot.entries()].filter(([, v]) => v.some((x, i) => (i % 4 === 3 ? Math.abs(x - 1) > 1e-5 : Math.abs(x) > 1e-5))).map(([bone, v]) => ({ bone, path: 'rotation', times, values: Float32Array.from(v) }));
    tracks.push({ bone: 'hips', path: 'translation', times, values: Float32Array.from(hipT) });
    return { name, duration: dur, tracks };
  };
  const tuck = armAngle * 0.6, tail = (ph, amp = 0.5) => ({ tail: [-0.25, Math.sin(ph * 2) * amp, 0], 'tail.001': [-0.15, Math.sin(ph * 2 - 0.8) * amp, 0], 'tail.002': [-0.1, Math.sin(ph * 2 - 1.6) * amp, 0] });
  const cape = (ph, k = 1) => ({ cape: [0.12 * k + 0.05 * Math.sin(ph), 0, 0.03 * Math.sin(ph * 2)], 'cape.001': [0.1 * k + 0.08 * Math.sin(ph - 0.7), 0, 0] });
  const propS = spec.prop && spec.prop.type !== 'none' ? (spec.prop.hand || 'r').toUpperCase() : null;
  const weapon = (s, pose) => propS !== s ? {} : { [`upperArm.${s}`]: [-0.4, 0, (s === 'L' ? -1 : 1) * tuck * 0.5], [`forearm.${s}`]: [-1.15, 0, 0], [`hand.${s}`]: [0.4, 0, 0], ...pose };
  const idle = sample('idle', 1.2, (ph) => {
    const b = (1 - Math.cos(ph)) / 2; // 0..1 bounce
    return { $hips: [0, -0.035 - 0.018 * b, 0], hips: [0, 0.35, 0], spine: [0.05, -0.12, 0], chest: [0.04 + 0.025 * Math.sin(ph), -0.12, 0], neck: [-0.04, 0, 0], head: [-0.06 + 0.02 * Math.sin(ph), -0.1, 0],
      'upperArm.L': [-1.05 - 0.04 * b, 0.2, -tuck + 0.15], 'forearm.L': [-1.75, 0, 0], 'hand.L': [0.15, 0, 0],
      'upperArm.R': [-0.6 - 0.04 * b, -0.2, tuck - 0.35], 'forearm.R': [-2.0, 0, 0], 'hand.R': [0.15, 0, 0],
      'thigh.L': [-0.42 - 0.12 * b, -0.35, 0.06], 'shin.L': [0.5 + 0.22 * b, 0, 0], 'foot.L': [-0.08 - 0.1 * b, 0.35, 0],
      'thigh.R': [0.12 - 0.12 * b, -0.35, -0.08], 'shin.R': [0.35 + 0.22 * b, 0, 0], 'foot.R': [-0.47 - 0.1 * b, 0.35, 0],
      ...(has.has('tail') ? tail(ph, 0.35) : {}), ...(has.has('cape') ? cape(ph) : {}), ...weapon('L', {}), ...weapon('R', {}) };
  });
  const walk = sample('walk', 1.0, (ph) => {
    const sw = Math.sin(ph), up = Math.abs(Math.cos(ph));
    return { $hips: [0, -0.012 + 0.012 * up, 0], hips: [0, 0.08 * sw, 0], chest: [0.04, -0.12 * sw, 0], head: [0, 0.04 * sw, 0],
      'upperArm.L': [0.45 * sw, 0, -tuck * 0.5], 'forearm.L': [-0.35 + 0.2 * sw, 0, 0], 'upperArm.R': [-0.45 * sw, 0, tuck * 0.5], 'forearm.R': [-0.35 - 0.2 * sw, 0, 0],
      'thigh.L': [-0.5 * sw, 0, 0], 'shin.L': [Math.max(0, 0.9 * Math.sin(ph + 1.2)), 0, 0], 'foot.L': [0.2 * sw, 0, 0],
      'thigh.R': [0.5 * sw, 0, 0], 'shin.R': [Math.max(0, -0.9 * Math.sin(ph + 1.2)), 0, 0], 'foot.R': [-0.2 * sw, 0, 0],
      ...(has.has('tail') ? tail(ph, 0.3) : {}), ...(has.has('cape') ? cape(ph * 2, 2.2) : {}) };
  });
  const win = sample('win', 1.6, (ph) => {
    const b = Math.max(0, Math.sin(ph)), pump = (1 - Math.cos(ph * 2)) / 2;
    return { $hips: [0, 0.03 * b, 0], chest: [-0.1, 0, 0], head: [-0.2, 0, 0],
      'upperArm.L': [-0.2, 0, 2.3 + 0.35 * pump], 'forearm.L': [-0.4 - 0.5 * pump, 0, 0], 'upperArm.R': [-0.2, 0, -2.3 - 0.35 * pump], 'forearm.R': [-0.4 - 0.5 * pump, 0, 0],
      'thigh.L': [-0.1, 0, 0.12], 'thigh.R': [-0.1, 0, -0.12], 'shin.L': [0.15, 0, 0], 'shin.R': [0.15, 0, 0], 'foot.L': [-0.05, 0, -0.12], 'foot.R': [-0.05, 0, 0.12],
      ...(has.has('tail') ? tail(ph * 2, 0.7) : {}), ...(has.has('cape') ? cape(ph * 2, 1.5) : {}) };
  });
  return [idle, walk, win];
}

// ---------------------------------------------------------------- GLB writer (skinned)
/** {name, bones:[{name,parent,world:Vector3}], primitives:[{mat,pos,nor,col,jnt,wgt,idx}], materials:[...], clips:[{name,tracks}]} -> Buffer */
export function skinnedGLB(ch) {
  const json = { asset: { version: '2.0', generator: 'game-factory build-character-glb' }, scene: 0, scenes: [{ name: ch.name, nodes: [0] }], nodes: [], meshes: [],
    materials: [], accessors: [], bufferViews: [], buffers: [], skins: [], animations: [] };
  const chunks = []; let off = 0; const ext = new Set();
  const view = (arr, target) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (b.length % 4)) % 4;
    json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length, ...(target ? { target } : {}) }); chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return json.bufferViews.length - 1; };
  const acc = (arr, type, ct, target, mm) => { const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    const a = { bufferView: view(arr, target), componentType: ct, count: arr.length / comps, type };
    if (mm) { const mn = Array(comps).fill(Infinity), mx = Array(comps).fill(-Infinity); for (let i = 0; i < arr.length; i++) { const k = i % comps; if (arr[i] < mn[k]) mn[k] = arr[i]; if (arr[i] > mx[k]) mx[k] = arr[i]; } a.min = mn; a.max = mx; }
    json.accessors.push(a); return json.accessors.length - 1; };
  const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const matIdx = new Map();
  for (const m of ch.materials) {
    const o = { name: m.name, pbrMetallicRoughness: { baseColorFactor: m.vertexColors ? [1, 1, 1, 1] : [...lin(m.color || '#ffffff'), 1], metallicFactor: m.metalness ?? 0, roughnessFactor: m.roughness ?? 0.8 } };
    if (m.emissive) { const e = lin(m.emissive), k = m.glow ?? 1; o.emissiveFactor = e; if (k !== 1) { ext.add('KHR_materials_emissive_strength'); o.extensions = { KHR_materials_emissive_strength: { emissiveStrength: k } }; } }
    if (m.doubleSided) o.doubleSided = true;
    json.materials.push(o); matIdx.set(m.name, json.materials.length - 1);
  }
  // nodes: 0 = root, 1 = mesh, 2.. = bones
  json.nodes.push({ name: ch.name, children: [1] });
  json.nodes.push({ name: `${ch.name}_mesh`, mesh: 0, skin: 0 });
  const bIndex = new Map(ch.bones.map((b, i) => [b.name, i + 2]));
  for (const b of ch.bones) { const p = b.parent ? ch.bones.find((x) => x.name === b.parent).world : new THREE.Vector3(); const t = b.world.clone().sub(p);
    json.nodes.push({ name: b.name, translation: [t.x, t.y, t.z] }); }
  for (const b of ch.bones) { const kids = ch.bones.filter((x) => x.parent === b.name).map((x) => bIndex.get(x.name)); if (kids.length) json.nodes[bIndex.get(b.name)].children = kids; }
  json.nodes[0].children.push(bIndex.get(ch.bones.find((b) => !b.parent).name));
  for (const mk of ch.markers || []) { const pb = ch.bones.find((b) => b.name === mk.parent), t = mk.world.clone().sub(pb.world), pi = bIndex.get(pb.name);
    json.nodes.push({ name: mk.name, translation: [t.x, t.y, t.z] }); (json.nodes[pi].children ||= []).push(json.nodes.length - 1); }
  const ibm = new Float32Array(ch.bones.length * 16); ch.bones.forEach((b, i) => { ibm.set(new THREE.Matrix4().makeTranslation(-b.world.x, -b.world.y, -b.world.z).elements, i * 16); });
  json.skins.push({ name: `${ch.name}_skin`, joints: ch.bones.map((b) => bIndex.get(b.name)), skeleton: bIndex.get(ch.bones.find((b) => !b.parent).name), inverseBindMatrices: acc(ibm, 'MAT4', 5126) });
  const mesh = { name: `${ch.name}_mesh`, primitives: [] };
  for (const pr of ch.primitives) {
    const m = ch.materials.find((x) => x.name === pr.mat), nv = pr.pos.length / 3;
    const attributes = { POSITION: acc(Float32Array.from(pr.pos), 'VEC3', 5126, 34962, true), NORMAL: acc(Float32Array.from(pr.nor), 'VEC3', 5126, 34962),
      JOINTS_0: acc(Uint16Array.from(pr.jnt), 'VEC4', 5123, 34962), WEIGHTS_0: acc(Float32Array.from(pr.wgt), 'VEC4', 5126, 34962) };
    if (m.vertexColors) attributes.COLOR_0 = acc(Float32Array.from(pr.col), 'VEC3', 5126, 34962);
    const indices = nv > 65535 ? acc(Uint32Array.from(pr.idx), 'SCALAR', 5125, 34963) : acc(Uint16Array.from(pr.idx), 'SCALAR', 5123, 34963);
    mesh.primitives.push({ attributes, indices, material: matIdx.get(pr.mat) });
  }
  json.meshes.push(mesh);
  for (const clip of ch.clips) {
    const an = { name: clip.name, samplers: [], channels: [] };
    for (const tr of clip.tracks) { const input = acc(tr.times, 'SCALAR', 5126, undefined, true), output = acc(tr.values, tr.path === 'rotation' ? 'VEC4' : 'VEC3', 5126);
      an.samplers.push({ input, output, interpolation: 'LINEAR' }); an.channels.push({ sampler: an.samplers.length - 1, target: { node: bIndex.get(tr.bone), path: tr.path } }); }
    json.animations.push(an);
  }
  if (ext.size) json.extensionsUsed = [...ext];
  const bin = Buffer.concat(chunks); json.buffers.push({ byteLength: bin.length });
  let js = Buffer.from(JSON.stringify(json), 'utf8'); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const h1 = Buffer.alloc(8); h1.writeUInt32LE(js.length, 0); h1.writeUInt32LE(0x4e4f534a, 4);
  const h2 = Buffer.alloc(8); h2.writeUInt32LE(bin.length, 0); h2.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, h1, js, h2, bin]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [specPath, out, flag] = process.argv.slice(2);
  if (!specPath || !out) { console.error('usage: node --import <three-node-loader.mjs> build-character-glb.mjs spec.json out.glb [--json]'); process.exit(2); }
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const ch = buildCharacter(spec), glb = skinnedGLB(ch);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, glb);
  const tris = ch.primitives.reduce((s, p) => s + p.idx.length / 3, 0);
  const info = { out, bytes: glb.length, height: ch.height, bones: ch.bones.map((b) => b.name), clips: ch.clips.map((c) => c.name), materials: ch.materials.map((m) => m.name), tris };
  console.log(flag === '--json' ? JSON.stringify(info, null, 2) : `${out}: ${glb.length} bytes, ${tris} tris, ${info.bones.length} bones, clips ${info.clips.join(',')}`);
}
