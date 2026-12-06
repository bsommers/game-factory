// Placement validator: grid alignment, wall rows tiling each face with no gaps or overlaps (edge sockets meet),
// storey lines (ground 3.6 m, upper 3.2 m) stacked without gaps, ground-only modules on the ground floor, trims on the
// right lines, roof tiles covering the plan once, street furniture not overlapping. Pure; returns {errors, warnings, report}.
import { CATALOGUE, GRID, GROUND, STOREY, CORNICE_H } from './kit.mjs';
import { q, storeyBase } from './grammar.mjs';

const ROTS = [0, 90, 180, 270], EPS = 1e-6;
const onGrid = (v, g) => Math.abs(v / g - Math.round(v / g)) < 1e-6;
const rot = (deg) => { const t = deg * Math.PI / 180, c = Math.round(Math.cos(t)), s = Math.round(Math.sin(t)); return { u: [c, -s], n: [s, c] }; }; // u: local +X in (x,z), n: local +Z
const isStoreyBase = (y) => Math.abs(y) < EPS || (y > GROUND - EPS && onGrid(q(y - GROUND), STOREY));
const storeyIndex = (y) => (Math.abs(y) < EPS ? 0 : Math.round((y - GROUND) / STOREY) + 1);
const rowHeight = (y) => (Math.abs(y) < EPS ? GROUND : STOREY);
const label = (i, p) => `placements[${i}] (${p.module})`;
const fmt = (v) => String(q(v));

