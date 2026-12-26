// Static rules for a 2D side-view level. Nothing here knows a game: physics and limits are config, and view(def) maps the
// game's own format to a neutral shape. World units are pixels, y grows down, a position is the feet centre.
//   view(def) -> { width, tiles?, ground: [[[x,y],...]], platforms?: [{x0,x1,y}], ladders?: [{x,top,bottom}],
//     foes?: [{x, what?}], dangers?: [{kind,x0,x1,grounded?}], standing?: [{what,x}], weak?: [{x0,x1,strength,what?}],
//     setPiece?, written?: { ground, spans: [{what,x0,x1}] } }   written = the author's lines and spans, before any tiling
// Messages say what is wrong, where, and what would fix it, because an LLM may be the one reading them.

/** How far a held running jump carries before it comes down to `rise` px above the take-off (negative is below); 0 if out of reach. */
export function jumpReach({ run, jumpV, gravity }, rise, strength = 1) {
  const v = jumpV * strength, d = v * v - 2 * gravity * rise;
  return d < 0 ? 0 : (run * (v + Math.sqrt(d))) / gravity;
}

/** Every rule code, with the limits it needs. A rule that is on must have its limits; turn it off with rules.off. */
export const SIDE_RULES = Object.freeze({
  'ground-order': [], 'too-steep': ['slope'], backwards: [], 'no-ground-at-edge': ['edge'], 'open-seam': [], outside: ['inset'],
  'in-the-air': [], 'loose-ladder': [], 'tiny-slab': ['platform'], 'sealed-floor': [], 'jump-too-far': ['margin', 'halo'],
  'no-way-back': ['margin', 'halo'], 'no-quiet-start': ['quiet'], 'no-quiet-end': ['quiet'], crowded: ['together', 'near'], 'no-rest': ['longDanger', 'halo'],
});

/** Height of one ground line at x, or null when x is off its ends. */
export function lineY(line, x) {
  if (x < line[0][0] || x > line.at(-1)[0]) return null;
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = line[i];
    if (x <= x1) { const [x0, y0] = line[i - 1]; return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  }
  return line.at(-1)[1];
}

const num = Number.isFinite;
/** A number that is not a number would slip through every comparison, so a bad view is a failure. */
function readView(v) {
  const bad = (m) => { throw new TypeError(`view(def) returned ${m}`); };
  if (!v || !num(v.width) || v.width <= 0) bad('no positive width');
  const out = { ...v };
  for (const k of ['ground', 'platforms', 'ladders', 'foes', 'dangers', 'standing', 'weak']) { out[k] = v[k] ?? []; if (!Array.isArray(out[k])) bad(`${k} that is not a list`); }
  const need = (list, name, keys) => list.forEach((e, i) => { for (const k of keys) if (!num(e?.[k])) bad(`${name}[${i}].${k} that is not a number`); });
  need(out.platforms, 'platforms', ['x0', 'x1', 'y']); need(out.ladders, 'ladders', ['x', 'top', 'bottom']); need(out.foes, 'foes', ['x']);
  need(out.dangers, 'dangers', ['x0', 'x1']); need(out.standing, 'standing', ['x']); need(out.weak, 'weak', ['x0', 'x1', 'strength']);
  const lines = (ls, name) => ls.forEach((l, i) => { if (!Array.isArray(l) || !l.length || !l.every((p) => num(p?.[0]) && num(p?.[1]))) bad(`${name}[${i}] that is not a line of [x, y] points`); });
  lines(out.ground, 'ground');
  const spans = [...out.platforms.map((p) => ({ ...p, what: 'platform' })), ...out.dangers.map((d) => ({ ...d, what: d.kind })), ...out.weak.map((w) => ({ ...w, what: w.what ?? 'weak zone' }))];
  out.written = { ground: v.written?.ground ?? out.ground, spans: v.written?.spans ?? [...new Map(spans.map((s) => [`${s.what} ${s.x0} ${s.x1}`, s])).values()] };
  lines(out.written.ground, 'written.ground'); need(out.written.spans, 'written.spans', ['x0', 'x1']);
  return out;
}

