// What the level forge needs to know about this game. It imports only the game; the factory is never imported.
import { DT, PHYSICS, SPAN, createRun, expand, rng } from '../src/sim.mjs';

const num = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const x = num(0, 800), y = num(40, 200);
const list = (items, more) => ({ type: 'array', items, ...more });
const tuple = (...prefixItems) => ({ type: 'array', prefixItems, minItems: prefixItems.length, maxItems: prefixItems.length });
const schema = {
  type: 'object', additionalProperties: false, required: ['id', 'name', 'theme', 'floor'],
  properties: {
    id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 40 }, name: { type: 'string', minLength: 1, maxLength: 40 },
    theme: { type: 'string', pattern: '^[a-z]+$' }, spans: { type: 'integer', minimum: 1, maximum: 4 },
    floor: list(list(tuple(num(0, SPAN), y), { minItems: 2 }), { minItems: 1 }), stones: list(tuple(num(0, SPAN), num(0, SPAN), y)),
    ropes: list(tuple(x, y, y)), mud: list(tuple(x, x)), embers: list(tuple(x, x)), bats: list(x), torches: list(x),
    gates: list(x), glow: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, arena: { type: 'boolean' }, origin: { type: 'object' },
  },
};

const flat = [[[0, 120], [SPAN, 120]]];
const THEMES = {
  crystal: { max: 4, open: [[60, 140]], tied: { floor: flat, glow: '#88ccff' } },
  damp: { max: 3, tied: { floor: flat } },
  chasm: { max: 1, mud: false, tied: { floor: [[[0, 120], [90, 120]], [[150, 120], [200, 120]]], stones: [[108, 132, 120]] } },
};

/** Same seed and mood, same cave: threats spaced well apart, with quiet ends. */
function draft(seed, { mood = 'wild' } = {}) {
  const r = rng(seed * 7919 + 13), between = (a, b) => Math.round(a + r() * (b - a));
  const theme = r() < 0.5 ? 'crystal' : 'damp', spans = between(2, THEMES[theme].max), W = spans * SPAN;
  const d = { id: `cave-${mood}-${seed}`, name: `Cave ${seed}`, theme, spans, bats: [], embers: [], mud: [], torches: [] };
  for (let at = between(70, 100); mood === 'wild' && at < W - 90; at += between(100, 160)) {
    const kind = r();
    if (kind < 0.45) d.bats.push(at); else if (kind < 0.75) d.embers.push([at, at + between(8, 14)]); else d.mud.push([at, at + between(20, 40)]);
  }
  if (theme === 'crystal') for (let i = 0; i < spans; i++) if (r() < 0.6) d.torches.push(i * SPAN + between(70, 130));
  return d;
}

export default {
  name: 'Cavern, a small cave platformer',
  schema,
  tile: SPAN,
  physics: PHYSICS,
  rules: { slope: 1, edge: 2, inset: 8, platform: 10, margin: 4, halo: 10, quiet: 50, together: 2, near: 80, longDanger: 150 },
  words: { foe: 'bat', foes: 'bats' },
  view(def) {
    const s = expand(def), span = ([x0, x1]) => ({ x0, x1 });
    return {
      width: s.width, ground: s.floor, platforms: s.stones, setPiece: def.arena,
      ladders: (def.ropes ?? []).map(([at, top, bottom]) => ({ x: at, top, bottom })),
      foes: s.bats.map((at) => ({ x: at })),
      dangers: [...s.mud.map((m) => ({ kind: 'mud', ...span(m) })), ...s.embers.map((e) => ({ kind: 'embers', ...span(e) }))],
      weak: s.mud.map((m) => ({ what: 'mud', strength: 0.75, ...span(m) })),
      standing: (def.torches ?? []).map((at) => ({ what: 'torch', x: at })),
      written: {
        ground: def.floor,
        spans: ['stones', 'mud', 'embers'].flatMap((what) => (def[what] ?? []).map(([x0, x1]) => ({ what, x0, x1 }))),
      },
    };
  },
  kit: {
    entries: THEMES, field: 'theme', repeat: 'spans', mirror: false, features: ['mud'],
    tied: ['floor', 'stones', 'glow'], free: ['id', 'name', 'theme', 'spans', 'mud', 'embers', 'bats', 'torches', 'arena'],
    props: { field: 'torches', read: (at) => ({ name: 'torch', x: at }) },
  },
  play: {
    dt: DT, seeds: 3, limit: 40,
    players: {
      swatter: { required: true, fight: true, why: 'who swats bats' },
      sneak: { fight: false, why: 'who runs past every bat' },
      returning: { dir: -1, why: 'who walks back' },
    },
    start(def, player, seed) {
      const run = createRun(def, { seed, fight: player.fight !== false, dir: player.dir ?? 1 });
      return { step: () => run.step() };
    },
  },
  generate: { draft, options: { mood: ['wild', 'still'] } },
  handbook: () => `A level is one to four ${SPAN} px spans side by side. The hero enters on the left and leaves on the right.
Themes: ${Object.entries(THEMES).map(([k, t]) => `${k} (at most ${t.max})`).join(', ')}. Bats hover and bite; embers must be jumped; mud slows and weakens jumps; torches are decoration.`,
  drafts: 'levels/drafts',
  approved: 'levels',
};