/** Validate a placement list against a kit catalogue (kit.json "modules" or the built-in CATALOGUE). lot adds footprint checks. */
export function validatePlacements(placements, { kit, lot } = {}) {
  const cat = kit || CATALOGUE, errors = [], warnings = [];
  if (!Array.isArray(placements) || !placements.length) return { errors: ['placements must be a non-empty array'], warnings, report: {} };
  const faces = new Map(), trims = new Map(), roof = new Map(), street = [], singles = new Map(), gables = new Map();
  const faceOf = (p, c) => { const { u, n } = rot(p.rotY), off = q(n[0] * p.x + n[1] * p.z), s = q(u[0] * p.x + u[1] * p.z); return { key: `${p.rotY}@${fmt(off)}`, s }; };
  placements.forEach((p, i) => {
    const c = cat[p?.module];
    if (!p || typeof p !== 'object') { errors.push(`placements[${i}]: not an object`); return; }
    if (!c) { errors.push(`${label(i, p)}: unknown module`); return; }
    for (const k of ['x', 'y', 'z']) if (typeof p[k] !== 'number' || !Number.isFinite(p[k])) { errors.push(`${label(i, p)}: ${k} must be a finite number`); return; }
    if (!ROTS.includes(p.rotY)) { errors.push(`${label(i, p)}: rotY must be one of 0, 90, 180, 270 (got ${p.rotY})`); return; }
    const variant = p.variant ?? 'default';
    if (c.variants && !c.variants.includes(variant)) errors.push(`${label(i, p)}: unknown variant "${variant}" (${c.variants.join(', ')})`);
    if (!onGrid(p.x, GRID) || !onGrid(p.z, GRID)) errors.push(`${label(i, p)}: off the ${GRID} m grid at x=${p.x}, z=${p.z}`);
    if (!onGrid(p.y, 0.05)) errors.push(`${label(i, p)}: y=${p.y} is off the 0.05 m height grid`);
    if (c.groundOnly && Math.abs(p.y) > EPS) errors.push(`${label(i, p)}: ground-floor-only module at y=${fmt(p.y)} (storey ${storeyIndex(p.y)})`);
    const L = c.layer;
    if (L === 'wall' || L === 'corner' || L === 'attach') {
      if (!isStoreyBase(p.y)) { errors.push(`${label(i, p)}: y=${fmt(p.y)} is not a storey line (0, ${GROUND}, then every ${STOREY} m)`); return; }
      const h = rowHeight(p.y);
      if (c.heights && !c.heights.some((x) => Math.abs(x - h) < EPS)) errors.push(`${label(i, p)}: no ${h} m tall mesh in the kit (heights ${c.heights.join(', ')})`);
    }
    if (L === 'wall') {
      const { key, s } = faceOf(p, c);
      if (!faces.has(key)) faces.set(key, { rows: new Map() });
      const rows = faces.get(key).rows, y = q(p.y);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push({ s0: s, s1: q(s + c.width), i, p });
    } else if (L === 'trim') {
      const { key, s } = faceOf(p, c), k = `${key}|${p.module}|${fmt(p.y)}`;
      if (!trims.has(k)) trims.set(k, { face: key, module: p.module, y: q(p.y), items: [] });
      trims.get(k).items.push({ s0: s, s1: q(s + c.width), i, p });
    } else if (L === 'gable') {
      const { key, s } = faceOf(p, c), k = `${key}|${fmt(s)}|${fmt(p.y)}`;
      if (gables.has(k)) errors.push(`${label(i, p)}: overlaps placements[${gables.get(k)}] (same gable cell)`); else gables.set(k, i);
    } else if (L === 'roof') {
      const { u, n } = rot(p.rotY), cx = q(p.x + (u[0] * c.width - n[0] * c.run) / 2), cz = q(p.z + (u[1] * c.width - n[1] * c.run) / 2), k = `${fmt(cx)},${fmt(cz)}`;
      if (roof.has(k)) errors.push(`${label(i, p)}: overlaps placements[${roof.get(k).i}] (roof cell centred at x=${fmt(cx)}, z=${fmt(cz)})`); else roof.set(k, { i, cx, cz, y: p.y });
    } else if (L === 'street') {
      const { u, n } = rot(p.rotY), [a0, a1, b0, b1] = c.rect, pts = [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].map(([a, b]) => [p.x + u[0] * a + n[0] * b, p.z + u[1] * a + n[1] * b]);
      street.push({ i, p, min: [Math.min(...pts.map((t) => t[0])), Math.min(...pts.map((t) => t[1]))], max: [Math.max(...pts.map((t) => t[0])), Math.max(...pts.map((t) => t[1]))] });
    } else {
      const k = `${p.module}|${fmt(p.x)}|${fmt(p.y)}|${fmt(p.z)}|${p.rotY}`;
      if (singles.has(k)) errors.push(`${label(i, p)}: duplicate of placements[${singles.get(k)}]`); else singles.set(k, i);
    }
  });
  // walls: every storey row tiles the face exactly (no gap, no overlap: edge sockets meet), rows stack from the ground up
  const faceReport = {};
  let storeyCounts = new Set(), wallTopAll = null;
  for (const [key, f] of [...faces.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const all = [...f.rows.values()].flat(), start = Math.min(...all.map((r) => r.s0)), end = Math.max(...all.map((r) => r.s1));
    const ys = [...f.rows.keys()].sort((a, b) => a - b);
    ys.forEach((y, k) => { if (Math.abs(y - storeyBase(k)) > EPS) errors.push(`face ${key}: storey gap: row ${k} should start at y=${storeyBase(k)} but the next row is at y=${fmt(y)}`); });
    for (const y of ys) {
      const row = f.rows.get(y).sort((a, b) => a.s0 - b.s0 || a.i - b.i);
      if (row[0].s0 > start + EPS) errors.push(`face ${key} storey y=${fmt(y)}: gap from s=${fmt(start)} to s=${fmt(row[0].s0)} (no socket at the face start)`);
      for (let k = 1; k < row.length; k++) {
        const a = row[k - 1], b = row[k];
        if (b.s0 < a.s1 - EPS) errors.push(`${label(b.i, b.p)}: overlaps ${label(a.i, a.p)} on face ${key} storey y=${fmt(y)} (s ${fmt(b.s0)} < ${fmt(a.s1)})`);
        else if (b.s0 > a.s1 + EPS) errors.push(`face ${key} storey y=${fmt(y)}: gap between s=${fmt(a.s1)} and s=${fmt(b.s0)} (right socket of ${label(a.i, a.p)} meets nothing)`);
      }
      const last = Math.max(...row.map((r) => r.s1));
      if (last < end - EPS) errors.push(`face ${key} storey y=${fmt(y)}: gap from s=${fmt(last)} to s=${fmt(end)} (row ends short of the face)`);
    }
    const top = ys.length ? q(ys[ys.length - 1] + rowHeight(ys[ys.length - 1])) : 0;
    storeyCounts.add(ys.length); wallTopAll = wallTopAll === null ? top : Math.max(wallTopAll, top);
    faceReport[key] = { start, end, length: q(end - start), storeys: ys.length, wallTop: top };
  }
  if (storeyCounts.size > 1) errors.push(`faces disagree on the storey count (${[...storeyCounts].sort().join(' vs ')})`);
  // trims: tile their face, on the right line
  for (const t of [...trims.values()].sort((a, b) => (a.face + a.module + a.y < b.face + b.module + b.y ? -1 : 1))) {
    const fr = faceReport[t.face];
    if (!fr) { errors.push(`${label(t.items[0].i, t.items[0].p)}: trim on a face with no walls (${t.face})`); continue; }
    const H = fr.wallTop;
    if (t.module === 'cornice' && Math.abs(t.y - H) > EPS) errors.push(`${label(t.items[0].i, t.items[0].p)}: cornice at y=${fmt(t.y)}, the wall top is ${fmt(H)}`);
    if (t.module === 'parapet' && Math.abs(t.y - (H + CORNICE_H)) > EPS) errors.push(`${label(t.items[0].i, t.items[0].p)}: parapet at y=${fmt(t.y)}, should sit on the cornice at ${fmt(H + CORNICE_H)}`);
    if (t.module === 'string_course' && (!isStoreyBase(t.y) || t.y < EPS || t.y > H - EPS)) errors.push(`${label(t.items[0].i, t.items[0].p)}: string course at y=${fmt(t.y)} is not on an inner storey line`);
    const row = t.items.sort((a, b) => a.s0 - b.s0 || a.i - b.i);
    if (row[0].s0 > fr.start + EPS || Math.max(...row.map((r) => r.s1)) < fr.end - EPS) errors.push(`${t.module} at y=${fmt(t.y)} on face ${t.face}: does not span the face (${fmt(fr.start)}..${fmt(fr.end)})`);
    for (let k = 1; k < row.length; k++) {
      if (row[k].s0 < row[k - 1].s1 - EPS) errors.push(`${label(row[k].i, row[k].p)}: overlaps ${label(row[k - 1].i, row[k - 1].p)} (${t.module} on face ${t.face})`);
      else if (row[k].s0 > row[k - 1].s1 + EPS) errors.push(`${t.module} at y=${fmt(t.y)} on face ${t.face}: gap between s=${fmt(row[k - 1].s1)} and s=${fmt(row[k].s0)}`);
    }
  }
  // roof: cells fill their bounding rectangle (or the footprint) exactly once
  if (roof.size) {
    const cs = [...roof.values()], x0 = Math.min(...cs.map((c) => c.cx)), x1 = Math.max(...cs.map((c) => c.cx)), z0 = Math.min(...cs.map((c) => c.cz)), z1 = Math.max(...cs.map((c) => c.cz));
    const want = lot ? [GRID / 2, lot.footprint.w - GRID / 2, -lot.footprint.d + GRID / 2, -GRID / 2] : [x0, x1, z0, z1];
    const missing = [];
    for (let x = want[0]; x <= want[1] + EPS; x = q(x + GRID)) for (let z = want[2]; z <= want[3] + EPS; z = q(z + GRID)) if (!roof.has(`${fmt(x)},${fmt(z)}`)) missing.push(`(${fmt(x)}, ${fmt(z)})`);
    const y0 = Math.min(...cs.map((c) => c.y));
    for (const c of cs) if (!onGrid(q(c.y - y0), 0.25)) errors.push(`${label(c.i, placements[c.i])}: roof tile y=${fmt(c.y)} is off the 0.25 m roof course grid (eaves at ${fmt(y0)})`);
    if (missing.length) errors.push(`roof gap: ${missing.length} uncovered 0.5 m cell(s), first at ${missing.slice(0, 3).join(', ')}`);
  } else warnings.push('no roof tiles');
  // street furniture: plan rectangles must not overlap
  street.sort((a, b) => a.i - b.i);
  for (let a = 0; a < street.length; a++) for (let b = a + 1; b < street.length; b++) {
    const A = street[a], B = street[b];
    if (A.min[0] < B.max[0] - EPS && B.min[0] < A.max[0] - EPS && A.min[1] < B.max[1] - EPS && B.min[1] < A.max[1] - EPS) errors.push(`${label(B.i, B.p)}: overlaps ${label(A.i, A.p)} in plan`);
  }
  // lot: faces match the footprint and storey count
  if (lot) {
    const { w, d } = lot.footprint, want = { [`0@0`]: w, [`90@${fmt(w)}`]: d, [`180@${fmt(d)}`]: w, [`270@0`]: d };
    for (const [k, len] of Object.entries(want)) {
      const fr = faceReport[k];
      if (!fr) errors.push(`face ${k}: no walls (the footprint needs ${len} m here)`);
      else if (Math.abs(fr.length - len) > EPS) errors.push(`face ${k}: walls span ${fmt(fr.length)} m, the footprint needs ${len} m`);
      else if (fr.storeys !== lot.storeys) errors.push(`face ${k}: ${fr.storeys} storeys, the lot has ${lot.storeys}`);
    }
  }
  const counts = {}; for (const p of placements) if (p?.module) counts[p.module] = (counts[p.module] || 0) + 1;
  return { errors, warnings, report: { placements: placements.length, faces: faceReport, wallTop: wallTopAll, roofCells: roof.size, counts: Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1))) } };
}
