// Canonical humanoid bone map: resolve a rig's node names (Mixamo, Blender rigify / Meshy, custom quadruped-ish rigs,
// part rigs) onto one canonical bone set. Pure: no three.js, runs in Node. See README.md in this folder.

/** The canonical bones, in the order a poser processes them (parents before children). */
export const CANONICAL_BONES = Object.freeze([
  'hips', 'spine', 'chest', 'neck', 'head',
  'lUpperArm', 'lForearm', 'lHand', 'rUpperArm', 'rForearm', 'rHand',
  'lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot', 'tail',
]);

/** Parent of each canonical bone in the canonical hierarchy (null = root). */
export const CANONICAL_PARENT = Object.freeze({
  hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  lUpperArm: 'chest', lForearm: 'lUpperArm', lHand: 'lForearm',
  rUpperArm: 'chest', rForearm: 'rUpperArm', rHand: 'rForearm',
  lThigh: 'hips', lShin: 'lThigh', lFoot: 'lShin',
  rThigh: 'hips', rShin: 'rThigh', rFoot: 'rShin', tail: 'hips',
});

/** Same sanitizer three.js applies to glTF node names (PropertyBinding.sanitizeNodeName): whitespace -> _, drop `[ ] . : /`. */
export function sanitizeNodeName(name) {
  return String(name ?? '').replace(/\s/g, '_').replace(/[[\].:/]/g, '');
}

/** Lower-cased comparison key: sanitized, then stripped of a `_1` uniqueness suffix is NOT done (names are matched exactly). */
const key = (n) => sanitizeNodeName(n).toLowerCase();

/**
 * Split a (raw or sanitized) bone name into { side: 'l'|'r'|null, base } where base is lower-case letters+digits without the
 * side token and without a Mixamo/Armature prefix. Handles `mixamorig:LeftArm`, `mixamorigLeftArm`, `upper_arm.L`, `upper_armL`,
 * `thigh_l`, `FrontL_Upper`, `HindUpper.L`, `L_Arm`, `Arm_R.001` (part meshes), `DumbBunny_Foot_R`.
 */
export function splitSide(name, prefix = '') {
  let s = String(name ?? '');
  if (prefix && s.startsWith(prefix)) s = s.slice(prefix.length);
  s = s.replace(/^mixamorig[:_]?/i, '').replace(/^(armature|rig|smartrigarmature)[_:|]/i, '');
  s = s.replace(/[.:]\d{3}$/, '').replace(/(?<=[A-Z_])\d{3}$/, ''); // Blender `.001` duplicates (raw or sanitized)
  let side = null;
  const take = (re, sd) => { if (side) return; const m = s.match(re); if (m) { side = sd; s = s.replace(re, m.groups?.keep ?? '_'); } };
  take(/left/i, 'l'); take(/right/i, 'r');
  take(/[._\- ]L$/, 'l'); take(/[._\- ]R$/, 'r');
  take(/^L[._\- ]/, 'l'); take(/^R[._\- ]/, 'r');
  take(/[._\- ]l$/, 'l'); take(/[._\- ]r$/, 'r');
  take(/(?<keep>[a-z0-9])L$/, 'l'); take(/(?<keep>[a-z0-9])R$/, 'r');             // upper_armL, HindUpperL (sanitized)
  take(/(?<keep>[a-z])L(?=_|[A-Z])/, 'l'); take(/(?<keep>[a-z])R(?=_|[A-Z])/, 'r');  // FrontL_Upper, FrontLUpper
  take(/_L_/, 'l'); take(/_R_/, 'r');
  const base = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return { side, base };
}

// Base-name tables (after splitSide). Order matters: first match wins.
const LIMB_RULES = [
  ['UpperArm', [/^(upperarm|uparm|arm|humerus|frontupper|frontleg(upper)?|upperarmtwist)$/]],
  ['Forearm', [/^(forearm|lowerarm|elbow|frontlower|forearmtwist)$/]],
  ['Hand', [/^(hand|wrist|frontpaw|frontfoot|paw|glove|mitt)$/]],
  ['Thigh', [/^(upleg|upperleg|thigh|hindupper|hindleg(upper)?|leg)$/]],
  ['Shin', [/^(leg|lowerleg|shin|calf|knee|hindlower)$/]],
  ['Foot', [/^(foot|ankle|hindpaw|hindfoot|boot|shoe)$/]],
];