/** config: { tile?, physics: { run, jumpV, gravity, step }, rules: { off?: [code], ...limits }, words?: { foe, foes }, view(def) } */
export function createSideRules({ tile, physics, rules = {}, words = {}, view }) {
  const off = new Set(rules.off ?? []), R = { ladder: 2, ...rules };
  if (typeof view !== 'function') throw new TypeError('view(def) is required');
  for (const k of ['run', 'jumpV', 'gravity', 'step']) if (!num(physics?.[k]) || physics[k] < 0 || (k !== 'step' && physics[k] === 0)) throw new TypeError(`physics.${k} must be a positive number`);
  for (const code of off) if (!Object.hasOwn(SIDE_RULES, code)) throw new TypeError(`rules.off names "${code}", which is not a rule: ${Object.keys(SIDE_RULES).join(', ')}`);
  for (const [code, limits] of Object.entries(SIDE_RULES)) if (!off.has(code)) for (const k of limits) if (!num(R[k])) throw new TypeError(`rules.${k} must be a number, or add "${code}" to rules.off`);
  const foe = words.foe ?? 'foe', foes = words.foes ?? 'foes';

  function check(def, prior = []) {
    const out = [...prior];
    const add = (level, code, msg, x) => { if (!off.has(code)) out.push({ level, code, ...(x !== undefined && { x: Math.round(x) }), msg }); };
    const s = readView(view(def)), W = s.width;
    for (const [i, l] of s.written.ground.entries()) for (let k = 1; k < l.length; k++) {
      const dx = l[k][0] - l[k - 1][0], dy = Math.abs(l[k][1] - l[k - 1][1]);
      if (dx <= 0) add('error', 'ground-order', `ground[${i}] must run left to right, but goes from x=${l[k - 1][0]} to x=${l[k][0]}`, l[k][0]);
      else if (dy / dx > R.slope) add('error', 'too-steep', `ground[${i}] climbs ${dy} px in ${dx} px; keep it to ${R.slope} px per px, or break the line and make it a jump`, l[k][0]);
    }
    for (const { what, x0, x1 } of s.written.spans) if (x1 <= x0) add('error', 'backwards', `${what} [${x0}, ${x1}] must have its left edge first`, x0);
    if (out.length) return out;

    const grounded = (x) => s.ground.some((l) => lineY(l, x) !== null);
    const floor = (x) => s.ground.some((l) => (lineY(l, x) ?? -Infinity) >= -physics.step) || s.platforms.some((p) => x >= p.x0 && x <= p.x1 && p.y >= -physics.step);
    if (!off.has('no-ground-at-edge')) for (const x of [R.edge, W - R.edge]) if (!floor(x)) add('error', 'no-ground-at-edge', `there is no ground where the hero ${x === R.edge ? 'enters' : 'leaves'}; run a ground line to the ${x === R.edge ? 'left' : 'right'} edge`, x);
    if (tile) for (let x = tile; x < W; x += tile) if (!s.ground.some((l) => l[0][0] < x && l.at(-1)[0] > x)) add('error', 'open-seam', `ground does not join where two tiles meet; run a line to x=0 and to x=${tile} in the first tile`, x);
    const stand = (what, x) => {
      if (!off.has('outside') && (x < R.inset || x > W - R.inset)) add('error', 'outside', `${what} at x=${x} is outside the level; it is ${W} px wide`, x);
      else if (!floor(x)) add('error', 'in-the-air', `${what} at x=${x} has no ground under it`, x);
    };
    for (const t of s.standing) stand(t.what ?? 'a thing', t.x);
    for (const f of s.foes) stand(f.what ?? foe, f.x);
    for (const d of s.dangers) if (d.grounded !== false) for (const x of [d.x0, (d.x0 + d.x1) / 2, d.x1]) if (x > W || !grounded(x)) { add('error', 'in-the-air', `${d.kind} ${d.x0} to ${d.x1} has no ground under x=${x}`, x); break; }
    for (const { x, top, bottom } of s.ladders) for (const y of [top, bottom]) if (!s.ground.some((l) => Math.abs((lineY(l, x) ?? 1e9) - y) <= R.ladder)) add('error', 'loose-ladder', `the ladder at x=${x} ends at y=${y}, where there is no ground`, x);
    for (const p of s.platforms) if (p.x1 - p.x0 < R.platform) add('error', 'tiny-slab', `platform ${p.x0} to ${p.x1} is ${p.x1 - p.x0} px wide; at least ${R.platform} is needed for a fair landing`, p.x0);
    // A floor that lies under another and has no ladder to it can never be visited.
    for (const l of s.ground) {
      const under = s.ground.some((o) => o !== l && o[0][0] <= l[0][0] && o.at(-1)[0] >= l.at(-1)[0] && lineY(o, l[0][0]) < l[0][1]);
      if (under && !s.ladders.some(({ x, bottom }) => Math.abs((lineY(l, x) ?? 1e9) - bottom) <= R.ladder)) add('error', 'sealed-floor', `the floor from x=${l[0][0]} lies under another and has no ladder down to it`, l[0][0]);
    }

    // Drops: hop from bank to bank by way of any platforms, in both directions.
    const drops = []; let end = 0;
    for (const l of [...s.ground].sort((a, b) => a[0][0] - b[0][0])) { if (l[0][0] > end) drops.push([end, l[0][0]]); end = Math.max(end, l.at(-1)[0]); }
    const jumps = !off.has('jump-too-far') || !off.has('no-way-back');
    if (jumps) for (const [a, b] of drops) {
      if (a === 0) continue;
      const bank = (x) => ({ x0: x, x1: x, y: Math.min(...s.ground.map((l) => lineY(l, x) ?? 1e9)) });
      const steps = [bank(a), ...s.platforms.filter((q) => q.x1 > a && q.x0 < b).sort((p, q) => p.x0 - q.x0), bank(b)];
      const weakAt = (x) => s.weak.filter((q) => x >= q.x0 - R.halo && x <= q.x1 + R.halo).sort((p, q) => p.strength - q.strength)[0];
      for (let i = 1; i < steps.length; i++) for (const [from, to, back] of [[steps[i - 1], steps[i], false], [steps[i], steps[i - 1], true]]) {
        const gap = steps[i].x0 - steps[i - 1].x1, rise = from.y - to.y, weak = weakAt(back ? from.x0 : from.x1), reach = Math.floor(jumpReach(physics, rise, weak?.strength ?? 1) - R.margin);
        if (gap > reach) add(back ? 'warn' : 'error', back ? 'no-way-back' : 'jump-too-far', `the jump ${back ? 'back ' : ''}from x=${back ? from.x0 : from.x1} is ${gap} px across and ${Math.abs(rise)} px ${rise > 0 ? 'up' : 'down'}; a fair running jump${weak ? ` beside ${weak.what ?? 'a weak zone'}` : ''} covers ${Math.max(0, reach)}. Narrow it, lower the far side, or add a platform`, from.x1);
      }
    }

    // Pacing: calm at both ends, no crowd, and rest between threats.
    const xs = s.foes.map((f) => f.x).sort((a, b) => a - b);
    const zones = [...s.foes.map((f) => [`a ${f.what ?? foe}`, f.x, f.x]), ...s.dangers.map((d) => [d.kind, d.x0, d.x1]), ...drops.filter(([a]) => a > 0).map(([a, b]) => ['a drop', a, b])].sort((p, q) => p[1] - q[1]);
    if (zones[0] && zones[0][1] < R.quiet) add('error', 'no-quiet-start', `${zones[0][0]} at x=${zones[0][1]} is too near the entrance; keep the first ${R.quiet} px calm`, zones[0][1]);
    const last = Math.max(0, ...xs); if (last > W - R.quiet) add('warn', 'no-quiet-end', `a ${foe} at x=${last} is within ${R.quiet} px of the exit and can knock a hero who walks back in straight out again`, last);
    if (!s.setPiece && !off.has('crowded')) for (let i = R.together; i < xs.length; i++) if (xs[i] - xs[i - R.together] < R.near) { add('error', 'crowded', `${R.together + 1} ${foes} within ${xs[i] - xs[i - R.together]} px could attack together; spread them over ${R.near} px or mark a setPiece`, xs[i - R.together]); break; }
    let from = null, to = 0;
    const long = () => { if (from !== null && to - from > R.longDanger) add('warn', 'no-rest', `danger runs without a break from x=${Math.round(from)} to x=${Math.round(to)}; leave some calm in between`, from); };
    for (const [, a, b] of zones) { if (from === null || a - R.halo > to) { long(); from = a - R.halo; } to = Math.max(to, b + R.halo); }
    long();
    return out;
  }

  /** The rules that are on, in words, for whoever writes drafts. */
  function describe() {
    const on = (c) => !off.has(c), lines = [];
    if (on('no-quiet-start')) lines.push(`Keep the first ${R.quiet} px free of ${foes}, dangers and drops.`);
    if (on('no-quiet-end')) lines.push(`Keep the last ${R.quiet} px free of ${foes}.`);
    if (on('crowded')) lines.push(`At most ${R.together} ${foes} within any ${R.near} px.`);
    if (on('no-rest')) lines.push(`Danger must not run on for more than ${R.longDanger} px, counting ${R.halo} px round each ${foe} and danger.`);
    if (on('jump-too-far')) lines.push(`A running jump covers about ${Math.floor(jumpReach(physics, 0) - R.margin)} px on the level, less going up.`);
    if (on('too-steep')) lines.push(`Ground climbs at most ${R.slope} px per px.`);
    if (on('outside')) lines.push(`Everything must stand on ground inside the level, ${R.inset} px or more from its ends.`);
    return lines;
  }
  return { check, describe, physics, rules: R };
}
