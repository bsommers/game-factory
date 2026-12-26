// A tiny deterministic cave game, deliberately unlike any real one: 200 px spans that repeat without mirroring, its own
// physics, field names and dangers. It exists to show that factory-core/level-forge knows no particular game.
export const PHYSICS = Object.freeze({ run: 60, jumpV: 150, gravity: 500, step: 4 });
export const SPAN = 200, DT = 1 / 60;

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function expand(def) {
  const spans = def.spans ?? 1, floor = [], at = (list, f) => Array.from({ length: spans }, (_, i) => (list ?? []).map((e) => f(e, i * SPAN))).flat();
  for (const line of at(def.floor, (l, d) => l.map(([x, y]) => [x + d, y]))) {
    const prev = floor.find((g) => g.at(-1)[0] === line[0][0] && g.at(-1)[1] === line[0][1]);
    if (prev) prev.push(...line.slice(1)); else floor.push(line);
  }
  return { width: spans * SPAN, spans, floor, stones: at(def.stones, ([a, b, y], d) => ({ x0: a + d, x1: b + d, y })), mud: def.mud ?? [], embers: def.embers ?? [], bats: def.bats ?? [], gates: def.gates ?? [] };
}

function groundAt(s, x, y) {
  let best = null;
  const take = (g) => { if (g !== null && g >= y - PHYSICS.step && (best === null || g < best)) best = g; };
  for (const l of s.floor) for (let i = 1; i < l.length; i++) {
    const [x0, y0] = l[i - 1], [x1, y1] = l[i];
    if (x >= x0 && x <= x1) take(x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0));
  }
  for (const p of s.stones) if (x >= p.x0 && x <= p.x1) take(p.y);
  return best;
}

export function createRun(def, { seed = 1, fight = true, dir = 1 } = {}) {
  const s = expand(def), r = rng(seed), start = dir === 1 ? 4 : s.width - 4;
  const h = { x: start, y: groundAt(s, start, 0) ?? 0, vy: 0, air: false, hp: 3, safe: 0 };
  const bats = s.bats.map((x) => ({ x, hits: 2, phase: r() * 6 }));
  let t = 0, cool = r();
  const within = (list, x) => list.some(([a, b]) => x >= a && x <= b);
  return {
    hero: h,
    step() {
      t += DT; h.safe -= DT; cool -= DT;
      let lost = 0, ko = false;
      const hurt = () => { if (h.safe <= 0) { h.safe = 1; h.hp--; lost++; if (h.hp <= 0) ko = true; } };
      const muddy = within(s.mud, h.x), bat = bats.find((b) => b.hits > 0 && (b.x - h.x) * dir > 0 && Math.abs(b.x - h.x) < 30);
      let move = dir;
      if (fight && bat && !h.air) { move = 0; if (cool <= 0) { bat.hits--; cool = 0.3; } }
      if (move && !h.air && (groundAt(s, h.x + 2 * dir, h.y) === null || (within(s.embers, h.x + 4 * dir) && !within(s.embers, h.x)))) { h.vy = -PHYSICS.jumpV * (muddy ? 0.75 : 1); h.air = true; }
      let nx = h.x + move * PHYSICS.run * (muddy && !h.air ? 0.5 : 1) * DT;
      if (s.gates.some((g) => (h.x - g) * (nx - g) <= 0)) nx = h.x;
      h.x = nx;
      if (h.air) {
        h.vy += PHYSICS.gravity * DT;
        const floor = groundAt(s, h.x, h.y);
        h.y += h.vy * DT;
        if (h.vy >= 0 && floor !== null && h.y >= floor) { h.y = floor; h.vy = 0; h.air = false; }
      } else {
        const floor = groundAt(s, h.x, h.y);
        if (floor === null || floor > h.y + PHYSICS.step) h.air = true; else h.y = floor;
      }
      if (!h.air && within(s.embers, h.x)) hurt();
      for (const b of bats) if (b.hits > 0 && Math.abs(b.x + Math.sin(t * 2 + b.phase) * 3 - h.x) < 6) hurt();
      if (h.y > 300) ko = true;
      const end = (dir === 1 ? h.x >= s.width - 2 : h.x <= 2) ? 'done' : null;
      return { x: h.x, lost, ko, end };
    },
  };
}