/**
 * Resolve the canonical bone map from a node list.
 * @param {Array<{name:string, parent:string|null}>} nodes  every node (bones or part meshes); `parent` = parent node name.
 * @param {object} [manifestBones]  manifest `bones` ({canonical: nodeName|nodeName[]|null}); entries win over heuristics.
 * @param {{ parts?: boolean }} [opt]  parts = part rig (no hierarchy between parts; names only).
 * @returns {object} { canonical: nodeName|nodeName[]|null } with every CANONICAL_BONES key present.
 */
export function resolveBoneMap(nodes, manifestBones = null, opt = {}) {
  const byKey = new Map();
  for (const n of nodes) if (n && n.name != null && !byKey.has(key(n.name))) byKey.set(key(n.name), n);
  const parentOf = (name) => { const n = byKey.get(key(name)); return n && n.parent != null ? byKey.get(key(n.parent))?.name ?? null : null; };
  const childrenOf = (name) => nodes.filter((n) => n.parent != null && key(n.parent) === key(name)).map((n) => n.name);
  const out = Object.fromEntries(CANONICAL_BONES.map((b) => [b, null]));
  const find = (want) => {
    if (want == null) return null;
    if (Array.isArray(want)) { const all = want.map(find).filter(Boolean); return all.length ? all : null; }
    return byKey.get(key(want))?.name ?? null;
  };
  // 1. Manifest entries (authoritative when they resolve).
  if (manifestBones) for (const b of CANONICAL_BONES) if (manifestBones[b] != null) out[b] = find(manifestBones[b]);

  // 2. Limbs by name.
  const used = new Set(Object.values(out).flat().filter(Boolean).map(key));
  const names = nodes.filter((n) => n && n.name).map((n) => n.name);
  let prefix = names.length > 1 ? names.reduce((a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return a.slice(0, i); }) : '';
  prefix = prefix.includes('_') ? prefix.slice(0, prefix.lastIndexOf('_') + 1) : '';
  const cands = nodes.filter((n) => n && n.name).map((n) => ({ n, ...splitSide(n.name, prefix) }));
  const isEnd = (b) => /end$|top$|nub$|tip$/.test(b);
  // Mixamo: "Leg" means shin and "UpLeg" thigh. Detect: if any node base is exactly "upleg", "leg" = shin.
  const hasUpLeg = cands.some((c) => c.base === 'upleg');
  for (const [suffix, res] of LIMB_RULES) {
    for (const sd of ['l', 'r']) {
      const bone = sd + suffix;
      if (out[bone]) continue;
      const hit = cands.find((c) => c.side === sd && !isEnd(c.base) && !used.has(key(c.n.name)) && res.some((re) => re.test(c.base))
        && !(suffix === 'Thigh' && c.base === 'leg' && hasUpLeg) && !(suffix === 'Shin' && c.base === 'leg' && !hasUpLeg));
      if (hit) { out[bone] = hit.n.name; used.add(key(hit.n.name)); }
    }
  }
  // 3. Chain fallbacks for skinned rigs: forearm = child of upper arm, hand = child of forearm, shin/foot likewise.
  if (!opt.parts) {
    const firstChild = (name) => childrenOf(name).find((c) => !isEnd(splitSide(c).base) && !used.has(key(c)));
    for (const sd of ['l', 'r']) {
      for (const [a, b] of [['UpperArm', 'Forearm'], ['Forearm', 'Hand'], ['Thigh', 'Shin'], ['Shin', 'Foot']]) {
        if (out[sd + a] && !out[sd + b] && typeof out[sd + a] === 'string') {
          const c = firstChild(out[sd + a]);
          if (c && (b !== 'Foot' || childrenOf(c).length || /foot|paw|ankle/i.test(c))) { out[sd + b] = c; used.add(key(c)); }
        }
      }
    }
  }
  // 4. Torso. Part rigs: by name only. Skinned: structural (common ancestors), then names.
  const nameHit = (re, skip = []) => cands.find((c) => !c.side && re.test(c.base) && !isEnd(c.base) && !used.has(key(c.n.name)) && !skip.includes(c.n.name))?.n.name ?? null;
  if (opt.parts) {
    out.hips ??= nameHit(/^(hips|pelvis|torso|body)$/) ?? nameHit(/torso|body/);
    out.chest ??= null;
    out.head ??= nameHit(/^(head|face)$/) ?? nameHit(/head|face/);
    out.tail ??= nameHit(/tail/);
    return out;
  }
  const ancestors = (name) => { const a = []; let p = parentOf(name); while (p) { a.push(p); p = parentOf(p); } return a; };
  const lca = (a, b) => { if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return null; const A = ancestors(a); const B = new Set(ancestors(b)); return A.find((x) => B.has(x)) ?? null; };
  // A clavicle/shoulder bone sits between chest and upper arm; the LCA of the two upper arms is the chest either way.
  if (!out.hips) out.hips = lca(out.lThigh, out.rThigh) ?? nameHit(/^(hips|pelvis|root)$/);
  if (!out.chest) out.chest = lca(out.lUpperArm, out.rUpperArm) ?? nameHit(/^(chest|spine2|upperchest|spine003|thorax)$/);
  if (out.hips && out.chest && !out.spine) {
    const path = ancestors(out.chest); const i = path.indexOf(out.hips);
    // path = [parent of chest, ..., hips, ...]: the spine is the bone right below the hips on the way to the chest.
    if (i > 0) out.spine = path[i - 1];
  }
  if (out.chest && (!out.neck || !out.head)) {
    // Walk from the chest along the child that is not an arm chain, preferring names with neck/head/spine.
    const armRoots = new Set([out.lUpperArm, out.rUpperArm].filter(Boolean).flatMap((a) => [a, ...ancestors(a)]).map(key));
    const chain = []; let cur = out.chest;
    for (let guard = 0; guard < 8; guard++) {
      const kids = childrenOf(cur).filter((c) => !armRoots.has(key(c)) && !/headfront|eye|ear|jaw|braid|hair|tongue|bow|string|cape|tail/i.test(c));
      const pick = kids.find((c) => /neck|head|spine/i.test(c)) ?? (kids.length === 1 ? kids[0] : null);
      if (!pick || isEnd(splitSide(pick).base)) break;
      chain.push(pick); cur = pick;
    }
    const headIdx = chain.findIndex((c) => /head/i.test(c));
    if (!out.head) out.head = headIdx >= 0 ? chain[headIdx] : chain[chain.length - 1] ?? null;
    if (!out.neck) { const hi = chain.indexOf(out.head); out.neck = hi > 0 ? chain[hi - 1] : chain.find((c) => /neck/i.test(c)) ?? null; }
    if (out.neck === out.head) out.neck = null;
  }
  if (!out.tail) out.tail = cands.find((c) => /^tail(0?1|base)?$/.test(c.base) || c.base === 'tail')?.n.name ?? cands.find((c) => /tail/.test(c.base) && !isEnd(c.base))?.n.name ?? null;
  return out;
}

/** Which canonical bones a pose needs at minimum for a convincing read (used by tests and the gallery QA readout). */
export const CORE_BONES = Object.freeze(['hips', 'chest', 'head', 'lUpperArm', 'rUpperArm', 'lThigh', 'rThigh']);

/** Mirror a canonical bone name left <-> right. */
export function mirrorBone(b) { return b[0] === 'l' && /[A-Z]/.test(b[1]) ? 'r' + b.slice(1) : b[0] === 'r' && /[A-Z]/.test(b[1]) ? 'l' + b.slice(1) : b; }
